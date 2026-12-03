/**
 * The game controller (technical design, "Stops are not rules" and "Undo, randomness, persistence
 * and replay"). The engine gives priority exactly as the rules say; the controller answers "pass"
 * for a player wherever the fixed response windows don't stop, logs those passes as automatic, and
 * keeps the decision log that undo, redo and replay work from.
 */
import { answer, legalActions, start } from '../engine/engine';
import type { Choice, GameSetup, GameState, ObjectId, PlayerId, Refusal } from '../engine/types';
import { other } from '../engine/types';

/** `at`: when it was made (ms since 1970), kept through replays; games saved before timestamps have none. */
export interface LoggedChoice { choice: Choice; player: PlayerId; auto: boolean; at?: number }

/** Everything needed to rebuild a game exactly. */
export interface GameRecord { setup: GameSetup; seed: number; choices: LoggedChoice[] }

/**
 * "Pass this combat" or "Pass until end of turn" (PRD, "Passing ahead, out loud"): public, announced
 * on the board. It ends early when the other player puts something on the stack: `stack` is what
 * was there when it was announced.
 */
export interface PassAhead { until: 'combat' | 'turn'; turn: number; stack: ObjectId[] }

export interface Game {
  record: GameRecord;
  /** Players passing ahead: their priority is passed for them until the announcement runs out. */
  ahead?: Partial<Record<PlayerId, PassAhead>>;
  /** states[i] is the state after the first i choices; the last one is the current state. */
  states: GameState[];
  /** Choices taken back by undo, newest last, for redo. */
  redo: LoggedChoice[];
}

export const current = (g: Game): GameState => g.states[g.states.length - 1]!;

/**
 * The response windows (PRD, "Players and the shared device"): fixed, public and the same for
 * both players. Whether a player stops depends only on public facts (the step, the stack, whose
 * turn it is), never on what they hold.
 */
export function stopsHere(s: GameState, p: PlayerId): boolean {
  const stack = s.zones.stack;
  if (stack.length) return s.objects[stack[stack.length - 1]!]!.controller !== p;
  const attacking = s.zones.battlefield.some((id) => s.objects[id]!.attacking !== undefined);
  switch (s.step) {
    case 'main1': case 'main2': return p === s.active;
    case 'attackers': return attacking && p === other(s.active);
    case 'blockers': return attacking;
    case 'end': return p === other(s.active);
    default: return false;
  }
}

export function newGame(setup: GameSetup, seed: number): Game {
  const g: Game = { record: { setup, seed, choices: [] }, states: [start(setup, seed)], redo: [] };
  return autoPass(g);
}

function push(g: Game, c: LoggedChoice): Game | Refusal {
  const next = answer(current(g), c.choice);
  if ('refused' in next) return next;
  return { ...g, record: { ...g.record, choices: [...g.record.choices, c] }, states: [...g.states, next] };
}

const COMBAT_STEPS = ['beginCombat', 'attackers', 'blockers', 'firstStrikeDamage', 'damage', 'endCombat'];

/** Whether this turn's combat is still to come or under way: up to and including the end of combat step. */
export const combatAhead = (s: GameState): boolean => ['untap', 'upkeep', 'draw', 'main1', ...COMBAT_STEPS].includes(s.step);

/** Whether an announcement still holds: until the turn ends, or until combat this turn is over. */
export function stillPassing(s: GameState, a: PassAhead | undefined): boolean {
  if (!a || s.turn !== a.turn) return false;
  return a.until === 'turn' || combatAhead(s);
}

/**
 * A player passing ahead gets their window again once the other player puts a spell, an ability
 * or a trigger on the stack: what they said before it doesn't cover it. Their own items don't count.
 */
function endIfAnswered(g: Game, p: PlayerId): Game {
  const a = g.ahead?.[p];
  if (!a) return g;
  const s = current(g);
  if (!s.zones.stack.some((id) => !a.stack.includes(id) && s.objects[id]!.controller !== p)) return g;
  const { [p]: _ended, ...rest } = g.ahead!;
  return { ...g, ahead: rest };
}

/** Passes for players wherever they have no stop or are passing ahead. */
function autoPass(g: Game): Game {
  for (;;) {
    const s = current(g);
    const d = s.decision;
    if (!d || d.kind !== 'priority') return g;
    g = endIfAnswered(g, d.player);
    if (stopsHere(s, d.player) && !stillPassing(s, g.ahead?.[d.player])) return g;
    const next = push(g, { choice: { kind: 'pass' }, player: d.player, auto: true, at: Date.now() });
    if ('refused' in next) throw new Error(`the engine refused an automatic pass: ${next.refused}`);
    g = next;
  }
}

/**
 * Principle 4 (PRD, "Players and the shared device"): a window with nothing to do, for a player who
 * has looked, passes when it leads straight to that player's own next question, such as a defender
 * with no instant going on to their blocks. It never passes toward the other player. Called only by
 * the session, for a player who has looked. Returns the game unchanged when that doesn't apply.
 */
export function passEmptyWindow(g: Game): Game {
  const d = current(g).decision;
  if (d?.kind !== 'priority' || !legalActions(current(g)).every((c) => c.kind === 'pass')) return g;
  const next = push(g, { choice: { kind: 'pass' }, player: d.player, auto: true, at: Date.now() });
  if ('refused' in next) return g;
  const after = autoPass(next);
  return current(after).decision?.player === d.player ? after : g;
}

/** Answers the current decision for whoever it waits on, then passes automatically where nobody stops. */
export function submit(g: Game, choice: Choice): Game | Refusal {
  const d = current(g).decision;
  if (!d) return { refused: 'Nothing to decide' };
  const next = push({ ...g, redo: [] }, { choice, player: d.player, auto: false, at: Date.now() });
  return 'refused' in next ? next : autoPass(next);
}

/** A player resigns (104.3a), whether or not the game is waiting for them. */
export function resign(g: Game, p: PlayerId): Game | Refusal {
  if (!current(g).decision) return { refused: 'The game is over' };
  return push({ ...g, redo: [] }, { choice: { kind: 'concede', player: p }, player: p, auto: false, at: Date.now() });
}

/** The player with priority passes, and announces passing ahead until end of combat or of the turn. */
export function passAhead(g: Game, until: PassAhead['until']): Game | Refusal {
  const s = current(g);
  const d = s.decision;
  if (d?.kind !== 'priority') return { refused: 'Only with priority' };
  // Once combat is over, "this combat" would cover nothing beyond this pass.
  if (until === 'combat' && !combatAhead(s)) return { refused: 'Combat is over this turn' };
  return submit({ ...g, ahead: { ...g.ahead, [d.player]: { until, turn: s.turn, stack: [...s.zones.stack] } } }, { kind: 'pass' });
}

/**
 * What a player answers: a choice, or a pass announcing passing ahead. The person's screens and
 * Claude's seat both answer through `play`, so an announcement follows the same rule for either.
 */
export type Move = Choice | { kind: 'passAhead'; until: PassAhead['until'] };

/** Answers with a move: `submit` for a choice, `passAhead` for an announcement. */
export const play = (g: Game, m: Move): Game | Refusal => (m.kind === 'passAhead' ? passAhead(g, m.until) : submit(g, m));

/** Index of the last choice a player made (not an automatic pass), or -1. */
function lastManual(g: Game): number {
  const cs = g.record.choices;
  for (let i = cs.length - 1; i >= 0; i--) if (!cs[i]!.auto) return i;
  return -1;
}

export const canUndo = (g: Game) => lastManual(g) >= 0;
export const canRedo = (g: Game) => g.redo.length > 0;

/** Takes back the last decision a player made, with the automatic passes after it. */
export function undo(g: Game): Game {
  const i = lastManual(g);
  if (i < 0) return g;
  return {
    record: { ...g.record, choices: g.record.choices.slice(0, i) },
    states: g.states.slice(0, i + 1),
    redo: [...g.redo, g.record.choices[i]!],
    ahead: {}, // an undo takes back announcements too
  };
}

/** Makes the last undone decision again. Randomness is in the state, so it plays out the same. */
export function redo(g: Game): Game {
  const c = g.redo[g.redo.length - 1];
  if (!c) return g;
  const next = push({ ...g, redo: g.redo.slice(0, -1) }, { ...c, at: Date.now() }); // made again, now
  if ('refused' in next) throw new Error(`redo was refused: ${next.refused}`);
  return autoPass(next);
}

/** Rebuilds a game's final state from its record. */
export function replay(r: GameRecord): GameState {
  let s = start(r.setup, r.seed);
  for (const [i, c] of r.choices.entries()) {
    const next = answer(s, c.choice);
    if ('refused' in next) throw new Error(`replay: choice ${i} was refused: ${next.refused}`);
    s = next;
  }
  return s;
}

/** Rebuilds a game, every state included, from its record (to resume after a reload). */
export function restore(r: GameRecord): Game {
  let g: Game = { record: { ...r, choices: [] }, states: [start(r.setup, r.seed)], redo: [] };
  for (const [i, c] of r.choices.entries()) {
    const next = push(g, c);
    if ('refused' in next) throw new Error(`restore: choice ${i} was refused: ${next.refused}`);
    g = next;
  }
  return g;
}
