/**
 * The engine's questions put to Claude, and Claude's answers turned back into choices (v3.5
 * implementation plan, M1 task 2). M1 covers the questions most of a game is made of: priority (play
 * a land, cast or activate with targets, pass), attackers, blockers, mulligans, cards to put on the
 * bottom, discards; M2 covers every other kind (task 3), and a safe default stays for fallbacks. Since M2, a cast or activation is laid out whole: each set of modes and
 * each additional-cost option is its own option, with the range of X, the target slots, and what
 * the cost takes, so Claude answers an action in one call.
 */
import { activatedOf, answer, attackCandidates, characteristics, blockCandidates, insteadCost, legalActions, proposedSplit, spellOf, targetOptions, triggerTargetOptions, whyNot } from '../../engine/engine';
import type { Choice, GameState, ObjectId, PlayerId, Target } from '../../engine/types';
import { combatAhead, type Move } from '../controller';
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
export interface Option { label: string; choice: Move; slots?: TargetSlot[]; x?: number; costs?: CostSlot[] }

export type Question =
  | { kind: 'priority'; options: Option[] }
  | { kind: 'mulligan'; options: Option[] }
  | { kind: 'attackers'; candidates: ObjectId[] }
  | { kind: 'blockers'; candidates: { blocker: ObjectId; attackers: ObjectId[] }[] }
  | { kind: 'cards'; reason: 'discard' | 'bottom'; count: number; from: ObjectId[] }
  /** Numbered options, one taken (legend rule, may, pay-or-else, colour, choose, cast-for-free), or with `many`, up to that many. */
  | { kind: 'options'; decision: string; head: string; about?: ObjectId[]; options: Option[]; many?: { max: number; exclusive?: (string | null)[] } }
  /** Claude's triggers that go on the stack together: `triggers[k]` is the engine's index of item k + 1. */
  | { kind: 'order'; triggers: number[]; items: string[] }
  | { kind: 'targets'; head: string; slots: TargetSlot[] }
  /** Scry (`bottom`) or surveil (`graveyard`): which looked-at cards stay on top, in order. */
  | { kind: 'arrange'; cards: ObjectId[]; to: 'bottom' | 'graveyard' }
  | { kind: 'pick'; head: string; options: ObjectId[]; shown: ObjectId[]; min: number; max: number; orNone: boolean; maxPower?: number }
  /** Amounts to give out: counters (distribute), or an attacker's combat damage (`damage`, blockers in order, then the player with trample). */
  | { kind: 'amounts'; head: string; to: (ObjectId | 'player')[]; total: number; damage?: { proposed: Record<string, number> } };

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
  /** For a choose with several options taken: their numbers. */
  options?: number[];
  /** Trigger order: the numbers of the listed triggers, the first put on the stack first. */
  order?: number[];
  /** Arrange: the ids kept on top, top card first. */
  top?: string[];
  /** Distribute or damage: what each id (or "player") gets. */
  amounts?: { id: string; amount: number }[];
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
    if (c.kind === 'pass') {
      out.push({ label: 'Pass', choice: c });
      // Passing ahead out loud, as a person can: offered in every window, so announcing tells nothing about the hand.
      if (combatAhead(s)) out.push({ label: 'Pass this combat (out loud: it ends if your opponent casts or activates something)', choice: { kind: 'passAhead', until: 'combat' } });
      out.push({ label: 'Pass until end of turn (out loud: it ends if your opponent casts or activates something)', choice: { kind: 'passAhead', until: 'turn' } });
    }
    else if (c.kind === 'play') out.push({ label: `Play ${cardRef(s, c.object)}`, choice: c });
    else if (c.kind === 'cast') {
      // What casting it costs now: a permission's cost in place of the mana cost (airbending's {2}, flashback, free), as the engine charges.
      const printedCost = costText(s.setup.cards[s.objects[c.object]!.card]!.manaCost);
      const instead = insteadCost(s, p, c.object);
      const cost = instead ? `${instead === 'free' ? 'free' : instead}${printedCost ? ` (instead of its mana cost ${printedCost})` : ''}` : printedCost;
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
  // Resigning (D23): always last, so it is never the option a slip lands on.
  out.push({ label: 'Resign the game (your opponent wins at once)', choice: { kind: 'concede', player: p } });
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
    case 'legend': return { kind: 'options', decision: d.kind, head: `you control more than one legendary permanent named ${d.name}: keep one, the rest go to the graveyard`, options: d.objects.map((id) => ({ label: `Keep ${cardRef(s, id)}`, choice: { kind: 'legend', keep: id } })) };
    case 'may': return { kind: 'options', decision: d.kind, head: `you may: ${d.text}`, options: [{ label: 'Yes', choice: { kind: 'yes' } }, { label: 'No', choice: { kind: 'no' } }] };
    case 'payOrElse': {
      const cost = `${d.cost}${d.waterbend ? `${d.cost ? ' and ' : ''}waterbend ${d.waterbend}` : ''}`;
      const head = d.reward ? `you may pay ${cost}; if you do: ${d.reward}` : `pay ${cost}, or else: ${d.otherwise ?? 'the effect happens'}`;
      return { kind: 'options', decision: d.kind, head, options: answerable(s, [{ label: `Pay ${cost}`, choice: { kind: 'yes' } }, { label: "Don't pay", choice: { kind: 'no' } }]) };
    }
    case 'chooseColor': return { kind: 'options', decision: d.kind, head: `choose a colour for ${cardRef(s, d.object)}`, options: d.options.map((color) => ({ label: color, choice: { kind: 'color', color } })) };
    case 'choose': return {
      kind: 'options', decision: d.kind, head: d.text, ...(d.cards?.length ? { about: d.cards } : {}),
      options: d.options.map((label, index) => ({ label, choice: d.max !== undefined ? { kind: 'options', indices: [index] } : { kind: 'option', index } })),
      ...(d.max !== undefined ? { many: { max: d.max, ...(d.exclusive ? { exclusive: d.exclusive } : {}) } } : {}),
    };
    case 'castFree': return { kind: 'options', decision: d.kind, head: `you may cast one of these without paying its mana cost${d.exileAfter ? ' (then it is exiled)' : ''}`, options: [{ label: "Don't cast", choice: { kind: 'no' } }, ...d.options.flatMap((id) => freeCastOptions(s, d.player, id))] };
    case 'triggerOrder': return { kind: 'order', triggers: d.triggers, items: d.triggers.map((i) => { const t = s.pendingTriggers[i]!; return `${t.sourceName}: ${t.ability.text}`; }) };
    case 'triggerTargets': {
      const t = s.pendingTriggers[d.trigger]!;
      return { kind: 'targets', head: `${t.sourceName}: ${t.ability.text}`, slots: triggerTargetOptions(s).map((o) => ({ text: o.text, count: o.count, upTo: o.upTo, legal: o.legal })) };
    }
    case 'arrange': return { kind: 'arrange', cards: d.cards, to: d.to };
    case 'pick': return { kind: 'pick', head: d.text, options: d.options, shown: d.from.filter((id) => !d.options.includes(id)), min: d.min, max: d.max, orNone: !!d.orNone, ...(d.maxPower !== undefined ? { maxPower: d.maxPower } : {}) };
    case 'distribute': return { kind: 'amounts', head: d.text, to: d.options, total: d.total };
    case 'damage': {
      const proposed = proposedSplit(s, s.objects[d.attacker]!);
      return { kind: 'amounts', head: `assign ${d.power} combat damage from ${cardRef(s, d.attacker)} among the creatures blocking it${d.trample ? ', and the defending player (trample)' : ''}`, to: [...d.blockers, ...(d.trample ? ['player' as const] : [])], total: d.power, damage: { proposed } };
    }
  }
}

/** The options the engine would accept as they stand (a payment it can't make is left out). */
const answerable = (s: GameState, options: Option[]) => options.filter((o) => o.choice.kind !== 'passAhead' && !('refused' in answer(s, o.choice)));

/** A card that may be cast without paying its mana cost: one option per set of modes, with its target slots (X is 0, no cost to choose). */
function freeCastOptions(s: GameState, p: PlayerId, id: ObjectId): Option[] {
  const m = spellOf(s, id)?.modes;
  const sets = m ? modeSets(m.options.length, m.min, m.max) : [undefined];
  return sets.flatMap((modes) => {
    const slots = targetOptions(s, p, { kind: 'cast', object: id, ...(modes ? { modes } : {}), x: 0 });
    if (slots.some((t) => !t.upTo && typeof t.count === 'number' && t.legal.length < t.count)) return [];
    const choice: Choice = { kind: 'cast', object: id, ...(modes ? { modes } : {}) };
    return [{ label: `Cast ${cardRef(s, id)}${modeWords(s, id, modes)}`, choice, ...(slots.length ? { slots: slots.map((t) => ({ text: t.text, count: t.count, upTo: t.upTo, legal: t.legal })) } : {}) }];
  });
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
    case 'options': {
      const how = q.many ? ` Choose up to ${q.many.max} of the options, as "options"${q.many.exclusive?.some(Boolean) ? ' (options marked with the same letter exclude each other)' : ''}.` : ' Choose one option.';
      const mark = (i: number) => (q.many?.exclusive?.[i] ? ` (${q.many.exclusive[i]})` : '');
      const ref = (x: Target) => targetRef(s, me, x) + (x === 'p1' || x === 'p2' ? ` [${x}]` : '');
      return [`Question (${q.decision}): ${q.head}.${how}`, ...(q.about ? [`  About: ${q.about.map((id) => cardRef(s, id)).join(', ')}`] : []),
        ...q.options.map((o, i) => `  ${i + 1}. ${o.label}${mark(i)}${o.slots?.map((sl, k) => `\n     target ${k + 1}, ${sl.text}: ${sl.legal.map(ref).join(', ') || 'none'}`).join('') ?? ''}`)].join('\n');
    }
    case 'order':
      return ['Question (triggerOrder): these triggers of yours go on the stack together. Give all their numbers as "order": the first goes on the stack first, so it resolves last.', ...q.items.map((x, i) => `  ${i + 1}. ${x}`)].join('\n');
    case 'targets': {
      const ref = (x: Target) => targetRef(s, me, x) + (x === 'p1' || x === 'p2' ? ` [${x}]` : '');
      return [`Question (triggerTargets): choose targets for ${q.head}`, ...q.slots.map((sl, k) => `  target ${k + 1}, ${sl.text}: ${sl.legal.map(ref).join(', ') || 'none'}`)].join('\n');
    }
    case 'arrange':
      return `Question (arrange): you look at the top ${q.cards.length} card${q.cards.length > 1 ? 's' : ''} of your library (${q.to === 'bottom' ? 'scry' : 'surveil'}). Give "top": the ids that stay on top, top card first; the rest go to ${q.to === 'bottom' ? 'the bottom of your library' : 'your graveyard'}.\n  Cards: ${q.cards.map((id) => cardRef(s, id)).join(', ')}`;
    case 'pick': {
      const n = q.min === q.max ? `exactly ${q.min}` : q.min ? `${q.min} to ${q.max}` : `up to ${q.max}`;
      const power = (id: ObjectId) => (q.maxPower !== undefined ? ` (power ${characteristics(s, s.objects[id]!).power})` : '');
      return [`Question (pick): ${q.head}. Give "cards": ${n} of these${q.orNone ? ', or none' : ''}${q.maxPower !== undefined ? `, with total power ${q.maxPower} or less` : ''}.`,
        `  Choose from: ${q.options.map((id) => cardRef(s, id) + power(id)).join(', ')}`, ...(q.shown.length ? [`  Also shown: ${q.shown.map((id) => cardRef(s, id)).join(', ')}`] : [])].join('\n');
    }
    case 'amounts': {
      const name = (x: ObjectId | 'player') => (x === 'player' ? 'the defending player [player]' : cardRef(s, x));
      const left = (x: ObjectId) => { const c = characteristics(s, s.objects[x]!); return ` (needs ${Math.max(0, c.toughness - s.objects[x]!.damage)} more to be lethal)`; };
      if (q.damage) {
        return [`Question (damage): ${q.head}. Give "amounts": each id with its damage, ${q.total} in all. In the order listed, each blocker must be assigned lethal damage before the next one${q.to.includes('player') ? ' or the player' : ''} gets any.`,
          ...q.to.map((x, i) => `  ${i + 1}. ${name(x)}${x === 'player' ? '' : left(x)}`), `  The app's split: ${Object.entries(q.damage.proposed).map(([k, v]) => `${k === 'player' ? 'player' : k} ${v}`).join(', ')}`].join('\n');
      }
      return [`Question (distribute): ${q.head}. Give "amounts": each id with how many it gets, exactly ${q.total} in all.`, `  Among: ${q.to.map(name).join(', ')}`].join('\n');
    }
  }
}

/** Claude's answer as a choice, or what's wrong with it before the engine sees it. */
export function toChoice(q: Question, a: Answer): Move | { error: string } {
  switch (q.kind) {
    case 'priority': case 'mulligan': {
      const o = a.option !== undefined ? q.options[a.option - 1] : undefined;
      if (!o) return { error: `Choose an option from 1 to ${q.options.length}` };
      if (o.choice.kind === 'passAhead') return o.choice;
      const c = { ...o.choice } as Choice & { x?: number; targets?: string[][]; sacrificing?: string[]; discarding?: string[]; tapping?: string[] };
      if (o.x !== undefined) {
        const x = a.x ?? 0;
        if (!Number.isInteger(x) || x < 0 || x > o.x) return { error: `Give "x" from 0 to ${o.x}` };
        c.x = x;
      }
      if (o.slots) {
        // An "up to" slot may be left out only where it can take none anyway (Crashing Wave with
        // X = 0). Left out where it could take some, it's more likely forgotten than meant: Azula
        // cast Crashing Wave with X = 7 "to tap their blockers" and named none. So ask; [] is none.
        const none = (sl: TargetSlot) => sl.upTo && (sl.count === 'x' ? (c.x ?? 0) === 0 : sl.count === 0);
        const targets = o.slots.map((sl, k) => a.targets?.[k] ?? (none(sl) ? [] : undefined));
        if (targets.some((t) => !t) || (a.targets?.length ?? 0) > o.slots.length) return { error: `This option needs ${o.slots.length} list${o.slots.length > 1 ? 's' : ''} of targets in "targets" (an empty list for none of an "up to" target)` };
        c.targets = targets as string[][];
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
    case 'options': {
      if (q.many) {
        const nums = a.options ?? (a.option !== undefined ? [a.option] : []);
        if (nums.some((n) => !q.options[n - 1])) return { error: `Choose options from 1 to ${q.options.length}` };
        return { kind: 'options', indices: nums.map((n) => (q.options[n - 1]!.choice as { indices: number[] }).indices[0]!) };
      }
      const o = a.option !== undefined ? q.options[a.option - 1] : undefined;
      if (!o) return { error: `Choose an option from 1 to ${q.options.length}` };
      if (!o.slots) return o.choice;
      const targets = a.targets ?? [];
      if (targets.length !== o.slots.length) return { error: `This option needs ${o.slots.length} list${o.slots.length > 1 ? 's' : ''} of targets` };
      return { ...o.choice, targets } as Choice;
    }
    case 'order': {
      const order = a.order ?? [];
      if (order.length !== q.triggers.length || new Set(order).size !== order.length || order.some((n) => !Number.isInteger(n) || n < 1 || n > q.triggers.length)) return { error: `Give "order": each number from 1 to ${q.triggers.length} once` };
      return { kind: 'order', triggers: order.map((n) => q.triggers[n - 1]!) };
    }
    case 'targets': {
      const targets = a.targets ?? [];
      if (targets.length !== q.slots.length) return { error: `Give ${q.slots.length} list${q.slots.length > 1 ? 's' : ''} of targets` };
      return { kind: 'targets', targets };
    }
    case 'arrange': {
      const top = a.top ?? [];
      if (top.some((id) => !q.cards.includes(id))) return { error: 'Give "top": ids of the looked-at cards' };
      return { kind: 'arrange', top, away: q.cards.filter((id) => !top.includes(id)) };
    }
    case 'pick': return { kind: 'pick', cards: a.cards ?? [] };
    case 'amounts': {
      const amounts: Record<string, number> = {};
      for (const { id, amount } of a.amounts ?? []) amounts[id] = (amounts[id] ?? 0) + amount;
      return q.damage ? { kind: 'damage', assign: amounts } : { kind: 'distribute', amounts };
    }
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
