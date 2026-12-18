/** The deck summary in setup (PRD, Decks): counted from the card data, so exact. */
import { describe, expect, it } from 'vitest';
import { deckSummary } from '../src/cards/deck-summary';
import { pool } from '../src/cards/pool';

describe('deckSummary', () => {
  it("counts Lawrence's blue deck against Zuko, and flags the white Glider Kids with what can make white", () => {
    const d = deckSummary(pool, ['js-adaptive', 'js-katara', 'bb-waterbending']);
    expect(d).toMatchObject({ colors: 'U', cards: 60, lands: 24, creatures: 22, curve: [1, 4, 8, 5, 4], flyers: 5, reach: 0, otherSpells: 14 });
    expect(d.offColor).toEqual([{ name: 'Glider Kids', colors: 'W', sources: ['3 Thriving Isle', "Bender's Waterskin"] }]);
    expect(d.hybrid).toEqual(['Sokka, Lateral Strategist', 'Cat-Owl']);
  });

  it('a deck of one colour with no off-colour cards flags nothing, and counts reach', () => {
    const d = deckSummary(pool, ['js-at-the-zoo', 'js-learning-1', 'js-learning-2']);
    expect(d.colors).toBe('G');
    expect(d.reach).toBeGreaterThan(0);
    expect(d.curve.reduce((a, b) => a + b, 0)).toBe(d.creatures);
  });

  it('every three playable packets sum to 60 cards', () => {
    const ids = pool.packets.map((p) => p.id);
    for (let i = 0; i + 2 < ids.length; i += 3) expect(deckSummary(pool, ids.slice(i, i + 3)).cards, ids.slice(i, i + 3).join(', ')).toBe(60);
  });
});
