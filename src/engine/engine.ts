/**
 * The decision loop (technical design, "The decision loop"): three pure functions. `start` deals
 * and runs to the first decision; `legalActions` lists what the waiting player may answer;
 * `answer` checks a choice, applies it, and runs forward until the rules need the next choice.
 * The engine always gives priority as the rules say: passing for players is the controller's job.
 */
import type { ActivatedAbility, TargetSpec } from './abilities';
import { characteristics, isType, summoningSick, view } from './characteristics';
import { attackers, canAttack, canBlock, checkAttack, checkBlocks, blockersOf, checkSplit, dealCombatDamage, declareAttackers, declareBlockers, endCombat, hasFirstStrikeStep, splitsToAsk } from './combat';
import { runEffects } from './effects';
import { holds, matches, select, type Context } from './evaluate';
import { parseCost } from './mana';
import { castCost, costChoiceMissing, costChoiceProblem, costChoices, firstCreatureFlash, payCostChoices, usedFirstReductions } from './costs';
import { costToPay, pay, riderCounters, spellPayment, waterbendOf, whyNotPayment } from './payment';
import { seedRng } from './rng';
import { stateBasedActions } from './sba';
import { activatedAbilities, activatedOf, activationKey, battlefield, controlledBy, createObject, draw, event, move, obj, shuffleLibrary, spellOf, zoneOf } from './state';
import { checkTargets, hasTargets, isLegalTarget, legalTargets, onlyChoice, targetText } from './targets';
import { fire } from './triggers';
import type { Choice, Color, Decision, GameObject, GameSetup, GameState, ObjectId, PendingTrigger, PlayerId, Refusal, Step, Target, ZoneId } from './types';
import { COLORS, PLAYERS, STEPS, eventFacts, other } from './types';
import { addCounters, discardCard, leaveBattlefield, putOntoBattlefield, sacrifice, tap, untap } from './zones';
import { onStack, spellAbility } from './stack';
import { permissionToPlay, usedPermission } from './permissions';
import { entersChoosingColor, untapsEveryUntapStep } from './replacements';
import { happened, record } from './history';

const HAND_SIZE = 7;
const STARTING_LIFE = 20;
const PERMANENT_TYPES = ['Creature', 'Artifact', 'Enchantment', 'Planeswalker', 'Battle'];

/** A colour as the log says it: "chooses green". */
const COLOR_WORDS: Record<Color, string> = { W: 'white', U: 'blue', B: 'black', R: 'red', G: 'green' };
const playerName = (s: GameState, p: PlayerId) => s.setup.players[p].name;
const nameOf = (s: GameState, id: ObjectId) => characteristics(s, obj(s, id)).name;
const ctxFor = (p: PlayerId, source: ObjectId): Context => ({ controller: p, source });
const hand = (s: GameState, p: PlayerId) => s.zones[zoneOf(p, 'hand')];

export function start(setup: GameSetup, seed: number): GameState {
  const zones = {} as Record<ZoneId, ObjectId[]>;
  for (const p of PLAYERS) for (const z of ['library', 'hand', 'graveyard', 'exile'] as const) zones[zoneOf(p, z)] = [];
  zones.battlefield = [];
  zones.stack = [];
  const emptyPool = () => ({ W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 });
  const s: GameState = {
    seq: 0, setup, turn: 0, active: setup.first, step: 'untap', priority: null, passes: 0,
    players: Object.fromEntries(PLAYERS.map((p) => [p, {
      life: STARTING_LIFE, pool: emptyPool(), combatPool: emptyPool(), landsPlayed: 0, extraLands: 0, drewFromEmpty: false, mulligans: 0, kept: false, counters: {}, known: { top: [] as ObjectId[], bottom: [] as ObjectId[] },
    }])) as GameState['players'],
    objects: {}, zones, nextId: 1, nextTimestamp: 1, rng: seedRng(seed), decision: null, assignments: {},
    result: null, events: [], pendingTurnBased: false, effects: [], pendingTriggers: [], resolving: null, delayed: [],
    activatedThisTurn: {}, exhausted: {}, lastKnown: {}, thisTurn: [],
  };
  for (const p of PLAYERS) {
    for (const card of setup.players[p].deck) {
      if (!setup.cards[card]) throw new Error(`no card data for ${card} in ${p}'s deck`);
      createObject(s, card, p, zoneOf(p, 'library'));
    }
    shuffleLibrary(s, p);
    draw(s, p, HAND_SIZE);
  }
  s.decision = { kind: 'mulligan', player: setup.first };
  return s;
}

// ---------------------------------------------------------------------------------------------
// What a player may do now.

const sorcerySpeed = (s: GameState, p: PlayerId) =>
  s.active === p && (s.step === 'main1' || s.step === 'main2') && s.zones.stack.length === 0;

/** Why `p` can't play this land now, or null. */
function whyNotPlay(s: GameState, p: PlayerId, id: ObjectId): string | null {
  const o = s.objects[id];
  if (!o || (o.zone !== zoneOf(p, 'hand') && !permissionToPlay(s, p, id, true))) return 'Not in your hand';
  if (!isType(s, o, 'Land')) return 'Not a land';
  if (!sorcerySpeed(s, p)) return 'Lands are played in your main phase with an empty stack';
  if (s.players[p].landsPlayed >= 1 + s.players[p].extraLands) return 'You have played a land this turn';
  return null;
}

function checkModes(s: GameState, id: ObjectId, modes?: number[]): string | null {
  const m = spellOf(s, id)?.modes;
  if (!m) return modes?.length ? 'This spell has no modes' : null;
  if (!modes) return 'Choose modes';
  if (modes.length < m.min || modes.length > m.max) return m.min === m.max ? `Choose ${m.min} mode${m.min > 1 ? 's' : ''}` : `Choose ${m.min} to ${m.max} modes`;
  if (modes.some((i) => !m.options[i])) return 'No such mode';
  if (new Set(modes).size !== modes.length && m.max < 3) return 'A mode is chosen twice';
  return null;
}

/**
 * Why `p` can't cast this card now, or null. With `targets`, also whether those are legal; with
 * `option` and `sacrificing`, whether that additional-cost choice can be paid.
 */
function whyNotCast(s: GameState, p: PlayerId, id: ObjectId, targets?: Target[][], modes?: number[], x = 0, option?: number, sacrificing?: ObjectId[], discarding?: ObjectId[]): string | null {
  const o = s.objects[id];
  if (!o || (o.zone !== zoneOf(p, 'hand') && !permissionToPlay(s, p, id, false))) return 'Not in your hand';
  if (isType(s, o, 'Land')) return 'Lands are played, not cast';
  const spellDef = spellOf(s, id);
  const instantSpeed = isType(s, o, 'Instant') || characteristics(s, o).keywords.includes('flash')
    || (!!spellDef?.flashIf && holds(s, view(s), spellDef.flashIf, ctxFor(p, id)))
    || (isType(s, o, 'Creature') && firstCreatureFlash(s, p));
  if (!instantSpeed && !sorcerySpeed(s, p)) return 'Only in your main phase with an empty stack';
  const spell = spellOf(s, id);
  const options = spell?.costOptions;
  if (options) {
    if (option !== undefined && !options[option]) return 'No such cost';
    const why = (i: number) => costProblem(s, p, id, x, i, sacrificing, discarding, targets);
    if (option !== undefined) { const bad = why(option); if (bad) return bad; } else if (options.every((_, i) => why(i))) return why(0);
  } else { const bad = costProblem(s, p, id, x, undefined, sacrificing, discarding, targets); if (bad) return bad; }
  if (spell?.modes && targets === undefined) {
    // Castable if enough modes could each be chosen with legal targets.
    const ok = spell.modes.options.filter((m) => hasTargets(s, m.targets ?? [], ctxFor(p, id))).length;
    return ok >= spell.modes.min ? null : 'No legal target';
  }
  if (targets !== undefined) { const bad = checkModes(s, id, modes); if (bad) return bad; }
  const { specs } = spellAbility(s, id, modes);
  const ctx = { ...ctxFor(p, id), x }; // "up to X target creatures"
  if (!hasTargets(s, specs, ctx)) return 'No legal target';
  return targets === undefined ? null : checkTargets(s, specs, targets, ctx);
}

/** Why this spell's costs can't be paid now (with additional-cost option `option`, and these choices, if made), or null. */
function costProblem(s: GameState, p: PlayerId, id: ObjectId, x: number, option?: number, sacrificing?: ObjectId[], discarding?: ObjectId[], targets?: Target[][]): string | null {
  if (!spellPayment(s, p, id, x, option, targets)) return 'Not enough mana of the right colours';
  return costChoiceProblem(costChoices(s, p, castCost(s, id, option), id), sacrificing, discarding);
}

/** Creatures that could be tapped for a "tap an untapped creature you control" cost, or to crew this Vehicle. */
export function tapCandidates(s: GameState, p: PlayerId, a: ActivatedAbility, source?: ObjectId): ObjectId[] {
  const f = a.cost.tapAnother ?? (a.cost.crew !== undefined ? {} : undefined);
  if (!f) return [];
  return controlledBy(s, p).filter((o) => o.id !== source && !o.tapped && isType(s, o, 'Creature') && matches(s, view(s), o, f, ctxFor(p, o.id))).map((o) => o.id);
}

const powerOf = (s: GameState, ids: ObjectId[]) => ids.reduce((n, id) => n + characteristics(s, obj(s, id)).power, 0);

/** Why `p` can't activate ability `index` of this permanent now, or null. With `targets`, also whether those are legal. */
function whyNotActivate(s: GameState, p: PlayerId, id: ObjectId, index: number, targets?: Target[][], tapping?: ObjectId[], sacrificing?: ObjectId[], discarding?: ObjectId[]): string | null {
  const o = s.objects[id];
  const a = o ? activatedOf(s, id)[index] : undefined;
  if (!o || !a) return 'No such ability';
  const where = a.zone ? zoneOf(p, a.zone) : 'battlefield';
  if (o.zone !== where || (where === 'battlefield' ? o.controller !== p : o.owner !== p)) {
    return a.zone === 'hand' ? 'Not in your hand' : a.zone === 'graveyard' ? 'Not in your graveyard' : 'Not a permanent you control';
  }
  if (a.timing === 'sorcery' && !sorcerySpeed(s, p)) return 'Only as a sorcery';
  if (a.timing === 'yourTurn' && s.active !== p) return 'Only during your turn';
  if (a.oncePerTurn && s.activatedThisTurn[activationKey(s, id, index)]) return 'Only once each turn';
  if (a.exhaust && s.exhausted[activationKey(s, id, index)]) return 'Exhaust: it has been activated';
  if (a.cost.tap && o.tapped) return 'It is tapped';
  if (a.cost.tap && isType(s, o, 'Creature') && summoningSick(s, o)) return 'It came under your control this turn';
  if (a.cost.payLife && s.players[p].life < a.cost.payLife) return 'Not enough life';
  if (a.cost.removeCounter && !Object.values(o.counters).some((n) => n > 0)) return 'It has no counters to remove';
  if (a.cost.tapAnother) {
    const can = tapCandidates(s, p, a);
    if (!can.length) return 'No untapped creature to tap';
    if (tapping && (tapping.length !== 1 || !can.includes(tapping[0]!))) return 'Choose an untapped creature you control to tap';
  }
  if (a.cost.crew !== undefined) {
    // Crew N (702.122): any untapped creatures, summoning-sick ones too, with total power N or more.
    const can = tapCandidates(s, p, a, id);
    if (powerOf(s, can) < a.cost.crew) return `Not enough untapped creatures to crew ${a.cost.crew}`;
    if (tapping && (new Set(tapping).size !== tapping.length || tapping.some((t) => !can.includes(t)) || powerOf(s, tapping) < a.cost.crew)) return `Choose creatures with total power ${a.cost.crew} or more`;
  }
  const chosenCost = costChoiceProblem(costChoices(s, p, a.cost, id), sacrificing, discarding);
  if (chosenCost) return chosenCost;
  // Mana for the cost comes from other sources when the ability taps this one.
  if ((a.cost.mana || a.cost.waterbend) && !costToPay(s, p, parseCost(a.cost.mana ?? ''), waterbendOf(a.cost), { source: id, tapsSource: !!a.cost.tap })) return 'Not enough mana of the right colours';
  if (!hasTargets(s, a.targets ?? [], ctxFor(p, id))) return 'No legal target';
  return targets === undefined ? null : checkTargets(s, a.targets ?? [], targets, ctxFor(p, id));
}

/** A spell moves to the stack as it's cast (601.2a), counted for "creature spells you cast this turn" and storm. */
function toStack(s: GameState, p: PlayerId, id: ObjectId): GameObject {
  record(s, { kind: 'cast', player: p, creature: isType(s, obj(s, id), 'Creature') });
  const spell = move(s, id, 'stack', { controller: p });
  spell.castNumber = happened(s, 'cast').length;
  return spell;
}

/** A spell becomes cast (601.2i): cast triggers, then "becomes the target" ones. */
function cast(s: GameState, p: PlayerId, id: ObjectId): void {
  fire(s, { kind: 'cast', object: id, player: p });
  targeted(s, id);
}

/**
 * Every choice the waiting player may make now, where the choices can be listed. Casts and
 * activations are listed without targets; `targetOptions` gives what each could target.
 */
export function legalActions(s: GameState): Choice[] {
  const d = s.decision;
  if (!d) return [];
  switch (d.kind) {
    case 'mulligan': return [{ kind: 'keep' }, { kind: 'mulligan' }];
    case 'legend': return d.objects.map((keep) => ({ kind: 'legend', keep }));
    case 'may': case 'payOrElse': return [{ kind: 'yes' }, { kind: 'no' }];
    case 'choose': return d.max !== undefined ? [{ kind: 'options', indices: [] }] : d.options.map((_, index) => ({ kind: 'option', index }));
    case 'castFree': return [{ kind: 'no' }, ...d.options.map((object): Choice => ({ kind: 'cast', object }))];
    case 'priority': {
      const p = d.player;
      const out: Choice[] = [{ kind: 'pass' }];
      for (const id of hand(s, p)) {
        if (!whyNotPlay(s, p, id)) out.push({ kind: 'play', object: id });
        if (!whyNotCast(s, p, id)) out.push({ kind: 'cast', object: id });
      }
      const top = s.zones[zoneOf(p, 'library')].slice(-1);
      for (const id of [...s.zones['p1.exile'], ...s.zones['p2.exile'], ...top, ...s.zones[zoneOf(p, 'graveyard')]]) {
        if (!whyNotPlay(s, p, id)) out.push({ kind: 'play', object: id });
        if (!whyNotCast(s, p, id)) out.push({ kind: 'cast', object: id });
      }
      const withAbilities = [...controlledBy(s, p).map((o) => o.id), ...hand(s, p), ...s.zones[zoneOf(p, 'graveyard')]];
      for (const id of withAbilities) {
        activatedOf(s, id).forEach((a, i) => { if (!a.mana && !whyNotActivate(s, p, id, i)) out.push({ kind: 'activate', object: id, ability: i }); });
      }
      return out;
    }
    default: return [];
  }
}

/** A play, cast or activation: complete, or in progress (before its targets are chosen). */
export type Action = Extract<Choice, { kind: 'play' | 'cast' | 'activate' }>;

/**
 * Why `p` can't take this action now, or null. Without `targets`, whether it could be taken with
 * some targets; with them, whether those are legal too. `answer` refuses with the same reasons.
 */
export function whyNot(s: GameState, p: PlayerId, a: Action): string | null {
  switch (a.kind) {
    case 'play': return whyNotPlay(s, p, a.object);
    case 'cast': return whyNotCast(s, p, a.object, a.targets, a.modes, a.x ?? 0, a.cost, a.sacrificing, a.discarding);
    case 'activate': return whyNotActivate(s, p, a.object, a.ability, a.targets, a.tapping, a.sacrificing, a.discarding);
  }
}

/** One target slot: what it may target now, how many (`'x'` until X is chosen), and its words. */
/**
 * A note for an ability that would choose from cards exiled with its permanent when none are (Koh's
 * "Pay 1 life: Choose a creature card exiled with Koh"): it may still be activated, for nothing.
 */
export function emptyChoiceNote(s: GameState, id: ObjectId, index: number): string | null {
  const o = s.objects[id];
  const a = o ? activatedOf(s, id)[index] : undefined;
  if (!o || !a) return null;
  const ctx = { controller: o.controller, source: id };
  const empty = a.effects.some((e) => 'choose' in e && e.choose.exiledWithSource && select(s, view(s), e.choose, ctx).length === 0);
  return empty ? 'Nothing is exiled with it yet: you would pay for nothing' : null;
}

export interface TargetSlot { spec: TargetSpec; legal: Target[]; count: number | 'x'; upTo: boolean; text: string }

function slot(s: GameState, spec: TargetSpec, ctx: Context): TargetSlot {
  const count = 'objects' in spec ? (spec.count === 'x' ? ctx.x ?? 'x' : spec.count ?? 1) : 1;
  return { spec, legal: legalTargets(s, spec, ctx), count, upTo: 'objects' in spec && !!spec.upTo, text: targetText(spec) };
}

/**
 * The target slots of a cast, with the modes and X chosen so far, or of an activation: an Aura's
 * "enchant" is its target, and a modal spell has the slots of its chosen modes.
 */
export function targetOptions(s: GameState, p: PlayerId, a: Extract<Action, { kind: 'cast' | 'activate' }>): TargetSlot[] {
  const specs = a.kind === 'cast' ? spellAbility(s, a.object, a.modes).specs : activatedOf(s, a.object)[a.ability]?.targets ?? [];
  const ctx: Context = { ...ctxFor(p, a.object), ...(a.kind === 'cast' && a.x !== undefined ? { x: a.x } : {}) };
  return specs.map((spec) => slot(s, spec, ctx));
}

/** For a "triggerTargets" decision: the trigger's target slots. */
export function triggerTargetOptions(s: GameState): TargetSlot[] {
  const d = s.decision;
  if (d?.kind !== 'triggerTargets') return [];
  const t = s.pendingTriggers[d.trigger]!;
  return (t.ability.targets ?? []).map((spec) => slot(s, spec, triggerCtx(t)));
}

/** Creatures that may attack now; for the UI and for tests. */
export const attackCandidates = (s: GameState) => battlefield(s).filter((o) => canAttack(s, o)).map((o) => o.id);

/** Each legal blocker with the attackers it may block. */
export const blockCandidates = (s: GameState) => battlefield(s).flatMap((b) => {
  const can = attackers(s).filter((a) => canBlock(s, b, a)).map((a) => a.id);
  return can.length ? [{ blocker: b.id, attackers: can }] : [];
});

// ---------------------------------------------------------------------------------------------
// Answering.

export function answer(state: GameState, choice: Choice): GameState | Refusal {
  const d = state.decision;
  if (!d) return { refused: state.result ? 'The game is over' : 'Nothing to decide' };
  // The setup (decks and card data) never changes, so every state shares it; the rest is copied.
  const { setup, ...rest } = state;
  const s: GameState = { ...structuredClone(rest), setup };
  if (choice.kind === 'concede') {
    s.decision = null;
    s.result = { winner: other(choice.player), reason: `${playerName(s, choice.player)} resigns` };
    event(s, s.result.reason);
    s.seq++;
    return s;
  }
  s.decision = null;
  const refusal = apply(s, d, choice);
  if (refusal) return { refused: refusal };
  s.seq++;
  run(s);
  return s;
}

const wrong = (d: Decision, c: Choice) => `Expected an answer to "${d.kind}", got "${c.kind}"`;

function apply(s: GameState, d: Decision, c: Choice): string | null {
  const p = d.player;
  switch (d.kind) {
    case 'mulligan': {
      if (c.kind === 'keep') {
        s.players[p].kept = true;
        event(s, `${playerName(s, p)} keeps ${hand(s, p).length} cards`);
        if (s.players[p].mulligans > 0) s.decision = { kind: 'bottom', player: p, count: s.players[p].mulligans };
        else nextMulligan(s, p);
        return null;
      }
      if (c.kind !== 'mulligan') return wrong(d, c);
      s.players[p].mulligans++;
      for (const id of [...hand(s, p)]) move(s, id, zoneOf(p, 'library'));
      shuffleLibrary(s, p);
      draw(s, p, HAND_SIZE);
      event(s, `${playerName(s, p)} mulligans`);
      s.decision = { kind: 'mulligan', player: p };
      return null;
    }
    case 'bottom': {
      if (c.kind !== 'bottom') return wrong(d, c);
      const bad = checkCards(s, p, c.cards, d.count);
      if (bad) return bad;
      const names = c.cards.map((id) => nameOf(s, id));
      for (const id of c.cards) move(s, id, zoneOf(p, 'library'), { bottom: true });
      const text = `${playerName(s, p)} puts ${d.count} card${d.count > 1 ? 's' : ''} on the bottom of their library`;
      event(s, text, { by: p, text: `${text}: ${names.join(', ')}` });
      nextMulligan(s, p);
      return null;
    }
    case 'priority': return applyPriority(s, p, c);
    case 'attackers': {
      if (c.kind !== 'attack') return wrong(d, c);
      const bad = checkAttack(s, c.attackers);
      if (bad) return bad;
      declareAttackers(s, c.attackers);
      finishTurnBased(s);
      return null;
    }
    case 'blockers': {
      if (c.kind !== 'block') return wrong(d, c);
      const bad = checkBlocks(s, c.blocks);
      if (bad) return bad;
      declareBlockers(s, c.blocks);
      finishTurnBased(s);
      return null;
    }
    case 'damage': {
      if (c.kind !== 'damage') return wrong(d, c);
      const bad = checkSplit(s, obj(s, d.attacker), c.assign);
      if (bad) return bad;
      s.assignments[d.attacker] = c.assign;
      return null; // the damage step's turn-based action picks up the next split, or deals damage
    }
    case 'discard': {
      if (c.kind !== 'discard') return wrong(d, c);
      const bad = checkCards(s, p, c.cards, d.count);
      if (bad) return bad;
      for (const id of c.cards) discardCard(s, p, id);
      return null;
    }
    case 'legend': {
      if (c.kind !== 'legend') return wrong(d, c);
      if (!d.objects.includes(c.keep)) return 'Keep one of the named permanents';
      const rest = d.objects.filter((id) => id !== c.keep);
      for (const id of rest) event(s, `${nameOf(s, id)} goes to the graveyard (legend rule)`);
      leaveBattlefield(s, rest, 'graveyard', { dies: true });
      return null;
    }
    case 'triggerOrder': {
      if (c.kind !== 'order') return wrong(d, c);
      const mine = d.triggers;
      if ([...c.triggers].sort().join() !== [...mine].sort().join()) return 'Order every one of your triggers';
      // The first in the chosen order goes on the stack first, so it resolves last.
      const chosen = c.triggers.map((i) => s.pendingTriggers[i]!);
      let k = 0;
      s.pendingTriggers = s.pendingTriggers.map((t, i) => (mine.includes(i) ? { ...chosen[k++]!, ordered: true } : t));
      return null;
    }
    case 'triggerTargets': {
      if (c.kind !== 'targets') return wrong(d, c);
      const t = s.pendingTriggers[d.trigger]!;
      const bad = checkTargets(s, t.ability.targets ?? [], c.targets, triggerCtx(t));
      if (bad) return bad;
      stackTrigger(s, d.trigger, c.targets);
      return null;
    }
    case 'may': {
      if (c.kind !== 'yes' && c.kind !== 'no') return wrong(d, c);
      continueResolving(s, c);
      return null;
    }
    case 'payOrElse': {
      if (c.kind !== 'yes' && c.kind !== 'no') return wrong(d, c);
      const payment = costToPay(s, p, parseCost(d.cost), d.waterbend ?? 0);
      if (c.kind === 'yes' && !payment) return 'Not enough mana';
      if (c.kind === 'yes') pay(s, p, payment!.sources);
      continueResolving(s, c);
      return null;
    }
    case 'chooseColor': {
      if (c.kind !== 'color') return wrong(d, c);
      if (!d.options.includes(c.color)) return 'Choose one of the offered colours';
      obj(s, d.object).chosenColor = c.color;
      event(s, `${playerName(s, p)} chooses ${COLOR_WORDS[c.color]} for ${nameOf(s, d.object)}`);
      return null;
    }
    case 'arrange': {
      if (c.kind !== 'arrange') return wrong(d, c);
      const all = [...c.top, ...c.away];
      if (all.length !== d.cards.length || new Set(all).size !== all.length || all.some((id) => !d.cards.includes(id))) return 'Place each looked-at card once';
      continueResolving(s, c);
      return null;
    }
    case 'distribute': {
      if (c.kind !== 'distribute') return wrong(d, c);
      const entries = Object.entries(c.amounts);
      if (entries.some(([id, n]) => !d.options.includes(id) || !Number.isInteger(n) || n < 0)) return 'Give counters only to the creatures offered';
      if (entries.reduce((k, [, n]) => k + n, 0) !== d.total) return `Give out all ${d.total}`;
      continueResolving(s, c);
      return null;
    }
    case 'castFree': {
      if (c.kind === 'no') { s.resolving!.castFreeAnswered = true; continueResolving(s); return null; }
      if (c.kind !== 'cast') return wrong(d, c);
      if (!d.options.includes(c.object)) return 'Choose one of the cards offered';
      // Without paying its mana cost (601.2b, 107.3b: X is 0), and at this moment whatever its type.
      const bad = checkModes(s, c.object, c.modes) ?? checkTargets(s, spellAbility(s, c.object, c.modes).specs, c.targets ?? [], ctxFor(p, c.object));
      if (bad) return bad;
      event(s, `${playerName(s, p)} casts ${nameOf(s, c.object)} without paying its mana cost${describeTargets(s, c.targets)}`);
      const spell = toStack(s, p, c.object);
      if (d.exileAfter) spell.exileFromStack = true;
      spell.targets = c.targets ?? [];
      if (c.modes) spell.modes = c.modes;
      cast(s, p, spell.id);
      s.resolving!.castFreeAnswered = true;
      continueResolving(s);
      return null;
    }
    case 'choose': {
      if (d.max !== undefined) {
        if (c.kind !== 'options') return wrong(d, c);
        const keys = c.indices.map((i) => d.exclusive?.[i]).filter(Boolean);
        if (c.indices.length > d.max || new Set(c.indices).size !== c.indices.length || c.indices.some((i) => !d.options[i])) return `Choose up to ${d.max} different options`;
        if (new Set(keys).size !== keys.length) return 'Those two are one mode: choose one of them';
        continueResolving(s, c);
        return null;
      }
      if (c.kind !== 'option') return wrong(d, c);
      if (!Number.isInteger(c.index) || !d.options[c.index]) return 'Choose one of the options';
      continueResolving(s, c);
      return null;
    }
    case 'pick': {
      if (c.kind !== 'pick') return wrong(d, c);
      const none = d.orNone && c.cards.length === 0;
      if (d.maxPower !== undefined && powerOf(s, c.cards.filter((id) => s.objects[id])) > d.maxPower) return `Total power ${d.maxPower} or less`;
      if (!none && (c.cards.length < d.min || c.cards.length > d.max || new Set(c.cards).size !== c.cards.length || c.cards.some((id) => !d.options.includes(id)))) {
        return `Choose ${d.min === d.max ? d.min : d.min ? `${d.min} to ${d.max}` : `up to ${d.max}`} of the cards offered${d.orNone ? ', or none' : ''}`;
      }
      continueResolving(s, c);
      return null;
    }
  }
}

function checkCards(s: GameState, p: PlayerId, cards: ObjectId[], count: number): string | null {
  if (cards.length !== count) return `Choose exactly ${count} card${count > 1 ? 's' : ''}`;
  if (new Set(cards).size !== cards.length) return 'A card is chosen twice';
  if (cards.some((id) => s.objects[id]?.zone !== zoneOf(p, 'hand'))) return 'Choose cards from your hand';
  return null;
}

/** After a player's mulligans are settled: the other player, or the first turn. */
function nextMulligan(s: GameState, p: PlayerId): void {
  const q = other(p);
  if (!s.players[q].kept) { s.decision = { kind: 'mulligan', player: q }; return; }
  s.turn = 1;
  s.active = s.setup.first;
  enterStep(s, 'untap');
}

function applyPriority(s: GameState, p: PlayerId, c: Choice): string | null {
  switch (c.kind) {
    case 'pass': {
      s.passes++;
      if (s.passes < 2) { s.priority = other(p); return null; }
      s.passes = 0;
      s.priority = null;
      if (s.zones.stack.length) resolveTop(s);
      return null;
    }
    case 'play': {
      const bad = whyNotPlay(s, p, c.object);
      if (bad) return bad;
      event(s, `${playerName(s, p)} plays ${nameOf(s, c.object)}`);
      usedPermission(s, permissionToPlay(s, p, c.object, true));
      const land = putOntoBattlefield(s, c.object, p);
      s.players[p].landsPlayed++;
      // "As it enters, choose a color": asked straight away, before anyone could use it.
      const choose = entersChoosingColor(s, land);
      if (choose) s.decision = { kind: 'chooseColor', player: p, object: land, options: COLORS.filter((x) => x !== choose.except) };
      s.passes = 0;
      return null;
    }
    case 'cast': {
      const specs = s.objects[c.object] ? spellAbility(s, c.object, c.modes).specs : [];
      const x = c.x ?? 0;
      if (!Number.isInteger(x) || x < 0) return 'X must be a whole number';
      const options = spellOf(s, c.object)?.costOptions;
      if (options && c.cost === undefined) return 'Choose how to pay the additional cost';
      const choices = s.objects[c.object] ? costChoices(s, p, castCost(s, c.object, c.cost), c.object) : {};
      const missing = costChoiceMissing(choices, c.sacrificing, c.discarding);
      if (missing) return missing === 'sacrifice' ? 'Choose what to sacrifice' : 'Choose what to discard';
      const bad = whyNotCast(s, p, c.object, c.targets ?? [], c.modes, x, c.cost, c.sacrificing, c.discarding);
      if (bad) return specs.length && !c.targets ? 'Choose targets' : bad;
      // Targets are chosen before costs are paid (601.2c, 601.2h): a sacrifice may take a target.
      event(s, `${playerName(s, p)} casts ${nameOf(s, c.object)}${c.x !== undefined ? ` with X = ${x}` : ''}${describeTargets(s, c.targets)}`);
      if (c.payment) { const why = whyNotPayment(s, p, c.object, c.payment, x, c.cost, c.targets); if (why) return why; }
      const sources = c.payment ?? spellPayment(s, p, c.object, x, c.cost, c.targets)!.sources;
      pay(s, p, sources);
      payCostChoices(s, p, choices, c.sacrificing, c.discarding);
      const permission = permissionToPlay(s, p, c.object, false);
      usedPermission(s, permission);
      const spell = toStack(s, p, c.object);
      if (permission?.exileAfter) spell.exileFromStack = true;
      spell.targets = c.targets ?? [];
      if (c.modes) spell.modes = c.modes;
      if (c.x !== undefined) spell.x = x;
      if (c.cost !== undefined) spell.castWith = c.cost;
      if (choices.sacrifice) spell.sacrificedForCost = c.sacrificing ?? choices.sacrifice.options.slice(0, choices.sacrifice.count);
      const extra = riderCounters(s, sources, spell.id);
      if (Object.keys(extra).length) spell.entersWithCounters = extra;
      s.passes = 0;
      usedFirstReductions(s, p, spell.id);
      cast(s, p, spell.id);
      return null;
    }
    case 'activate': {
      const specs = s.objects[c.object] ? activatedOf(s, c.object)[c.ability]?.targets ?? [] : [];
      const a = s.objects[c.object] ? activatedOf(s, c.object)[c.ability] : undefined;
      const tapping = c.tapping ?? (a && tapCandidates(s, p, a).length === 1 ? tapCandidates(s, p, a) : undefined);
      const bad = whyNotActivate(s, p, c.object, c.ability, c.targets ?? [], tapping, c.sacrificing, c.discarding);
      if (bad) return specs.length && !c.targets ? 'Choose targets' : bad;
      if ((a?.cost.tapAnother || a?.cost.crew !== undefined) && !tapping) return a?.cost.crew !== undefined ? 'Choose creatures to crew it' : 'Choose a creature to tap';
      const missing = a ? costChoiceMissing(costChoices(s, p, a.cost, c.object), c.sacrificing, c.discarding) : null;
      if (missing) return missing === 'sacrifice' ? 'Choose what to sacrifice' : 'Choose what to discard';
      return activate(s, p, c.object, c.ability, c.targets ?? [], tapping ?? [], c.sacrificing, c.discarding);
    }
    default:
      return `Expected an answer to "priority", got "${c.kind}"`;
  }
}

function describeTargets(s: GameState, targets?: Target[][]): string {
  const ts = (targets ?? []).flat();
  if (!ts.length) return '';
  return ` targeting ${ts.map((t) => (t === 'p1' || t === 'p2' ? playerName(s, t) : nameOf(s, t))).join(', ')}`;
}

/** Activates an ability whose legality was checked; refuses (the copy is dropped) if tapping a creature for the cost left too little mana. */
function activate(s: GameState, p: PlayerId, id: ObjectId, index: number, targets: Target[][], tapping: ObjectId[] = [], sacrificing?: ObjectId[], discarding?: ObjectId[]): string | null {
  const { ability: a, grantor } = activatedAbilities(s, id)[index]!;
  const o = obj(s, id);
  const chosen = costChoices(s, p, a.cost, id);
  const sourceName = nameOf(s, id);
  const key = activationKey(s, id, index);
  s.activatedThisTurn[key] = (s.activatedThisTurn[key] ?? 0) + 1;
  if (a.exhaust) s.exhausted[key] = true;
  for (const t of tapping) { tap(s, t); event(s, `${playerName(s, p)} taps ${nameOf(s, t)}`); }
  if (a.cost.mana || a.cost.waterbend) {
    const payment = costToPay(s, p, parseCost(a.cost.mana ?? ''), waterbendOf(a.cost), { source: id, tapsSource: !!a.cost.tap, targets });
    if (!payment) return 'Not enough mana of the right colours';
    pay(s, p, payment.sources);
  }
  if (a.cost.tap) tap(s, id);
  if (a.cost.payLife) s.players[p].life -= a.cost.payLife;
  if (a.cost.removeCounter) {
    const kind = Object.keys(o.counters).sort((x, y) => Number(y === '+1/+1') - Number(x === '+1/+1')).find((k) => o.counters[k]! > 0)!;
    o.counters[kind]!--;
    event(s, `${playerName(s, p)} removes a ${kind} counter from ${sourceName}`);
  }
  payCostChoices(s, p, chosen, sacrificing, discarding);
  if (a.mana) {
    s.resolving = { object: id, effects: a.effects, pc: 0, controller: p, source: id, targets, specs: [], ...(grantor ? { grantor } : {}) };
    runEffects(s);
    s.resolving = null;
    if (a.cost.sacrificeSelf) sacrifice(s, [id], p);
    return null;
  }
  const ab = createObject(s, o.card, p, 'stack');
  const attachedTo = o.attachedTo;
  ab.ability = { source: id, sourceName, kind: 'activated', def: a, ...(attachedTo ? { attachedTo } : {}), ...(grantor ? { grantor } : {}) };
  ab.targets = targets;
  if (a.cost.sacrificeSelf) sacrifice(s, [id], p);
  if (a.cost.discardSelf) discardCard(s, p, id);
  event(s, `${playerName(s, p)} activates ${sourceName}: ${a.text}${describeTargets(s, targets)}`);
  targeted(s, ab.id);
  s.passes = 0;
  return null;
}

// ---------------------------------------------------------------------------------------------
// Triggers onto the stack (603.3b).

const triggerCtx = (t: PendingTrigger): Context => ({ controller: t.controller, source: t.source, ...eventFacts(t) });

/** Puts pending triggers on the stack, active player's first, asking orders and targets where they're real choices. */
function stackTriggers(s: GameState): void {
  while (s.pendingTriggers.length) {
    const p = s.pendingTriggers.some((t) => t.controller === s.active) ? s.active : other(s.active); // APNAP
    const mine = s.pendingTriggers.flatMap((t, i) => (t.controller === p ? [i] : []));
    const ts = mine.map((i) => s.pendingTriggers[i]!);
    const alike = ts.every((t) => t.card === ts[0]!.card && t.key === ts[0]!.key);
    if (mine.length > 1 && !alike && !ts.every((t) => t.ordered)) {
      s.decision = { kind: 'triggerOrder', player: p, triggers: mine };
      return;
    }
    const i = mine[0]!;
    const t = s.pendingTriggers[i]!;
    const specs = t.ability.targets ?? [];
    const ctx = triggerCtx(t);
    if (!specs.length) { stackTrigger(s, i, []); continue; }
    if (!hasTargets(s, specs, ctx)) { s.pendingTriggers.splice(i, 1); continue; } // 603.3d: removed without legal targets
    const only = onlyChoice(s, specs, ctx);
    if (only) { stackTrigger(s, i, only); continue; }
    s.decision = { kind: 'triggerTargets', player: p, trigger: i };
    return;
  }
}

/** Each object a spell or ability on the stack targets becomes its target (ward, "becomes the target"). */
function targeted(s: GameState, id: ObjectId): void {
  const o = obj(s, id);
  for (const t of new Set((o.targets ?? []).flat())) if (s.objects[t]) fire(s, { kind: 'becomesTarget', object: t, by: id, player: o.controller });
}

function stackTrigger(s: GameState, i: number, targets: Target[][]): void {
  const t = s.pendingTriggers.splice(i, 1)[0]!;
  const ab = createObject(s, t.card, t.controller, 'stack');
  ab.ability = { source: t.source, sourceName: t.sourceName, kind: 'triggered', def: t.ability, ...eventFacts(t) };
  ab.targets = targets;
  event(s, `${t.sourceName}'s ability triggers${describeTargets(s, targets)}`);
  targeted(s, ab.id);
}

// ---------------------------------------------------------------------------------------------
// Resolving (608).

function resolveTop(s: GameState): void {
  const id = s.zones.stack[s.zones.stack.length - 1]!;
  const o = obj(s, id);
  const a = o.ability;
  const { effects, specs, ctx, condition } = onStack(s, id);
  const source = ctx.source;
  const label = a ? `${a.sourceName}'s ability` : nameOf(s, id);
  // 603.4: an intervening "if" is checked again on resolution; if false, the ability does nothing.
  if (condition && !holds(s, view(s), condition, ctx)) {
    removeFromStack(s, id);
    s.priority = s.active;
    return;
  }
  // 608.2b: targets are checked again; with every one illegal, the spell or ability does nothing.
  const chosen = o.targets ?? [];
  const legal = chosen.map((ts, i) => ts.filter((t) => isLegalTarget(s, specs[i]!, ctx, t)));
  if (chosen.flat().length && legal.flat().length === 0) {
    event(s, `${label} does nothing: its target${chosen.flat().length > 1 ? 's are' : ' is'} no longer legal`);
    finish(s, id);
    s.priority = s.active;
    return;
  }
  event(s, `${label} resolves`);
  if (!a && PERMANENT_TYPES.some((t) => isType(s, o, t))) {
    const attachTo = spellOf(s, id)?.enchant ? legal[0]?.[0] : undefined;
    putOntoBattlefield(s, id, o.controller, { ...(attachTo ? { attachTo } : {}), ...(o.entersWithCounters ? { counters: o.entersWithCounters } : {}), ...(o.castWith !== undefined ? { castWith: o.castWith } : {}), cast: true });
    s.priority = s.active;
    return;
  }
  s.resolving = { object: id, effects: [...effects], pc: 0, controller: o.controller, source, targets: legal, specs, ...eventFacts(ctx), ...(o.x !== undefined ? { x: o.x } : {}), ...(a?.attachedTo ? { attachedTo: a.attachedTo } : {}) };
  continueResolving(s);
}

/** Runs the resolving spell or ability on; when it finishes it leaves the stack, and the active player gets priority (117.3b). */
function continueResolving(s: GameState, c?: Choice): void {
  if (runEffects(s, c) === 'wait') return;
  const id = s.resolving!.object;
  s.resolving = null;
  finish(s, id);
  s.priority = s.active;
}

/** A resolved spell goes to its owner's graveyard (608.2n); an ability simply ceases to exist. */
function finish(s: GameState, id: ObjectId): void {
  const o = s.objects[id];
  if (!o || o.zone !== 'stack') return;
  if (o.ability || o.spellCopy) removeFromStack(s, id); else move(s, id, zoneOf(o.owner, 'graveyard'));
}

function removeFromStack(s: GameState, id: ObjectId): void {
  s.zones.stack.splice(s.zones.stack.indexOf(id), 1);
  delete s.objects[id];
}

// ---------------------------------------------------------------------------------------------
// Running forward: steps, turn-based actions, triggers and priority.

function run(s: GameState): void {
  for (let guard = 0; guard < 10_000; guard++) {
    if (s.result) { s.decision = null; s.priority = null; return; }
    if (s.decision) return;
    if (s.turn === 0) return; // mulligans; their decisions drive the start
    if (s.resolving) return;  // a resolution is waiting on a choice, and its decision is set
    if (s.pendingTurnBased) { turnBased(s); continue; }
    if (s.priority) {
      // 117.5: whenever a player would receive priority, state-based actions repeat until none
      // apply, then triggers go on the stack; then check again.
      if (stateBasedActions(s)) continue;
      if (s.pendingTriggers.length) { stackTriggers(s); continue; }
      s.decision = { kind: 'priority', player: s.priority };
      return;
    }
    // Nobody has priority: a step without it, or both passed with an empty stack.
    advance(s);
  }
  throw new Error('the engine ran 10,000 steps without needing a decision');
}

function advance(s: GameState): void {
  const i = STEPS.indexOf(s.step);
  if (s.step === 'endCombat') {
    endCombat(s);
    s.effects = s.effects.filter((e) => e.duration !== 'endOfCombat');
    for (const q of PLAYERS) for (const c of [...COLORS, 'C'] as const) s.players[q].combatPool[c] = 0;
  }
  if (i === STEPS.length - 1) {
    s.turn++;
    s.active = other(s.active);
    s.players[s.active].landsPlayed = 0;
    for (const q of PLAYERS) s.players[q].extraLands = 0;
    s.activatedThisTurn = {};
    s.thisTurn = [];
    s.lastKnown = {}; // every leave trigger has resolved: the stack was empty to end the turn
    enterStep(s, 'untap');
    return;
  }
  enterStep(s, STEPS[i + 1]!);
}

function enterStep(s: GameState, step: Step): void {
  s.step = step;
  s.passes = 0;
  s.priority = null;
  for (const p of PLAYERS) for (const c of [...COLORS, 'C'] as const) s.players[p].pool[c] = 0; // 500.4
  s.pendingTurnBased = true;
}

const STEP_TRIGGERS: Step[] = ['upkeep', 'draw', 'main1', 'beginCombat', 'main2', 'end'];

/** Ends the current step's turn-based action and gives priority where the step has it. */
function finishTurnBased(s: GameState): void {
  s.pendingTurnBased = false;
  s.priority = s.step === 'untap' || s.step === 'cleanup' ? null : s.active;
  if (STEP_TRIGGERS.includes(s.step)) fire(s, { kind: 'step', step: s.step }); // "at the beginning of"
}

/** The current step's turn-based action. It may stop on a decision; the answer finishes it, or it runs again. */
function turnBased(s: GameState): void {
  const a = s.active;
  switch (s.step) {
    case 'untap':
      for (const o of battlefield(s)) {
        const always = untapsEveryUntapStep(s, o);
        if (o.controller !== a && !always) continue;
        if (characteristics(s, o).restrictions.some((r) => 'doesntUntap' in r) && o.controller === a) continue; // 502.3
        if (!o.tapped) continue;
        // 122.1d: a stunned permanent stays tapped, losing a stun counter instead of untapping.
        if ((o.counters.stun ?? 0) > 0) { o.counters.stun!--; continue; }
        untap(s, o.id);
      }
      break;
    case 'draw':
      if (!(s.turn === 1 && a === s.setup.first)) { draw(s, a); event(s, `${playerName(s, a)} draws a card`); }
      break;
    case 'main1':
      // 714.3b: as the precombat main phase begins, each Saga its controller controls gets a lore counter.
      for (const o of battlefield(s)) if (o.controller === a && characteristics(s, o).subtypes.includes('Saga')) addCounters(s, o.id, 'lore', 1, a);
      break;
    case 'attackers':
      // Principle 5: with nothing able to attack, the empty declaration is made for them, and logged;
      // the main phase's Pass said so before ("skip combat, nothing can attack").
      if (attackCandidates(s).length) { s.decision = { kind: 'attackers', player: a }; return; }
      event(s, `${playerName(s, a)} has no creature that can attack`);
      break;
    case 'blockers':
      if (attackers(s).length === 0) { skip(s); return; } // 508.8
      // Principle 5: likewise for blocks; the defender's Pass said "nothing can block".
      if (blockCandidates(s).length) { s.decision = { kind: 'blockers', player: other(a) }; return; }
      event(s, `${playerName(s, other(a))} has no creature that can block`);
      break;
    case 'firstStrikeDamage':
    case 'damage': {
      if (attackers(s).length === 0 || (s.step === 'firstStrikeDamage' && !hasFirstStrikeStep(s))) { skip(s); return; }
      const ask = splitsToAsk(s)[0];
      if (ask) {
        const c = characteristics(s, ask);
        s.decision = { kind: 'damage', player: ask.controller, attacker: ask.id, blockers: blockersOf(s, ask).map((b) => b.id), power: c.power, trample: c.keywords.includes('trample') };
        return; // the UI pre-fills combat.proposedSplit
      }
      dealCombatDamage(s);
      break;
    }
    case 'cleanup': {
      const extra = hand(s, a).length - HAND_SIZE;
      if (extra > 0) { s.decision = { kind: 'discard', player: a, count: extra }; return; }
      // 514.2: damage wears off and "until end of turn" effects end, at the same time.
      for (const o of battlefield(s)) { o.damage = 0; o.deathtouchedBy = null; }
      s.effects = s.effects.filter((e) => e.duration !== 'endOfTurn' && e.duration !== 'endOfCombat');
      break;
    }
    default:
      break;
  }
  finishTurnBased(s);
}

/** Skips a step that doesn't happen (508.8, 510.4): no turn-based action and no priority. */
function skip(s: GameState): void {
  s.pendingTurnBased = false;
  s.priority = null;
}

export { castCost, costChoices, libraryTopSeen } from './costs';
export { manaSources, paymentPreview, spellCost, spellPayment, tapForMana, whyNotPayment } from './payment';
export { insteadCost, usableFromExile } from './permissions';
export { cardLinks, type CardLink } from './links';
export { activatedOf, spellOf } from './state';
export { knownBottom, knownTop } from './known';
export { lethal, proposedSplit, whyCantAttack, whyCantBlock } from './combat';
export { abilityTexts, characteristics, gainedAbilities, summoningSick } from './characteristics';
export { nextInt, seedRng } from './rng';
export type { Restriction, TargetSpec } from './abilities';
export { coverage, paysExactly, type ManaSource } from './mana';
