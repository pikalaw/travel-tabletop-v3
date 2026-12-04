import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NOTES, REMOVAL, TEMPO } from '../src/cards/guide';
import { guideHtml, guideMarkdown, guideRows } from '../src/cards/guide-pages';
import { pool } from '../src/cards/pool';

describe('the packet guide (PRD, "Choosing packets")', () => {
  it('is current: docs/packets.md and public/packets.html match the card data and the notes (run npx vite-node scripts/packet-guide.ts)', () => {
    expect(readFileSync('docs/packets.md', 'utf8')).toBe(guideMarkdown(pool));
    expect(readFileSync('public/packets.html', 'utf8')).toBe(guideHtml(pool));
  });

  it('has a note for every packet, and none for a packet that is gone', () => {
    expect(Object.keys(NOTES).sort()).toEqual(pool.packets.map((p) => p.id).sort());
  });

  it('names only cards in the pool as removal or tempo, and none as both', () => {
    const names = new Set(Object.values(pool.cards).map((c) => c.name));
    expect([...REMOVAL, ...TEMPO].filter((n) => !names.has(n))).toEqual([]);
    expect(REMOVAL.filter((n) => TEMPO.includes(n))).toEqual([]);
  });

  it('counts from the cards: Gliding (1) has five flyers, no reach and Path to Redemption', () => {
    const gliding = guideRows(pool).find((r) => r.id === 'js-gliding-1')!;
    expect(gliding).toMatchObject({ colors: 'W', flyers: 5, reach: 0, removal: 1 });
    expect(guideRows(pool).find((r) => r.id === 'js-shrines')!.colors).toBe('WUBRG');
  });
});
