/** Earthbend's return (701.65): a delayed trigger of the earthbending, watching the land. */
import { describe, expect, it } from 'vitest';
import { act } from './engine-support';
import { parseCost } from '../src/engine/mana';
import { costToPay } from '../src/engine/payment';
import { board, chars, lands, named, passBoth, settle } from './cards/harness';

describe('earthbend', () => {
  it('an earthbent land that dies returns to the battlefield tapped, and the trigger ends', () => {
    const { s, ids } = board({ p1: [...lands(3, 'Forest'), 'Mountain', 'Mountain'], hand1: ['Toph, the Blind Bandit', 'Firebending Lesson'] });
    let t = passBoth(act(s, { kind: 'cast', object: ids.hand1[0]! }));
    t = settle(act(t, { kind: 'targets', targets: [[ids.p1[0]!]] }));
    expect(chars(t, ids.p1[0]!).types).toContain('Creature');
    expect(t.delayed).toHaveLength(1);
    t = settle(passBoth(act(t, { kind: 'cast', object: ids.hand1[1]!, cost: 0, targets: [[ids.p1[0]!]] })));
    const back = named(t, 'Forest').filter((id) => !ids.p1.includes(id));
    expect(back).toHaveLength(1);
    expect(t.objects[back[0]!]).toMatchObject({ tapped: true });
    expect(t.events.map((e) => e.text)).toContain('Forest returns to the battlefield tapped');
    expect(chars(t, back[0]!).types).not.toContain('Creature'); // a new object, no longer earthbent
    expect(t.delayed).toHaveLength(0);
  });

  it('pays with the plain lands before an earthbent one, so it can still attack and block', () => {
    const { s, ids } = board({ p1: [...lands(4, 'Forest'), 'Mountain'], hand1: ['Toph, the Blind Bandit'] });
    let t = passBoth(act(s, { kind: 'cast', object: ids.hand1[0]! }));
    t = settle(act(t, { kind: 'targets', targets: [[ids.p1[3]!]] })); // the untapped Forest, played first
    const earthbent = ids.p1[3]!;
    expect(chars(t, earthbent).types).toContain('Creature');
    const untapped = ids.p1.filter((id) => !t.objects[id]!.tapped);
    expect(untapped).toContain(earthbent);
    expect(costToPay(t, 'p1', parseCost(`{${untapped.length - 1}}`))!.sources).not.toContain(earthbent);
  });
});
