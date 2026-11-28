/** Granted abilities (613.1f, layer 6): granted abilities belong to the object that has them, so effects on it apply to them too. */
import { describe, expect, it } from 'vitest';
import { act } from './engine-support';
import { board, chars, passBoth, settle } from './cards/harness';

describe('granted abilities', () => {
  it('a creature that loses all abilities loses those its Aura grants it', () => {
    const { s, ids } = board({ p1: ['Island'], p2: ['Capital Guard', 'Creeping Crystal Coating'], hand1: ['Honest Work'] });
    s.objects[ids.p2[1]!]!.attachedTo = ids.p2[0]!;
    expect(chars(s, ids.p2[0]!).triggered.map((t) => t.ability.text)).toEqual(['Whenever this creature attacks, create a Food token.']);
    const t = settle(passBoth(act(s, { kind: 'cast', object: ids.hand1[0]!, targets: [[ids.p2[0]!]] })));
    expect(chars(t, ids.p2[0]!)).toMatchObject({ triggered: [], power: 1, toughness: 4 }); // base 1/1, still +0/+3 from the Aura
    expect(chars(t, ids.p2[0]!).activated.map((a) => a.ability.text)).toEqual(['{T}: Add {C}.']); // Honest Work's own grant
  });

  it('a granted ability knows its grantor', () => {
    const { s, ids } = board({ p1: ['Capital Guard', 'Trusty Boomerang'] });
    s.objects[ids.p1[1]!]!.attachedTo = ids.p1[0]!;
    expect(chars(s, ids.p1[0]!).activated[0]).toMatchObject({ grantor: ids.p1[1] });
  });
});
