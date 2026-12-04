/**
 * Writes the packet guide (PRD, "Choosing packets"): docs/packets.md and public/packets.html, both
 * from src/cards/cards.json and the written notes in src/cards/guide.ts.
 *
 *   npx vite-node scripts/packet-guide.ts
 *
 * Run it after changing either; tests/packet-guide.test.ts fails while the files are stale.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CardPool } from '../src/cards/types';
import { guideHtml, guideMarkdown } from '../src/cards/guide-pages';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pool = JSON.parse(readFileSync(join(root, 'src/cards/cards.json'), 'utf8')) as CardPool;
writeFileSync(join(root, 'docs/packets.md'), guideMarkdown(pool));
writeFileSync(join(root, 'public/packets.html'), guideHtml(pool));
console.log('Wrote docs/packets.md and public/packets.html');
