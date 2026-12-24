/** Jumpstart cards, batch 14: Shrines, Nightmares and Underwater packets. */
import { describe, expect } from 'vitest';
import { abilityTexts, emptyChoiceNote, gainedAbilities, tapForMana } from '../../src/engine/engine';
import type { GameState, ObjectId } from '../../src/engine/types';
import { act, decisionIs, lifeOf, passUntil } from '../engine-support';
import { board, cardTest, chars, lands, named, passBoth, settle } from './harness';

const cast = (s: GameState, object: ObjectId, more: object = {}) => passBoth(act(s, { kind: 'cast', object, ...more }));
const activate = (s: GameState, object: ObjectId, ability = 0, more: object = {}) => passBoth(act(s, { kind: 'activate', object, ability, ...more }));
const pickFirst = (s: GameState) => act(s, { kind: 'pick', cards: (s.decision as { options: ObjectId[] }).options.slice(0, 1) });
const ordered = (s: GameState) => (s.decision?.kind === 'triggerOrder' ? act(s, { kind: 'order', triggers: s.decision.triggers }) : s);
const untilAsked = (s: GameState, kind: string) => passUntil(ordered(passUntil(s, (x) => x.decision?.kind === kind || x.decision?.kind === 'triggerOrder')), decisionIs(kind));
const handNames = (s: GameState) => s.zones['p1.hand'].map((id) => s.setup.cards[s.objects[id]!.card]!.name);

describe('Jumpstart, batch 14', () => {
  cardTest('Hei Bai, Forest Guardian', () => {
    const { s, ids } = board({ p1: lands(4, 'Forest'), hand1: ['Hei Bai, Forest Guardian'], library1: ['Capital Guard', 'Southern Air Temple'] });
    let t = passUntil(cast(s, ids.hand1[0]!), decisionIs('may'));
    t = settle(act(t, { kind: 'yes' }));
    expect(named(t, 'Southern Air Temple')).toHaveLength(1);
    expect(named(t, 'Capital Guard', 'p1.library')).toHaveLength(1);
    expect(t.objects[named(t, 'Hei Bai, Forest Guardian')[0]!]!.counters['+1/+1']).toBe(1); // the Temple, with one Shrine
    const five = board({ p1: ['Hei Bai, Forest Guardian', 'Northern Air Temple', 'Plains', 'Island', 'Swamp', 'Mountain', 'Forest'] });
    expect(named(settle(activate(five.s, five.ids.p1[0]!)), 'Spirit')).toHaveLength(1);
  });

  cardTest('Northern Air Temple', () => {
    const { s, ids } = board({ p1: ['Swamp', 'Southern Air Temple'], hand1: ['Northern Air Temple'] });
    const t = settle(ordered(passUntil(cast(s, ids.hand1[0]!), decisionIs('triggerOrder'))));
    expect([lifeOf(t, 'p1'), lifeOf(t, 'p2')]).toEqual([22, 18]); // two Shrines
  });

  cardTest("Aang's Journey", () => {
    const { s, ids } = board({ p1: lands(4), hand1: ["Aang's Journey"], library1: ['Southern Air Temple'] });
    let t = passUntil(cast(s, ids.hand1[0]!, { cost: 1 }), decisionIs('pick'));
    t = passUntil(pickFirst(t), decisionIs('pick'));
    t = settle(pickFirst(t));
    expect(handNames(t)).toEqual(expect.arrayContaining(['Southern Air Temple']));
    expect(lifeOf(t, 'p1')).toBe(22);
  });

  cardTest('Kyoshi Island Plaza', () => {
    const { s, ids } = board({ p1: [...lands(4, 'Forest'), 'Northern Air Temple'], hand1: ['Kyoshi Island Plaza'], library1: ['Forest', 'Forest'] });
    let t = untilAsked(cast(s, ids.hand1[0]!), 'pick');
    expect(t.decision).toMatchObject({ max: 2 });
    t = settle(act(t, { kind: 'pick', cards: named(t, 'Forest', 'p1.library') }));
    expect(named(t, 'Forest')).toHaveLength(6);
  });

  cardTest('Southern Air Temple', () => {
    const { s, ids } = board({ p1: ['Capital Guard', ...lands(4, 'Plains')], hand1: ['Southern Air Temple'] });
    const t = settle(cast(s, ids.hand1[0]!));
    expect(t.objects[ids.p1[0]!]!.counters['+1/+1']).toBe(1);
  });

  cardTest('Koh, the Face Stealer', () => {
    const { s, ids } = board({ p1: lands(8, 'Swamp'), p2: ['Fire Nation Cadets'], hand1: ['Koh, the Face Stealer'] });
    let t = passUntil(cast(s, ids.hand1[0]!), decisionIs('triggerTargets'));
    t = settle(act(t, { kind: 'targets', targets: [[ids.p2[0]!]] }));
    const koh = named(t, 'Koh, the Face Stealer')[0]!;
    expect(named(t, 'Fire Nation Cadets', 'p2.exile')).toHaveLength(1);
    expect(emptyChoiceNote(t, koh, 0)).toBeNull(); // the Cadets are exiled with Koh
    t = settle(activate(t, koh)); // the one card exiled with Koh is chosen
    expect(lifeOf(t, 'p1')).toBe(19);
    // The card view says which card's abilities Koh has, and lists them.
    const cadets = t.objects[named(t, 'Fire Nation Cadets', 'p2.exile')[0]!]!.card;
    expect(gainedAbilities(t, koh)).toEqual(abilityTexts(t, cadets).map((text) => ({ text, borrowed: cadets })));
    expect(gainedAbilities(t, koh).length).toBeGreaterThan(0);
    // Koh has the Cadets' "{2}: +1/+0" now.
    t = settle(activate(t, koh, 1));
    expect(chars(t, koh).power).toBe(7);
    // Another nontoken creature dies: Koh may exile it.
    const d = board({ p1: ['Koh, the Face Stealer', 'Mountain'], p2: ['Capital Guard'], hand1: ['Firebending Lesson'] });
    let u = passUntil(cast(d.s, d.ids.hand1[0]!, { cost: 0, targets: [[d.ids.p2[0]!]] }), decisionIs('may'));
    u = settle(act(u, { kind: 'yes' }));
    expect(u.objects[named(u, 'Capital Guard', 'p2.exile')[0]!]!.exiledWith).toBe(d.ids.p1[0]);
    // With nothing exiled with it, Koh's "Pay 1 life" is noted as choosing nothing (still allowed).
    expect(emptyChoiceNote(d.s, d.ids.p1[0]!, 0)).toMatch(/Nothing is exiled with it/);
    // With two cards exiled with Koh, the choice shows what each would give.
    const two = board({ p1: ['Koh, the Face Stealer', 'Mountain', 'Mountain'], p2: ['Capital Guard', 'Fire Nation Cadets'], hand1: ['Firebending Lesson', 'Firebending Lesson'] });
    let w = two.s;
    for (const [i, victim] of [[0, two.ids.p2[0]!], [1, two.ids.p2[1]!]] as const) {
      w = passUntil(cast(w, two.ids.hand1[i]!, { cost: 0, targets: [[victim]] }), decisionIs('may'));
      w = settle(act(w, { kind: 'yes' }));
    }
    w = passUntil(activate(w, two.ids.p1[0]!), decisionIs('pick'));
    expect(w.decision).toMatchObject({ kind: 'pick', showsAbilities: true });
    expect((w.decision as { from: ObjectId[] }).from).toHaveLength(2);
  });

  cardTest('Ruinous Waterbending', () => {
    const { s, ids } = board({ p1: ['Turtle-Seals', ...lands(7, 'Swamp')], p2: ['Capital Guard', 'Kindly Customer'], hand1: ['Ruinous Waterbending'] });
    const t = settle(cast(s, ids.hand1[0]!, { cost: 1 }));
    expect(named(t, 'Capital Guard', 'p2.graveyard')).toHaveLength(1);
    expect(lifeOf(t, 'p1')).toBe(22); // two died
    expect(chars(t, ids.p1[0]!)).toMatchObject({ power: 0, toughness: 2 });
  });

  cardTest('Invasion Submersible', () => {
    const { s, ids } = board({ p1: lands(6, 'Island'), p2: ['Capital Guard'], hand1: ['Invasion Submersible'] });
    let t = passUntil(cast(s, ids.hand1[0]!), decisionIs('triggerTargets'));
    t = settle(act(t, { kind: 'targets', targets: [[ids.p2[0]!]] }));
    expect(t.zones['p2.hand']).toContain(named(t, 'Capital Guard', 'p2.hand')[0]);
    const sub = named(t, 'Invasion Submersible')[0]!;
    t = settle(activate(t, sub));
    expect(chars(t, sub)).toMatchObject({ types: expect.arrayContaining(['Creature']), power: 3, toughness: 3 });
  });

  cardTest('Tui and La, Moon and Ocean', () => {
    const { s, ids } = board({ p1: ['Tui and La, Moon and Ocean'] });
    const hand = s.zones['p1.hand'].length;
    let t = passUntil(act(passUntil(s, decisionIs('attackers')), { kind: 'attack', attackers: [ids.p1[0]!] }), (x) => x.zones.stack.length === 0 && x.pendingTriggers.length === 0 && x.step === 'main2');
    expect(t.zones['p1.hand'].length).toBe(hand + 1);
    t = passUntil(t, (x) => x.turn === 3 && x.step === 'upkeep' && x.zones.stack.length === 0 && x.pendingTriggers.length === 0 && x.decision?.kind === 'priority');
    expect(t.objects[ids.p1[0]!]!.counters['+1/+1']).toBe(1);
  });

  cardTest('Honest Work', () => {
    const { s, ids } = board({ p1: ['Island'], p2: ['Iroh, Dragon of the West'], hand1: ['Honest Work'] });
    s.objects[ids.p2[0]!]!.counters['+1/+1'] = 2;
    const t = settle(cast(s, ids.hand1[0]!, { targets: [[ids.p2[0]!]] }));
    const iroh = t.objects[ids.p2[0]!]!;
    expect([iroh.tapped, iroh.counters['+1/+1'] ?? 0]).toEqual([true, 0]);
    expect(chars(t, iroh.id)).toMatchObject({ name: 'Humble Merchant', power: 1, toughness: 1, subtypes: ['Citizen'], keywords: [] });
    iroh.tapped = false;
    expect(tapForMana(t, iroh.id)!.makes).toEqual(['C']);
  });
});
