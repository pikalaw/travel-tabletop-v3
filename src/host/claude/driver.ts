/**
 * Claude's seat in the app (v3.5 M4 task 3): the session hands a decision that belongs to Claude to
 * the driver, which asks Claude's seat and answers. One call at a time (D20): a second question
 * waits for the first. Every Claude window takes at least a random time drawn from real call
 * durations, the timing mask (D5, principle 3), so how fast Claude answers says nothing about its
 * hand: a question with an obvious answer looks like any other.
 */
import type { PlayerId } from '../../engine/types';
import { current, type Move } from '../controller';
import type { Session } from '../session';
import { persona as personaById } from './personas';
import { decide, newSeat, type Brain, type Seat } from './seat';

/** Seconds per call that Sonnet 5.5 took in M2's games, as milliseconds: the mask draws from these. */
export const MASK_MS = [1300, 1500, 1700, 1900, 2000, 2200, 2400, 2700, 3000, 3500];

export interface Driver {
  /** Claude's move for its seat's current decision. */
  answer(x: Session, p: PlayerId): Promise<Move>;
  /** Claude's seats, with their conversations and decision records. */
  seats: Partial<Record<PlayerId, Seat>>;
}

export function driver(o: { brain: Brain; personaOf: (p: PlayerId) => string; sleep?: (ms: number) => Promise<void>; now?: () => number; random?: () => number }): Driver {
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = o.now ?? (() => performance.now());
  const random = o.random ?? Math.random;
  const seats: Driver['seats'] = {};
  let queue: Promise<unknown> = Promise.resolve();
  return {
    seats,
    answer(x, p) {
      const run = async () => {
        const s = current(x.game);
        const seat = (seats[p] ??= newSeat(s, p, personaById(o.personaOf(p))));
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
