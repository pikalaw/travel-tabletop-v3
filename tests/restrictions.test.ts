/** Restrictions (rule-modifying effects, 613.11): what a creature can't do, from static abilities and from resolved effects. */
import { describe, expect, it } from 'vitest';
import { act } from './engine-support';
import { board, chars, passBoth, settle } from './cards/harness';

describe('restrictions', () => {
  it("losing all abilities ends a creature's own restriction, not one a resolved effect gave it", () => {
    const { s, ids } = board({ p1: ['Island', 'Island'], p2: ['Tiger-Dillo', 'Capital Guard'], hand1: ['Honest Work', 'Honest Work'] });
    // An effect from a resolved ability: "target creature can't block this turn".
    s.effects.push({ effect: { affects: 'self', restricts: [{ cantBlock: {} }] }, affected: [ids.p2[1]!], timestamp: s.nextTimestamp++, duration: 'endOfTurn', controller: 'p1', source: ids.p2[1]! });
    let t = settle(passBoth(act(s, { kind: 'cast', object: ids.hand1[0]!, targets: [[ids.p2[0]!]] })));
    expect(chars(t, ids.p2[0]!).restrictions).toEqual([]); // Tiger-Dillo's own "can't attack or block" is gone
    t = settle(passBoth(act(t, { kind: 'cast', object: ids.hand1[1]!, targets: [[ids.p2[1]!]] })));
    expect(chars(t, ids.p2[1]!).restrictions).toEqual([{ cantBlock: {} }]);
  });
});
