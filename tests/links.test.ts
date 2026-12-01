/** How cards off the battlefield are still part of the game (engine/links.ts): castable, held, returning. */
import { describe, expect, it } from 'vitest';
import { cardLinks } from '../src/engine/engine';
import { act } from './engine-support';
import { board, lands, passBoth, settle } from './cards/harness';

describe('card links', () => {
  it("an airbended card: its owner may cast it for {2}, now", () => {
    const { s, ids } = board({ p1: ['Koala-Sheep', ...lands(2, 'Plains')], hand1: ["Airbender's Reversal"] });
    const t = settle(passBoth(act(s, { kind: 'cast', object: ids.hand1[0]!, modes: [1], targets: [[ids.p1[0]!]] })));
    expect(cardLinks(t, t.zones['p1.exile'][0]!)).toEqual([{ kind: 'castable', player: 'p1', cost: '{2}', why: 'airbended', now: true }]);
  });

  it('printed flashback, from the graveyard, at its flashback cost', () => {
    const { s, ids } = board({ p1: lands(9), graveyard1: ['Fire Nation Attacks'] });
    const [link] = cardLinks(s, ids.graveyard1[0]!);
    expect(link).toMatchObject({ kind: 'castable', player: 'p1', why: 'flashback' });
    expect((link as { cost: string }).cost).toMatch(/^\{/);
  });

  it('a permission while you control a permanent, or on your turns only, says so, and shows on the other turn too', () => {
    const { s, ids } = board({ p1: ['Capital Guard'], graveyard1: ['Fire Nation Attacks'] });
    const t = structuredClone(s);
    const card = ids.graveyard1[0]!;
    t.objects[card]!.permissions = [{ player: 'p2', cost: 'free', whileControls: ids.p1[0]!, why: 'Hama' }];
    expect(cardLinks(t, card).filter((l) => l.kind === 'castable' && l.player === 'p2')).toEqual([]); // p1 controls the Guard, not p2
    t.objects[ids.p1[0]!]!.controller = 'p2';
    t.objects[card]!.permissions = [{ player: 'p2', cost: 'free', whileControls: ids.p1[0]!, yourTurnOnly: true, why: 'Hama' }];
    expect(cardLinks(t, card).find((l) => l.kind === 'castable' && l.player === 'p2')).toEqual({ kind: 'castable', player: 'p2', cost: 'free', why: 'Hama', when: "during Claire's turns, while Claire controls Capital Guard", now: false });
  });

  it('a card held by a permanent, and one that returns at the next end step', () => {
    const { s, ids } = board({ p1: ['Capital Guard'], p2: ['Komodo Rhino'], graveyard1: ['Fire Nation Attacks'] });
    const t = structuredClone(s);
    const card = ids.graveyard1[0]!;
    t.objects[card]!.exiledWith = ids.p1[0]!;
    t.delayed.push({ ability: { when: { step: 'end', whose: 'any' }, effects: [{ returnToBattlefield: { ids: [card] }, toOwner: true }], text: 'At the beginning of the next end step, return the exiled cards to the battlefield under their owner\'s control.' }, controller: 'p1', source: ids.p1[0]!, sourceName: 'Capital Guard', card: t.objects[ids.p1[0]!]!.card } as never);
    expect(cardLinks(t, card).filter((l) => l.kind !== 'castable')).toEqual([{ kind: 'held', by: ids.p1[0] }, { kind: 'returning', when: 'at the beginning of the next end step' }]);
    expect(cardLinks(t, ids.p2[0]!)).toEqual([]); // on the battlefield: no links
  });
});
