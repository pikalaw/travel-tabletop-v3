/** Claude's view (v3.5 M1 task 1): the board text one seat may see, and nothing hidden from it. */
import { describe, expect, it } from 'vitest';
import type { GameState, PlayerId } from '../../src/engine/types';
import { other } from '../../src/engine/types';
import { seatView } from '../../src/host/claude/view';
import { randomGameStates } from './games';

/** The state with the hidden cards dealt again: the other player's hand and library, and the seat's own library. */
function redealt(s: GameState, me: PlayerId, seed: number): GameState {
  let r = seed;
  const shuffle = <T,>(xs: T[]) => { for (let i = xs.length - 1; i > 0; i--) { r = (r * 1103515245 + 12345) % 2147483648; const j = r % (i + 1); [xs[i], xs[j]] = [xs[j]!, xs[i]!]; } return xs; };
  const opp = other(me);
  const zones = { ...s.zones };
  const theirs = shuffle([...zones[`${opp}.hand`], ...zones[`${opp}.library`]]);
  zones[`${opp}.hand`] = theirs.slice(0, s.zones[`${opp}.hand`].length);
  zones[`${opp}.library`] = theirs.slice(s.zones[`${opp}.hand`].length);
  zones[`${me}.library`] = shuffle([...zones[`${me}.library`]]);
  return { ...s, zones };
}

describe("Claude's view", () => {
  it('shows nothing hidden: re-dealing the hidden cards changes no character of it', () => {
    for (const seed of [1, 2, 3, 4]) {
      const states = randomGameStates(seed);
      for (const [k, s] of states.entries()) {
        if (k % 3) continue; // a third of the states is plenty and keeps the test quick
        for (const me of ['p1', 'p2'] as PlayerId[]) expect(seatView(redealt(s, me, k + 7), me)).toBe(seatView(s, me));
      }
    }
  }, 120_000);

  it("shows the seat's own hand, and only the count of the other's", () => {
    const s = randomGameStates(5).find((x) => x.turn >= 3 && x.zones['p1.hand'].length && x.zones['p2.hand'].length)!;
    const v = seatView(s, 'p1');
    for (const id of s.zones['p1.hand']) expect(v).toContain(`[${id}]`);
    for (const id of s.zones['p2.hand']) expect(v).not.toContain(`[${id}]`);
    expect(v).toContain(`hand ${s.zones['p2.hand'].length}`);
  }, 120_000);

  it('is the same text for the same state', () => {
    const states = randomGameStates(6);
    const s = states[Math.floor(states.length / 2)]!;
    expect(seatView(structuredClone(s), 'p2')).toBe(seatView(s, 'p2'));
  }, 120_000);
});
