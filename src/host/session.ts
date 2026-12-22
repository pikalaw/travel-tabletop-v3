/**
 * Who holds the device (technical design, "Hidden information and hand-offs"). The engine knows
 * who is asked; the session knows who holds the device (`holder`): one player, or both when it is
 * blinded and only public information shows. Everything that shows follows from the two: the
 * question only when the holder is asked (`askedHere`), a hand only its holder's (`visibleHand`),
 * the Look bar when a person is asked who doesn't hold it (`handOffTo`), and the way the board
 * faces (`facing`).
 *
 * A player who taps Look holds the device for as long as they alone are asked (PRD, principle 2):
 * anything both players watch blinds it again: a hand-off, a pass from the hand-off bar, a playback
 * of what just happened (host/moments.ts), a new turn.
 *
 * With one person at the device (a game against Claude, v3.5), nobody else may be watching, so
 * nothing blinds (principle 2): the person holds the device all game, and a question for Claude's
 * seat isn't theirs, so it doesn't show; Claude answers it (`chooseFor`), never a hand-off (principle 1).
 */
import type { Choice, GameState, ObjectId, PlayerId, Refusal } from '../engine/types';
import { current, passAhead, passEmptyWindow, play, redo, resign, submit, undo, type Game, type Move, type PassAhead } from './controller';
import { isBot, people, seatsOf, type SavedSeat } from './seats';
import { sharedMoment } from './moments';

export interface Session {
  game: Game;
  /**
   * Who holds the device: the player who tapped Look and is still asked, or `both` when it is
   * blinded and only public information shows (after a hand-off, a new turn, a playback). With one
   * person at the device, always that person.
   */
  holder: Holder;
  /** Each player's hand as it was when the device last left them: cards not in it are new to them. */
  seen?: Partial<Record<PlayerId, ObjectId[]>>;
  /** Who sits where; missing, as in v3, means two people. */
  seats?: Partial<Record<PlayerId, SavedSeat>>;
}

export type Holder = PlayerId | 'both';

/** The one person at the device when the other seat is Claude's, or null when two people share it. */
export function alone(x: Session): PlayerId | null {
  const seats = seatsOf(x.seats);
  if (people(seats) !== 1) return null;
  return isBot(seats, 'p1') ? 'p2' : 'p1';
}

/**
 * Cards new in a player's hand: arrived since the device last left them (a draw, a bounce, a
 * search). The mark lasts while they hold the device unblinded, and clears once they have been
 * blinded and looked again. None during mulligans. Against Claude, since their last turn ended
 * (`handSeen`).
 */
export function newInHand(x: Session, p: PlayerId): Set<ObjectId> {
  const s = current(x.game);
  const seen = x.seen?.[p];
  if (s.turn === 0 || !seen) return new Set();
  return new Set(s.zones[`${p}.hand`].filter((id) => !seen.includes(id)));
}

/** When the device leaves a player who held it (they hand it over, or it blinds), what they had seen is remembered. */
function remember(before: Session, after: Session): Session {
  const p = before.holder;
  if (p === 'both' || after.holder === p) return after;
  return { ...after, seen: { ...after.seen, [p]: [...current(before.game).zones[`${p}.hand`]] } };
}

/** Who is asked: the engine's decision. */
export const acting = (x: Session): PlayerId | null => current(x.game).decision?.player ?? null;

/** Whether the question may show: the player asked holds the device (technical design, "Hidden information and hand-offs"). */
export const askedHere = (x: Session): boolean => acting(x) !== null && x.holder === acting(x);

/** The person the device goes to, who must tap Look: asked, not holding it, and not Claude (whose questions go to Claude). */
export const handOffTo = (x: Session): PlayerId | null => {
  const p = acting(x);
  return p !== null && x.holder !== p && !isBot(seatsOf(x.seats), p) ? p : null;
};

/** True while the device waits for the person asked to take it and tap Look. */
export const handingOff = (x: Session): boolean => handOffTo(x) !== null;

/**
 * Which way the board faces: toward the holder; while a step plays back (`shown`), toward the
 * player whose turn it is, so every effect of a turn is seen the same way up; otherwise toward
 * the player asked, so they can Look; with nobody asked, toward the active player.
 */
export function facing(x: Session, shown?: GameState): PlayerId {
  if (x.holder !== 'both') return x.holder;
  if (shown) return shown.active;
  return acting(x) ?? current(x.game).active;
}

/**
 * Whether Undo would cross a hand-off (PRD, "Who may undo"): the holder taking back the other
 * player's move. While blinded nobody has looked since the last move, so none is crossed yet.
 */
export function undoCrosses(x: Session): boolean {
  const last = [...x.game.record.choices].reverse().find((c) => !c.auto);
  return !!last && x.holder !== 'both' && last.player !== x.holder;
}

/** Whose hand may be drawn face up: only the holder's. */
export const visibleHand = (x: Session): PlayerId | null => (x.holder === 'both' ? null : x.holder);

/** The hands a replay of the game draws face up (principle 2): both, once the game has ended; none before. */
export const replayHands = (x: Session): PlayerId[] => (current(x.game).result ? ['p1', 'p2'] : []);

/** A line of the log as shown: `i` is its event's place in the log, `own` marks a private line shown to its owner. */
export interface LogLine { i: number; turn: number; text: string; own?: PlayerId }

/**
 * The log as the device may show it (principle 2): a line one player alone saw shows its private
 * words to that player while they hold the device, as their hand does, and to both once the game
 * has ended; otherwise its public words, or nothing when it has none.
 */
export function visibleLog(x: Session, s: GameState = current(x.game)): LogLine[] {
  return s.events.flatMap((e, i) => {
    if (e.seen && showsPrivate(x, s, e.seen.by)) return [{ i, turn: e.turn, text: e.seen.text, own: e.seen.by }];
    return e.text ? [{ i, turn: e.turn, text: e.text }] : [];
  });
}

/**
 * Who may ask the advisor now (PRD, "The advisor"): in a game against Claude, the person, while the
 * decision in front of the device is theirs and they hold it (their hand shows); in a game between
 * two people, or once the game has ended, no one. Its answers are the person's private lines.
 */
export function advisorFor(x: Session, s: GameState = current(x.game)): PlayerId | null {
  const p = alone(x);
  return p && !s.result && s.decision?.player === p && x.holder === p ? p : null;
}

/** Whether what `by` alone saw may show (principle 2): to them while they hold the device, to both once the game has ended. Claude's reminders follow it too. */
export const showsPrivate = (x: Session, s: GameState, by: PlayerId): boolean => !!s.result || x.holder === by;

export function startSession(game: Game, seats?: Partial<Record<PlayerId, SavedSeat>>): Session {
  const x: Session = { game, holder: 'both', ...(seats ? { seats } : {}) };
  return { ...x, holder: alone(x) ?? 'both' };
}

/** The acting player takes the device and unblinds. */
export function look(x: Session): Session {
  const p = acting(x);
  if (!p) return x;
  const shown = remember(x, { ...x, holder: p });
  return remember(shown, shorten(shown, p));
}

/** Principle 4: for a player who has looked, a window with nothing to do before their own next question passes (controller.ts). */
function shorten(x: Session, p: PlayerId): Session {
  if (x.holder !== p || acting(x) !== p) return x;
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
  if (isBot(seatsOf(x.seats), p)) return { refused: 'The bot is deciding' };
  const g = opts.ahead && choice.kind === 'pass' ? passAhead(x.game, opts.ahead) : submit(x.game, choice);
  if ('refused' in g) return g;
  const after = settle({ ...x, game: g }, x.game, fromBar ? null : p);
  return remember(x, fromBar ? after : shorten(after, p));
}

/** Claude's seat answers its own decision (principle 1): a choice, or a pass announcing passing ahead. */
export function chooseFor(x: Session, p: PlayerId, m: Move): Session | Refusal {
  if (!isBot(seatsOf(x.seats), p)) return { refused: 'Only for a bot seat' };
  if (acting(x) !== p) return { refused: "It isn't the bot's decision" };
  const g = play(x.game, m);
  if ('refused' in g) return g;
  return settle({ ...x, game: g }, x.game, null);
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
  const person = alone(x);
  if (person) return handSeen(x, before, person); // nobody else watches: nothing blinds, and the board stays the person's
  const s = current(x.game);
  const newTurn = s.turn > 0 && s.turn !== current(before).turn;
  const shared = newTurn || sharedMoment(x.game.states, before.states.length - 1, x.game.states.length - 1);
  if (by && x.holder === by && acting(x) === by && !shared) return x;
  return { ...x, holder: 'both' };
}

/**
 * One person against Claude: the device never leaves them, so their hand is remembered when their
 * turn ends (or the mulligans do) instead, and what arrives after that (the next draw, a card put
 * back in their hand) is marked new for the whole of their next turn.
 */
function handSeen(x: Session, before: Game, person: PlayerId): Session {
  const s = current(x.game), was = current(before);
  if (s.turn === was.turn || (s.active === person && was.turn > 0)) return x;
  return { ...x, seen: { ...x.seen, [person]: [...s.zones[`${person}.hand`]] } };
}

/** Undo and redo keep the hand shown only for the player who looked and is asked again (no new step plays back on undo). */
const asker = (x: Session): PlayerId | null => (askedHere(x) ? acting(x) : null);

export function undoLast(x: Session): Session {
  return remember(x, settle({ ...x, game: undo(x.game) }, x.game, asker(x)));
}

export function redoLast(x: Session): Session {
  return remember(x, settle({ ...x, game: redo(x.game) }, x.game, asker(x)));
}
