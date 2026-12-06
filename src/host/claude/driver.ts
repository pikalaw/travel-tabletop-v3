/**
 * Claude's seat in the app (v3.5 M4 task 3): the session hands a decision that belongs to Claude to
 * the driver, which asks Claude's seat and answers. One call at a time (D20): a second question
 * waits for the first. Every Claude window takes at least a random time drawn from real call
 * durations, the timing mask (D5, principle 3), so how fast Claude answers says nothing about its
 * hand: a question with an obvious answer looks like any other.
 */
import type { GameState, PlayerId } from '../../engine/types';
import { current, type Move } from '../controller';
import type { Session } from '../session';
import { packetName, type PickNote } from './packets';
import type { DeckNames } from './prompt';
import { persona as personaById } from './personas';
import { decide, hear, markBefore, newSeat, note, reply, review, type Brain, type Seat } from './seat';

/** Seconds per call that Sonnet 5.5 took in M2's games, as milliseconds: the mask draws from these. */
export const MASK_MS = [1300, 1500, 1700, 1900, 2000, 2200, 2400, 2700, 3000, 3500];

export interface Driver {
  /** Claude's move for its seat's current decision. */
  answer(x: Session, p: PlayerId): Promise<Move>;
  /**
   * Claude's last answer for this seat was never played: the person took back a move while Claude
   * decided (D18). Its tool calls get that as their result, and the next "since your last decision"
   * starts from `s`, the position after the undo.
   */
  discard(p: PlayerId, s: GameState, by: string): void;
  /**
   * The person writes to Claude (M6): the line goes into the chat at once, and Claude replies right
   * away in a call of its own, after any decision in progress (one call at a time, D20); a decision
   * asked before that call runs takes the line instead. Resolves with what Claude said, or null.
   */
  chat(p: PlayerId, from: PlayerId, text: string, now: () => GameState): Promise<string | null>;
  /** Claude's review of the finished game (prompt v12), reading the hands in `open`; once per game. */
  review(p: PlayerId, states: readonly GameState[], open: readonly PlayerId[]): Promise<string | null>;
  /** Claude's seats, with their conversations and decision records: saved with the game (D19). */
  seats: Partial<Record<PlayerId, Seat>>;
}

/** What Claude has cost in this game so far, in dollars (D25). */
export const spent = (seats: Driver['seats']): number => Object.values(seats).reduce((n, seat) => n + (seat.chatCost ?? 0) + seat.records.reduce((m, r) => m + r.cost, 0), 0);

export function driver(o: {
  brain: Brain;
  /** The persona of each Claude seat: its id, resolved with `storage` when given (the person's own personas). */
  personaOf: (p: PlayerId) => string;
  storage?: Pick<Storage, 'getItem'>;
  /** Seats saved with the game, to go on with (D19). */
  seats?: Driver['seats'];
  /** Each player's packets, and who picked Claude's: named in the system text (prompt v11). */
  decks?: { packets: Record<PlayerId, string[]>; pick?: PickNote | undefined };
  sleep?: (ms: number) => Promise<void>; now?: () => number; random?: () => number;
}): Driver {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = o.now ?? (() => performance.now());
  const random = o.random ?? Math.random;
  const seats: Driver['seats'] = o.seats ?? {};
  let queue: Promise<unknown> = Promise.resolve();
  const namesOf = (p: PlayerId): DeckNames | undefined => (o.decks
    ? { mine: o.decks.packets[p].map(packetName), theirs: o.decks.packets[p === 'p1' ? 'p2' : 'p1'].map(packetName), pick: o.decks.pick }
    : undefined);
  const seatFor = (s: GameState, p: PlayerId) => (seats[p] ??= newSeat(s, p, personaById(o.personaOf(p), o.storage), undefined, namesOf(p)));
  const enqueue = <T,>(run: () => Promise<T>): Promise<T> => {
    const next = queue.then(run, run);
    queue = next.catch(() => undefined);
    return next;
  };
  return {
    seats,
    chat(p, from, text, now) {
      hear(seatFor(now(), p), now(), from, text);
      return enqueue(() => reply(seats[p]!, now(), o.brain).catch((e: unknown) => { note(seats[p]!, now(), `Chat reply failed: ${e instanceof Error ? e.message : String(e)}`); throw e; }));
    },
    review(p, states, open) {
      const seat = seatFor(states[states.length - 1]!, p);
      return enqueue(() => review(seat, states, open, o.brain));
    },
    discard(p, s, by) {
      const seat = seats[p];
      if (!seat) return;
      const last = seat.records.at(-1);
      // Claude keeps no conversation: the log at its next call shows the position as it now stands.
      if (last) last.undone = true;
      note(seat, s, `Claude's answer discarded: ${by} took back a move while it decided`);
    },
    answer(x, p) {
      return enqueue(async () => {
        const s = current(x.game);
        const seat = seatFor(s, p);
        const start = now();
        const wait = MASK_MS[Math.floor(random() * MASK_MS.length)]!;
        const made = seat.records.length;
        markBefore(seat);
        const move = await decide(seat, s, o.brain).catch((e: unknown) => { note(seat, s, `Claude's call failed: ${e instanceof Error ? e.message : String(e)}`); throw e; });
        // A line Claude says with its move joins the chat (M6).
        const rec = seat.records.length > made ? seat.records.at(-1) : undefined;
        if (rec?.say) (seat.chat ??= []).push({ from: p, text: rec.say, at: s.events.length, turn: s.turn });
        const left = wait - (now() - start);
        if (left > 0) await sleep(left);
        return move;
      });
    },
  };
}
