/** The engine API's questions (technical design, "Architecture"): one door for both seats. */
import { describe, expect, it } from 'vitest';
import { answer, targetOptions, whyNot, type Action } from '../src/engine/engine';
import { board, lands } from './cards/harness';

describe('targetOptions', () => {
  it("lists an Aura's enchant target", () => {
    // "Enchant creature you control"
    const { s, ids } = board({ p1: ['Capital Guard', ...lands(2, 'Mountain')], p2: ['Warship Scout'], hand1: ['Lost in Memories'] });
    const slots = targetOptions(s, 'p1', { kind: 'cast', object: ids.hand1[0]! });
    expect(slots).toHaveLength(1);
    expect(slots[0]!.legal).toEqual([ids.p1[0]]);
    expect(slots[0]!.text).toBe('target creature you control');
  });

  it("lists a modal spell's targets for the chosen modes only", () => {
    const { s, ids } = board({ p1: lands(2, 'Mountain'), p2: ['Capital Guard'], hand1: ["Iroh's Demonstration"] });
    const cast = { kind: 'cast', object: ids.hand1[0]! } as const;
    expect(targetOptions(s, 'p1', { ...cast, modes: [0] })).toEqual([]); // 1 damage to each creature: no target
    const [slot] = targetOptions(s, 'p1', { ...cast, modes: [1] });
    expect(slot).toMatchObject({ count: 1, upTo: false, text: 'target creature' });
    expect(slot!.legal).toEqual([ids.p2[0]]);
  });

  it('counts "up to X targets" as X once X is chosen', () => {
    const { s, ids } = board({ p1: lands(2, 'Island'), p2: ['Capital Guard'], hand1: ['Crashing Wave'] });
    const cast = { kind: 'cast', object: ids.hand1[0]! } as const;
    expect(targetOptions(s, 'p1', cast)[0]).toMatchObject({ count: 'x', upTo: true });
    expect(targetOptions(s, 'p1', { ...cast, x: 2 })[0]).toMatchObject({ count: 2, upTo: true });
  });
});

describe('whyNot', () => {
  it('gives the reason answer refuses with', () => {
    const { s, ids } = board({ p1: lands(2, 'Mountain'), p2: ['Capital Guard'], hand1: ['Explosive Shot'] });
    const at = (t: string): Action => ({ kind: 'cast', object: ids.hand1[0]!, targets: [[t]] });
    expect(whyNot(s, 'p1', at(ids.p2[0]!))).toBeNull();
    const why = whyNot(s, 'p1', at('p2')); // a player isn't a creature
    expect(why).not.toBeNull();
    expect(answer(s, at('p2'))).toEqual({ refused: why });
  });

  it('without targets, says whether some targets would do', () => {
    const empty = board({ p1: lands(2, 'Mountain'), hand1: ['Explosive Shot'] });
    expect(whyNot(empty.s, 'p1', { kind: 'cast', object: empty.ids.hand1[0]! })).toBe('No legal target');
  });
});
