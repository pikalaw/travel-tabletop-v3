/**
 * The engine's questions put to Claude, and Claude's answers turned back into choices (v3.5
 * implementation plan, M1 task 2). M1 covers the questions most of a game is made of: priority (play
 * a land, cast or activate with targets, pass), attackers, blockers, mulligans, cards to put on the
 * bottom, discards. Every other kind is answered with a safe default, counted, so games still finish
 * (M2 covers them all). Since M2, a cast or activation is laid out whole: each set of modes and
 * each additional-cost option is its own option, with the range of X, the target slots, and what
 * the cost takes, so Claude answers an action in one call.
 */
import { activatedOf, attackCandidates, characteristics, blockCandidates, legalActions, proposedSplit, spellOf, targetOptions, triggerTargetOptions, whyNot } from '../../engine/engine';
import type { Choice, GameState, ObjectId, PlayerId, Target } from '../../engine/types';
import { nextNeed, type Intent } from '../steps';
import { cardRef, costText, targetRef } from './view';

/** One target slot of an option: how many (`'x'`: as many as the X chosen), and from what. */
export interface TargetSlot { text: string; count: number | 'x'; upTo: boolean; legal: Target[] }

/** What an option's cost takes: cards to sacrifice or discard, or creatures to tap (crew: by total power). */
export interface CostSlot { kind: 'sacrifice' | 'discard' | 'tap'; count: number; power?: number; options: ObjectId[] }

/**
 * One numbered option. `choice` is the move; `slots`, `x` and `costs`, when present, say what else
 * Claude chooses with it: targets, a value of X from 0 to `x`, what the cost takes.
 */
export interface Option { label: string; choice: Choice; slots?: TargetSlot[]; x?: number; costs?: CostSlot[] }

export type Question =
  | { kind: 'priority'; options: Option[] }
  | { kind: 'mulligan'; options: Option[] }
  | { kind: 'attackers'; candidates: ObjectId[] }
  | { kind: 'blockers'; candidates: { blocker: ObjectId; attackers: ObjectId[] }[] }
  | { kind: 'cards'; reason: 'discard' | 'bottom'; count: number; from: ObjectId[] };

/** What Claude answers, as its `choose` tool's input. */
export interface Answer {
  option?: number;
  targets?: string[][];
  x?: number;
  sacrifice?: string[];
  discard?: string[];
  tap?: string[];
  attackers?: string[];
  blocks?: { blocker: string; attacker: string }[];
  cards?: string[];
  say?: string;
}

/** Every set of `min` to `max` mode indices, in order, each mode once. */
function modeSets(n: number, min: number, max: number): number[][] {
  const out: number[][] = [];
  const grow = (from: number, set: number[]) => {
    if (set.length >= min) out.push(set);
    if (set.length === max) return;
    for (let i = from; i < n; i++) grow(i + 1, [...set, i]);
  };
  grow(0, []);
  return out.filter((m) => m.length >= Math.max(min, 1));
}

/** The largest X this cast can pay for (up to 30), or -1 if it can't be cast even with X = 0. */
function maxX(s: GameState, p: PlayerId, i: Intent): number {
  let best = -1;
  for (let x = 0; x <= 30; x++) {
    if (whyNot(s, p, { kind: 'cast', object: i.object, ...(i.modes ? { modes: i.modes } : {}), ...(i.cost !== undefined ? { cost: i.cost } : {}), x })) break;
    best = x;
  }
  return best;
}

/**
 * Every branch of a cast or activation, walked through the shared steps (src/host/steps.ts): each
 * set of modes and each additional-cost option becomes its own intent; X, targets and what the cost
 * takes are left for Claude to choose with it. An intent whose steps ask something unknown here is
 * dropped, so a new kind of step never offers Claude a move it can't answer.
 */
function branches(s: GameState, p: PlayerId, start: Intent): Intent[] {
  const need = nextNeed(s, p, start);
  if (need.kind === 'modes') {
    return modeSets(need.options.length, need.min, need.max)
      .filter((m) => m.every((k) => need.options[k]!.ok))
      .flatMap((modes) => branches(s, p, { ...start, modes }));
  }
  if (need.kind === 'cost') return need.options.flatMap((o, cost) => (o.ok ? branches(s, p, { ...start, cost }) : []));
  return [start];
}

/** One branch as an option: its X range, target slots, and what its cost takes; null if it can't be taken. */
function branchOption(s: GameState, p: PlayerId, i: Intent, label: string, choice: Choice): Option | null {
  const option: Option = { label, choice };
  let walk: Intent = { ...i };
  if (nextNeed(s, p, walk).kind === 'x') {
    const x = maxX(s, p, i);
    if (x < 0) return null;
    option.x = x;
    walk = { ...walk, x: 0 };
  }
  const slots = targetOptions(s, p, i.kind === 'cast'
    ? { kind: 'cast', object: i.object, ...(i.modes ? { modes: i.modes } : {}) }
    : { kind: 'activate', object: i.object, ability: i.ability ?? 0 });
  if (slots.some((t) => !t.upTo && t.count !== 'x' && t.legal.length < t.count)) return null;
  if (slots.length) option.slots = slots.map((t) => ({ text: t.text, count: t.count, upTo: t.upTo, legal: t.legal }));
  // Walk the remaining steps with placeholder answers, to find what the cost takes.
  const costs: CostSlot[] = [];
  for (let n = 0; n < 20; n++) {
    const need = nextNeed(s, p, walk);
    if (need.kind === 'confirm') break;
    if (need.kind === 'target') walk = { ...walk, targets: [...walk.targets, need.upTo ? [] : need.legal.slice(0, need.count)] };
    else if (need.kind === 'sacrifice' || need.kind === 'discard') {
      costs.push({ kind: need.kind, count: need.count, options: need.options });
      walk = { ...walk, [need.kind === 'sacrifice' ? 'sacrificing' : 'discarding']: need.options.slice(0, need.count) };
    } else if (need.kind === 'tap') {
      costs.push({ kind: 'tap', count: need.power === undefined ? 1 : 0, ...(need.power !== undefined ? { power: need.power } : {}), options: need.options });
      walk = { ...walk, tapping: need.power === undefined ? need.options.slice(0, 1) : need.options };
    } else return null;
  }
  if (costs.length) option.costs = costs;
  return option;
}

const modeWords = (s: GameState, id: ObjectId, modes: number[] | undefined) => {
  const m = spellOf(s, id)?.modes;
  if (!m || !modes) return '';
  return `, mode${modes.length > 1 ? 's' : ''} ${modes.map((k) => k + 1).join(' and ')}: ${modes.map((k) => m.options[k]!.text).join('; ')}`;
};
const costWords = (s: GameState, id: ObjectId, cost: number | undefined) => {
  const o = cost !== undefined ? spellOf(s, id)?.costOptions?.[cost] : undefined;
  return o ? `, paying: ${o.text}` : '';
};

function priorityOptions(s: GameState, p: PlayerId): Option[] {
  const out: Option[] = [];
  for (const c of legalActions(s)) {
    if (c.kind === 'pass') out.push({ label: 'Pass', choice: c });
    else if (c.kind === 'play') out.push({ label: `Play ${cardRef(s, c.object)}`, choice: c });
    else if (c.kind === 'cast') {
      const cost = costText(s.setup.cards[s.objects[c.object]!.card]!.manaCost);
      for (const i of branches(s, p, { kind: 'cast', object: c.object, targets: [] })) {
        const choice: Choice = { kind: 'cast', object: c.object, ...(i.modes ? { modes: i.modes } : {}), ...(i.cost !== undefined ? { cost: i.cost } : {}) };
        const o = branchOption(s, p, i, `Cast ${cardRef(s, c.object)}${cost ? ` for ${cost}` : ''}${modeWords(s, c.object, i.modes)}${costWords(s, c.object, i.cost)}`, choice);
        if (o) out.push(o);
      }
    } else if (c.kind === 'activate') {
      const a = activatedOf(s, c.object)[c.ability]!;
      const o = branchOption(s, p, { kind: 'activate', object: c.object, ability: c.ability, targets: [] }, `Activate ${cardRef(s, c.object)}: ${a.text}`, c);
      if (o) out.push(o);
    }
  }
  return out;
}

/** The question for the seat whose decision this is, or null when M1 answers it with a safe default. */
export function ask(s: GameState): Question | null {
  const d = s.decision;
  if (!d) return null;
  switch (d.kind) {
    case 'priority': return { kind: 'priority', options: priorityOptions(s, d.player) };
    case 'mulligan': return { kind: 'mulligan', options: [{ label: 'Keep this hand', choice: { kind: 'keep' } }, { label: 'Mulligan', choice: { kind: 'mulligan' } }] };
    case 'attackers': return { kind: 'attackers', candidates: attackCandidates(s) };
    case 'blockers': return { kind: 'blockers', candidates: blockCandidates(s) };
    case 'discard': return { kind: 'cards', reason: 'discard', count: d.count, from: [...s.zones[`${d.player}.hand`]] };
    case 'bottom': return { kind: 'cards', reason: 'bottom', count: d.count, from: [...s.zones[`${d.player}.hand`]] };
    default: return null;
  }
}

/** What an option's cost takes, as a line under it: "sacrifice 1: …", "tap creatures with total power 3 or more: …". */
function costLine(s: GameState, c: CostSlot): string {
  const list = (withPower: boolean) => c.options.map((id) => cardRef(s, id) + (withPower ? ` (power ${characteristics(s, s.objects[id]!).power})` : '')).join(', ');
  if (c.kind === 'tap') return c.power !== undefined ? `tap creatures with total power ${c.power} or more: ${list(true)}` : `tap ${c.count} untapped creature: ${list(false)}`;
  return `${c.kind} ${c.count}: ${list(false)}`;
}

/** The question in words, with its numbered options or what to choose from. */
export function questionText(s: GameState, q: Question): string {
  const me = s.decision!.player;
  switch (q.kind) {
    case 'priority': case 'mulligan': {
      const head = q.kind === 'mulligan' ? 'Question (mulligan): keep this opening hand, or mulligan?' : 'Question (priority): you have priority. Choose one option.';
      const ref = (x: Target) => targetRef(s, me, x) + (x === 'p1' || x === 'p2' ? ` [${x}]` : '');
      const lines = q.options.map((o, i) => {
        const x = o.x !== undefined ? `\n     X: 0 to ${o.x}` : '';
        const t = o.slots?.map((sl, k) => `\n     target ${k + 1}, ${sl.text}: ${sl.legal.map(ref).join(', ') || 'none'}`).join('') ?? '';
        const c = o.costs?.map((cs) => `\n     ${costLine(s, cs)}`).join('') ?? '';
        return `  ${i + 1}. ${o.label}${x}${t}${c}`;
      });
      return [head, ...lines].join('\n');
    }
    case 'attackers':
      return `Question (attackers): choose which creatures attack (any of them, or none).\n  Can attack: ${q.candidates.map((id) => cardRef(s, id)).join(', ')}`;
    case 'blockers':
      return ['Question (blockers): choose blocks (each blocker blocks one attacker), or none.', ...q.candidates.map((c) => `  ${cardRef(s, c.blocker)} can block: ${c.attackers.map((a) => cardRef(s, a)).join(', ')}`)].join('\n');
    case 'cards':
      return `Question (${q.reason}): choose exactly ${q.count} card${q.count > 1 ? 's' : ''} from your hand to ${q.reason === 'discard' ? 'discard' : 'put on the bottom of your library'}.\n  Your hand: ${q.from.map((id) => cardRef(s, id)).join(', ')}`;
  }
}

/** Claude's answer as a choice, or what's wrong with it before the engine sees it. */
export function toChoice(q: Question, a: Answer): Choice | { error: string } {
  switch (q.kind) {
    case 'priority': case 'mulligan': {
      const o = a.option !== undefined ? q.options[a.option - 1] : undefined;
      if (!o) return { error: `Choose an option from 1 to ${q.options.length}` };
      const c = { ...o.choice } as Choice & { x?: number; targets?: string[][]; sacrificing?: string[]; discarding?: string[]; tapping?: string[] };
      if (o.x !== undefined) {
        const x = a.x ?? 0;
        if (!Number.isInteger(x) || x < 0 || x > o.x) return { error: `Give "x" from 0 to ${o.x}` };
        c.x = x;
      }
      if (o.slots) {
        const targets = a.targets ?? [];
        if (targets.length !== o.slots.length) return { error: `This option needs ${o.slots.length} list${o.slots.length > 1 ? 's' : ''} of targets` };
        c.targets = targets;
      }
      for (const cs of o.costs ?? []) {
        const chosen = a[cs.kind];
        if (!chosen) return { error: `This option needs "${cs.kind}": the ids its cost takes` };
        c[cs.kind === 'sacrifice' ? 'sacrificing' : cs.kind === 'discard' ? 'discarding' : 'tapping'] = chosen;
      }
      return c;
    }
    case 'attackers': return { kind: 'attack', attackers: a.attackers ?? [] };
    case 'blockers': return { kind: 'block', blocks: a.blocks ?? [] };
    case 'cards': return { kind: q.reason, cards: a.cards ?? [] };
  }
}

/**
 * A legal answer needing no judgement: pass, keep, no attack, no blocks, the first cards, and for the
 * kinds M1 doesn't ask, the plainest answer (no to a "may", the first option, all damage by the
 * engine's proposal).
 */
export function safeDefault(s: GameState): Choice {
  const d = s.decision!;
  const hand = s.zones[`${d.player}.hand`];
  switch (d.kind) {
    case 'priority': return { kind: 'pass' };
    case 'mulligan': return { kind: 'keep' };
    case 'attackers': return { kind: 'attack', attackers: [] };
    case 'blockers': return { kind: 'block', blocks: [] };
    case 'discard': case 'bottom': return { kind: d.kind, cards: hand.slice(0, d.count) };
    case 'damage': return { kind: 'damage', assign: proposedSplit(s, s.objects[d.attacker]!) };
    case 'legend': return { kind: 'legend', keep: d.objects[0]! };
    case 'triggerOrder': return { kind: 'order', triggers: d.triggers };
    case 'triggerTargets': return { kind: 'targets', targets: triggerTargetOptions(s).map((o) => (o.upTo ? [] : o.legal.slice(0, o.count === 'x' ? 0 : o.count))) };
    case 'may': case 'payOrElse': case 'castFree': return { kind: 'no' };
    case 'chooseColor': return { kind: 'color', color: d.options[0]! };
    case 'arrange': return { kind: 'arrange', top: d.cards, away: [] };
    case 'choose': return d.max !== undefined ? { kind: 'options', indices: [] } : { kind: 'option', index: 0 };
    case 'distribute': return { kind: 'distribute', amounts: { [d.options[0]!]: d.total } };
    case 'pick': return { kind: 'pick', cards: d.orNone ? [] : d.options.slice(0, d.min) };
  }
}
