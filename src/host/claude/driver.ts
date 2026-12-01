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
import { persona as personaById } from './personas';
import { decide, newSeat, type Brain, type Seat } from './seat';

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
  /** Claude's seats, with their conversations and decision records: saved with the game (D19). */
  seats: Partial<Record<PlayerId, Seat>>;
}

/** What Claude has cost in this game so far, in dollars (D25). */
export const spent = (seats: Driver['seats']): number => Object.values(seats).reduce((n, seat) => n + seat.records.reduce((m, r) => m + r.cost, 0), 0);

export function driver(o: {
  brain: Brain;
  /** The persona of each Claude seat: its id, resolved with `storage` when given (the person's own personas). */
  personaOf: (p: PlayerId) => string;
  storage?: Pick<Storage, 'getItem'>;
  /** Seats saved with the game, to go on with (D19). */
  seats?: Driver['seats'];
  sleep?: (ms: number) => Promise<void>; now?: () => number; random?: () => number;
}): Driver {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = o.now ?? (() => performance.now());
  const random = o.random ?? Math.random;
  const seats: Driver['seats'] = o.seats ?? {};
  let queue: Promise<unknown> = Promise.resolve();
  return {
    seats,
    discard(p, s, by) {
      const seat = seats[p];
      if (!seat) return;
      const last = seat.records.at(-1);
      if (last) last.undone = true;
      seat.pending = seat.pending.map((r) => (r.result === 'said' ? r : { ...r, result: `not played: ${by} took back a move while you decided, so the position changed; you'll be asked again` }));
      seat.eventsSeen = Math.min(seat.eventsSeen, s.events.length);
    },
    answer(x, p) {
      const run = async () => {
        const s = current(x.game);
        const seat = (seats[p] ??= newSeat(s, p, personaById(o.personaOf(p), o.storage)));
        const start = now();
        const wait = MASK_MS[Math.floor(random() * MASK_MS.length)]!;
        const move = await decide(seat, s, o.brain);
        const left = wait - (now() - start);
        if (left > 0) await sleep(left);
        return move;
      };
      const next = queue.then(run, run);
      queue = next.catch(() => undefined);
      return next;
    },
  };
}
