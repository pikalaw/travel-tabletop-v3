/** Claude's view (v3.5 M1 task 1): the board text one seat may see, and nothing hidden from it. */
import { describe, expect, it } from 'vitest';
import type { GameState, PlayerId } from '../../src/engine/types';
import { other } from '../../src/engine/types';
import { logLines, seatView } from '../../src/host/ai/view';
import { knownBottom, knownTop } from '../../src/engine/known';
import { randomGameStates } from './games';

/** The state with the hidden cards dealt again: the other player's hand and library, and the seat's own library but for the cards it has seen at either end. */
function redealt(s: GameState, me: PlayerId, seed: number): GameState {
  let r = seed;
  const shuffle = <T,>(xs: T[]) => { for (let i = xs.length - 1; i > 0; i--) { r = (r * 1103515245 + 12345) % 2147483648; const j = r % (i + 1); [xs[i], xs[j]] = [xs[j]!, xs[i]!]; } return xs; };
  const opp = other(me);
  const zones = { ...s.zones };
  const theirs = shuffle([...zones[`${opp}.hand`], ...zones[`${opp}.library`]]);
  zones[`${opp}.hand`] = theirs.slice(0, s.zones[`${opp}.hand`].length);
  zones[`${opp}.library`] = theirs.slice(s.zones[`${opp}.hand`].length);
  const top = knownTop(s, me), bottom = knownBottom(s, me);
  const middle = zones[`${me}.library`].filter((id) => !top.includes(id) && !bottom.includes(id));
  zones[`${me}.library`] = [...bottom, ...shuffle(middle), ...[...top].reverse()]; // the top is the last element
  return { ...s, zones };
}

describe("Claude's view", () => {
  it('shows nothing hidden: re-dealing the hidden cards changes no character of it', () => {
    for (const seed of [1, 2, 3, 4]) {
      const states = randomGameStates(seed);
      for (const [k, s] of states.entries()) {
        if (k % 3) continue; // a third of the states is plenty and keeps the test quick
        for (const me of ['p1', 'p2'] as PlayerId[]) expect(seatView(redealt(s, me, k + 7), me), `game seed ${seed}, state ${k} (turn ${s.turn}, ${s.step}): ${me}'s view changed when only hidden cards moved`).toBe(seatView(s, me));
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

  it("lists what the seat has seen of its own library, and its log with its private lines and the chat", () => {
    const s = structuredClone(randomGameStates(7)[10]!);
    const lib = s.zones['p2.library'];
    s.players.p2.known = { top: [lib.at(-1)!], bottom: [lib[0]!] };
    expect(seatView(s, 'p2')).toMatch(new RegExp(`Library, known: on top, top first: [^\\n]*\\[${lib.at(-1)}\\]; at the bottom, bottom first: [^\\n]*\\[${lib[0]}\\]`));
    expect(seatView(s, 'p1')).not.toContain('Library, known');
    s.events = [
      { turn: 1, text: 'Claire scries 1: 1 on top, 0 on the bottom', seen: { by: 'p2', text: 'Claire scries 1: on top Forest' } },
      { turn: 1, text: '', seen: { by: 'p1', text: 'Lawrence looks at the top 2 of their library: Plains, Bear' } },
      { turn: 2, text: 'Lawrence plays Mountain' },
    ];
    const chat = [{ from: 'p1' as const, text: 'hi', at: 2, turn: 2 }, { from: 'p2' as const, text: 'hello', at: 3, turn: 2 }];
    expect(logLines(s, 'p2', chat, 0, 3)).toEqual([
      'Turn 1: (only you) Claire scries 1: on top Forest',
      'Turn 2, chat, Lawrence: "hi"',
      'Turn 2: Lawrence plays Mountain',
      'Turn 2, you said: "hello"',
    ]);
  }, 120_000);
});

