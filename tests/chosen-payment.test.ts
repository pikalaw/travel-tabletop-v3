/** A payment the player chose (PRD, "Choosing lands"): the engine takes it when it pays exactly, and says why not otherwise. */
import { describe, expect, it } from 'vitest';
import { coverage, parseCost, type ManaSource } from '../src/engine/mana';
import { board, lands, named } from './cards/harness';
import { act, refused } from './engine-support';

describe('a chosen payment', () => {
  const setup = () => board({ p1: [...lands(2, 'Forest'), 'Mountain', 'Mountain'], hand1: ['Frog-Squirrels'] });

  it('taps exactly the sources chosen, not the solver\'s', () => {
    const { s, ids } = setup();
    const [forest1, forest2, mountain1] = ids.p1 as [string, string, string, string];
    // The solver would pay with the two Forests (both one colour, the first in play); choose the second Forest and a Mountain.
    const after = act(s, { kind: 'cast', object: ids.hand1[0]!, targets: [], payment: [forest2, mountain1] });
    expect(after.objects[forest2]!.tapped).toBe(true);
    expect(after.objects[mountain1]!.tapped).toBe(true);
    expect(after.objects[forest1]!.tapped).toBe(false);
    expect(named(after, 'Frog-Squirrels', 'stack')).toHaveLength(1);
  });

  it('refuses a payment that misses a colour, has the wrong size, or names a source twice', () => {
    const { s, ids } = setup();
    const [forest1, , mountain1, mountain2] = ids.p1 as [string, string, string, string];
    const cast = (payment: string[]) => refused(s, { kind: 'cast', object: ids.hand1[0]!, targets: [], payment });
    expect(cast([mountain1, mountain2])).toBe("Those sources don't pay the cost");
    expect(cast([forest1])).toBe("Those sources don't pay the cost");
    expect(cast([forest1, mountain1, mountain2])).toBe("Those sources don't pay the cost");
    expect(cast([forest1, forest1])).toBe("Those sources can't pay now");
  });

  it('coverage says which symbols a selection pays and how much generic', () => {
    const forest: ManaSource = { id: 'f', makes: ['G'] }, mountain: ManaSource = { id: 'm', makes: ['R'] };
    expect(coverage(parseCost('{1}{G}'), [mountain])).toEqual({ symbols: [false], generic: 1, extra: 0 });
    expect(coverage(parseCost('{1}{G}'), [forest, mountain])).toEqual({ symbols: [true], generic: 1, extra: 0 });
    expect(coverage(parseCost('{G}'), [forest, mountain])).toEqual({ symbols: [true], generic: 0, extra: 1 });
  });
});
