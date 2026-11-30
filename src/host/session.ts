/**
 * Who holds the device (technical design, "Hidden information and hand-offs"). The engine knows
 * who must act; the session knows who the board faces and whether their hand may show. When the
 * two differ, the UI shows the public view and the hand-off bar, and nothing hidden renders until
 * the right player taps Look.
 *
 * The board faces the player whose turn it is and flips at each turn change, blinded. A player who
 * taps Look gets the board for as long as they alone are asked (PRD, principle 2): anything both
 * players watch blinds it again: a hand-off, a pass from the hand-off bar, a playback of what just
 * happened (host/moments.ts), a new turn. Visiting players hand back to the active player's side.
 * A playback faces the player whose turn it is (`playbackFacing`).
 */
import type { Choice, GameState, ObjectId, PlayerId, Refusal } from '../engine/types';
import { current, passAhead, passEmptyWindow, redo, resign, submit, undo, type Game, type PassAhead } from './controller';
import { sharedMoment } from './moments';

export interface Session {
  game: Game;
  /** The player the board faces: the bottom half is theirs. */
  facing: PlayerId;
  /** Whether the facing player has unblinded (tapped Look) since the device last changed hands. */
  revealed: boolean;
  /** Each player's hand as it was when the device last left them: cards not in it are new to them. */
  seen?: Partial<Record<PlayerId, ObjectId[]>>;
}

/**
 * Cards new in a player's hand: arrived since the device last left them (a draw, a bounce, a
 * search). The mark lasts while they hold the device unblinded, and clears once they have been
 * blinded and looked again. None during mulligans.
 */
export function newInHand(x: Session, p: PlayerId): Set<ObjectId> {
  const s = current(x.game);
  const seen = x.seen?.[p];
  if (s.turn === 0 || !seen) return new Set();
  return new Set(s.zones[`${p}.hand`].filter((id) => !seen.includes(id)));
}

/** When the device leaves an unblinded player (they hand it over, or it flips blinded), what they had seen is remembered. */
function remember(before: Session, after: Session): Session {
  const p = before.facing;
  if (!before.revealed || (after.facing === p && after.revealed)) return after;
  return { ...after, seen: { ...after.seen, [p]: [...current(before.game).zones[`${p}.hand`]] } };
}

export const acting = (x: Session): PlayerId | null => current(x.game).decision?.player ?? null;

/** True when the player who must act isn't the one holding an unblinded device. */
export const handingOff = (x: Session): boolean => {
  const p = acting(x);
  return p !== null && (p !== x.facing || !x.revealed);
};

/**
 * Which way the board faces while a step plays back (PRD, "Which way the board faces"): toward the
 * player whose turn it is, so every effect of a turn is seen the same way up, whoever passed. Both
 * hands are blinded then, and the turn is public. When the playback ends the board faces whoever
 * acts next, as at any other time.
 */
export const playbackFacing = (shown: GameState): PlayerId => shown.active;

/** Whose hand may be drawn face up right now: only the facing player's, and only when they act or nobody does. */
export const visibleHand = (x: Session): PlayerId | null => (x.revealed && !handingOff(x) ? x.facing : null);

export function startSession(game: Game): Session {
  return { game, facing: current(game).active, revealed: false };
}

/** The acting player takes the device and unblinds. */
export function look(x: Session): Session {
  const p = acting(x);
  if (!p) return x;
  const shown = remember(x, { ...x, facing: p, revealed: true });
  return remember(shown, shorten(shown, p));
}

/** Principle 4: for a player who has looked, a window with nothing to do before their own next question passes (controller.ts). */
function shorten(x: Session, p: PlayerId): Session {
  if (!x.revealed || x.facing !== p || acting(x) !== p) return x;
  const g = passEmptyWindow(x.game);
  return g === x.game ? x : settle({ ...x, game: g }, x.game, p);
}

/**
 * Answers the decision. From the hand-off bar (`fromBar`), only a pass, and the board stays blinded;
 * else the facing player answers their own decision.
 */
export function choose(x: Session, choice: Choice, opts: { fromBar?: boolean; ahead?: PassAhead['until'] } = {}): Session | Refusal {
  const p = acting(x);
  const fromBar = !!opts.fromBar;
  if (!p) return { refused: 'Nothing to decide' };
  if (fromBar && choice.kind !== 'pass') return { refused: 'Only a pass can be made without looking' };
  if (!fromBar && handingOff(x)) return { refused: 'Tap Look first' };
  const g = opts.ahead && choice.kind === 'pass' ? passAhead(x.game, opts.ahead) : submit(x.game, choice);
  if ('refused' in g) return g;
  const after = settle({ ...x, game: g }, x.game, fromBar ? null : p);
  return remember(x, fromBar ? after : shorten(after, p));
}

/** The player holding the device resigns. */
export function resignGame(x: Session, p: PlayerId): Session | Refusal {
  const g = resign(x.game, p);
  return 'refused' in g ? g : remember(x, settle({ ...x, game: g }, x.game, null)); // the game's end is shared: both hands blinded
}

/**
 * After a change (principle 2): the hand stays shown only for `by`, a player who looked and acted,
 * when they alone are asked next and nothing happened that both players watch. Otherwise the board
 * blinds; at a new turn, or when a visiting player is done, it turns to the active player's side.
 */
function settle(x: Session, before: Game, by: PlayerId | null): Session {
  const s = current(x.game);
  const newTurn = s.turn > 0 && s.turn !== current(before).turn;
  const shared = newTurn || sharedMoment(x.game.states, before.states.length - 1, x.game.states.length - 1);
  if (by && x.revealed && x.facing === by && acting(x) === by && !shared) return x;
  const handBack = newTurn || (by !== null && by !== s.active && acting(x) !== by && s.turn > 0);
  return { ...x, facing: handBack ? s.active : x.facing, revealed: false };
}

/** Undo and redo keep the hand shown only for the player who looked and is asked again (no new step plays back on undo). */
const holder = (x: Session): PlayerId | null => (handingOff(x) ? null : x.facing);

export function undoLast(x: Session): Session {
  return remember(x, settle({ ...x, game: undo(x.game) }, x.game, holder(x)));
}

export function redoLast(x: Session): Session {
  return remember(x, settle({ ...x, game: redo(x.game) }, x.game, holder(x)));
}
