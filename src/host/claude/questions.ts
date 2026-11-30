/**
 * The engine's questions put to Claude, and Claude's answers turned back into choices (v3.5
 * implementation plan, M1 task 2). M1 covers the questions most of a game is made of: priority (play
 * a land, cast or activate with targets, pass), attackers, blockers, mulligans, cards to put on the
 * bottom, discards. Every other kind is answered with a safe default, counted, so games still finish
 * (M2 covers them all). Casts and activations that need more than targets (modes, X, a cost choice,
 * creatures to tap) aren't offered yet.
 */
import { proposedSplit } from '../../engine/combat';
import { castCost, costChoices } from '../../engine/costs';
import { activatedOf, attackCandidates, blockCandidates, legalActions, targetOptions, triggerTargetOptions } from '../../engine/engine';
import type { TargetSpec } from '../../engine/abilities';
import type { Choice, GameState, ObjectId, PlayerId, Target } from '../../engine/types';
import { spellOf } from '../../engine/state';
import { spellAbility } from '../../engine/stack';
import { legalTargets } from '../../engine/targets';
import { cardRef, costText, targetRef } from './view';

/** One target slot of a cast or activation: how many, and from what. */
export interface TargetSlot { text: string; count: number; upTo: boolean; legal: Target[] }

/** One numbered option. `choice` is the move; `slots`, when it has targets, says what Claude must choose. */
export interface Option { label: string; choice: Choice; slots?: TargetSlot[] }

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
  attackers?: string[];
  blocks?: { blocker: string; attacker: string }[];
  cards?: string[];
  say?: string;
}

const specText = (spec: TargetSpec): string => ('players' in spec ? (spec.players === 'any' ? 'a player' : 'an opponent') : 'any' in spec ? 'any target (a creature or a player)' : 'a matching permanent or card');
const countOf = (spec: TargetSpec): number => ('objects' in spec ? (typeof spec.count === 'number' ? spec.count : spec.count === 'x' ? -1 : 1) : 1);

function slots(s: GameState, p: PlayerId, id: ObjectId, ability?: number): TargetSlot[] | null {
  const out: TargetSlot[] = [];
  // A spell's specs come from spellAbility, which includes an Aura's "enchant" target.
  const specs = ability === undefined
    ? spellAbility(s, id).specs.map((spec) => ({ spec, legal: legalTargets(s, spec, { controller: p, source: id }) }))
    : targetOptions(s, p, id, ability);
  for (const { spec, legal } of specs) {
    const count = countOf(spec);
    if (count < 0) return null; // "X targets": needs X, M2
    out.push({ text: specText(spec), count, upTo: 'objects' in spec && !!spec.upTo, legal });
  }
  return out;
}

/** Whether a cast needs a choice M1 doesn't offer: modes, X, an additional-cost option, or objects to sacrifice or discard. */
function castNeedsMore(s: GameState, p: PlayerId, id: ObjectId): boolean {
  const spell = spellOf(s, id);
  if (spell?.modes || spell?.costOptions) return true;
  if (s.setup.cards[s.objects[id]!.card]!.manaCost.some((m) => m.kind === 'x')) return true;
  const c = costChoices(s, p, castCost(s, id), id);
  return !!(c.sacrifice || c.discard);
}

function activationNeedsMore(s: GameState, p: PlayerId, id: ObjectId, i: number): boolean {
  const a = activatedOf(s, id)[i]!;
  if (a.cost.tapAnother || a.cost.crew !== undefined || a.cost.waterbend === 'x') return true;
  const c = costChoices(s, p, a.cost, id);
  return !!(c.sacrifice || c.discard);
}

function priorityOptions(s: GameState, p: PlayerId): Option[] {
  const out: Option[] = [];
  for (const c of legalActions(s)) {
    if (c.kind === 'pass') out.push({ label: 'Pass', choice: c });
    else if (c.kind === 'play') out.push({ label: `Play ${cardRef(s, c.object)}`, choice: c });
    else if (c.kind === 'cast' && !castNeedsMore(s, p, c.object)) {
      const sl = slots(s, p, c.object);
      if (!sl) continue;
      const cost = costText(s.setup.cards[s.objects[c.object]!.card]!.manaCost);
      out.push({ label: `Cast ${cardRef(s, c.object)}${cost ? ` for ${cost}` : ''}`, choice: c, ...(sl.length ? { slots: sl } : {}) });
    } else if (c.kind === 'activate' && !activationNeedsMore(s, p, c.object, c.ability)) {
      const sl = slots(s, p, c.object, c.ability);
      if (!sl) continue;
      const a = activatedOf(s, c.object)[c.ability]!;
      out.push({ label: `Activate ${cardRef(s, c.object)}: ${a.text}`, choice: c, ...(sl.length ? { slots: sl } : {}) });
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

/** The question in words, with its numbered options or what to choose from. */
export function questionText(s: GameState, q: Question): string {
  const me = s.decision!.player;
  switch (q.kind) {
    case 'priority': case 'mulligan': {
      const head = q.kind === 'mulligan' ? 'Question (mulligan): keep this opening hand, or mulligan?' : 'Question (priority): you have priority. Choose one option.';
      const lines = q.options.map((o, i) => {
        const t = o.slots?.map((sl, k) => `\n     target ${k + 1}: ${sl.upTo ? 'up to ' : ''}${sl.count} of ${sl.text}: ${sl.legal.map((x) => targetRef(s, me, x) + (x === 'p1' || x === 'p2' ? ` [${x}]` : '')).join(', ') || 'none'}`).join('') ?? '';
        return `  ${i + 1}. ${o.label}${t}`;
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
      if (!o.slots) return o.choice;
      const targets = a.targets ?? [];
      if (targets.length !== o.slots.length) return { error: `This option needs ${o.slots.length} list${o.slots.length > 1 ? 's' : ''} of targets` };
      return { ...o.choice, targets } as Choice;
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
    case 'triggerTargets': return { kind: 'targets', targets: triggerTargetOptions(s).map((o) => ('objects' in o.spec && o.spec.upTo ? [] : o.legal.slice(0, countOf(o.spec)))) };
    case 'may': case 'payOrElse': case 'castFree': return { kind: 'no' };
    case 'chooseColor': return { kind: 'color', color: d.options[0]! };
    case 'arrange': return { kind: 'arrange', top: d.cards, away: [] };
    case 'choose': return d.max !== undefined ? { kind: 'options', indices: [] } : { kind: 'option', index: 0 };
    case 'distribute': return { kind: 'distribute', amounts: { [d.options[0]!]: d.total } };
    case 'pick': return { kind: 'pick', cards: d.orNone ? [] : d.options.slice(0, d.min) };
  }
}
