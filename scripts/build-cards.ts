/**
 * Builds the bundled card pool from the v2 deck export (technical design, "Card data").
 *
 *   node scripts/build-cards.ts path/to/unzipped-v2-export
 *
 * Reads the export's manifest.json and images/, and writes:
 * - src/cards/cards.json: the packets, every card's printed values, the tokens and the rulings;
 * - public/cards/<sha256>.jpg: each card's large front image, checked against its hash.
 * A card the export gives in another product's printing is swapped for its packet's own Avatar
 * printing, as scripts/packet-printings.json names it (see scripts/packet-printings.ts).
 * Files in public/cards/ that the pool no longer uses are removed. The output is committed, so
 * builds never need the export; rerun this only when the export changes.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CardPool, CardPrinting, Packet } from '../src/cards/types';
import { checkImage, preferPacketPrintings, printingOf, pruneImages, readPacketPrintings, root, type ScryfallCard } from './packet-printings';

interface ExportDef {
  id: string;
  name: string;
  scryfallId: string;
  back: string | null;
  sizes: { front: { small: string; large: string }; back: unknown };
  text: { oracleId: string; layout: string; record: ScryfallCard };
}
interface ExportDeck { name: string; kind: 'deck' | 'token'; cards: string[] }
interface Manifest {
  format: string; version: number; exportedAt: string;
  decks: ExportDeck[]; defs: ExportDef[]; images: Record<string, string>;
  rulings: { oracleId: string; rulings: { source: string; publishedAt: string; comment: string }[] }[];
}

const exportDir = process.argv[2];
if (!exportDir) throw new Error('usage: node scripts/build-cards.ts path/to/unzipped-v2-export');
const manifest = JSON.parse(readFileSync(join(exportDir, 'manifest.json'), 'utf8')) as Manifest;
if (manifest.format !== 'travel-tabletop-decks' || manifest.version !== 1) {
  throw new Error(`not a v2 deck export (format ${manifest.format}, version ${manifest.version})`);
}

const defs = new Map(manifest.defs.map((d) => [d.id, d]));
const def = (id: string) => {
  const d = defs.get(id);
  if (!d) throw new Error(`the export's decks name a card it doesn't define: ${id}`);
  if (d.back) throw new Error(`${d.name} has a back face; the pool has no double-faced cards`);
  return d;
};

const slug = (name: string) => name.replace(/^Avatar /, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const packets: Packet[] = manifest.decks.filter((d) => d.kind === 'deck').map((d) => {
  const product = d.name.startsWith('Avatar BB:') ? 'Beginner Box' : d.name.startsWith('Avatar JS:') ? 'Jumpstart' : null;
  if (!product) throw new Error(`a deck that is neither Beginner Box nor Jumpstart: ${d.name}`);
  if (d.cards.length !== 20) throw new Error(`${d.name} has ${d.cards.length} cards, not 20`);
  return { id: slug(d.name), name: d.name, product, cards: d.cards.map((c) => def(c).scryfallId) };
});
if (new Set(packets.map((p) => p.id)).size !== packets.length) throw new Error('two packets share a slug');

const tokenDefs = [...new Set(manifest.decks.filter((d) => d.kind === 'token').flatMap((d) => d.cards))].map(def);
const packetDefs = [...new Set(manifest.decks.filter((d) => d.kind === 'deck').flatMap((d) => d.cards))].map(def);

const printing = (d: ExportDef, token: boolean): CardPrinting =>
  printingOf(d.text.record, `${d.sizes.front.large}.${manifest.images[d.sizes.front.large] ?? 'jpg'}`, token);

const cards: Record<string, CardPrinting> = {};
for (const d of packetDefs) cards[d.scryfallId] = printing(d, false);
for (const d of tokenDefs) cards[d.scryfallId] ??= printing(d, true);

const exported: CardPool = { exportedAt: manifest.exportedAt, packets, cards, tokens: tokenDefs.map((d) => d.scryfallId).sort(), rulings: {} };
const table = readPacketPrintings();
const pool = preferPacketPrintings(exported, table);

// Rulings belong to the Oracle id, so a packet's own printing keeps the export's rulings.
const oracleIds = new Set(Object.values(pool.cards).map((c) => c.oracleId));
for (const r of [...manifest.rulings].sort((a, b) => a.oracleId.localeCompare(b.oracleId))) {
  if (!oracleIds.has(r.oracleId) || r.rulings.length === 0) continue;
  pool.rulings[r.oracleId] = r.rulings.map((x) => ({ date: x.publishedAt, text: x.comment }));
}
writeFileSync(join(root, 'src/cards/cards.json'), JSON.stringify(pool, null, 1) + '\n');

// Images: copy each one the pool uses from the export, checking it against the hash it is named by.
// A packet's own printing isn't in the export: its image was fetched into public/cards/ already.
const out = join(root, 'public/cards');
mkdirSync(out, { recursive: true });
const own = new Set(table.map((e) => e.image));
const wanted = new Set(Object.values(pool.cards).map((c) => c.image));
for (const file of wanted) {
  if (own.has(file)) { checkImage(file); continue; }
  const from = join(exportDir, 'images', file);
  if (!existsSync(from)) throw new Error(`the export is missing an image: ${file}`);
  const hash = createHash('sha256').update(readFileSync(from)).digest('hex');
  if (!file.startsWith(hash)) throw new Error(`${file} doesn't match its hash (${hash})`);
  const to = join(out, file);
  if (!existsSync(to)) copyFileSync(from, to);
}
pruneImages(pool);

console.log(`${packets.length} packets, ${Object.keys(pool.cards).length} printings (${tokenDefs.length} tokens), `
  + `${Object.keys(pool.rulings).length} cards with rulings, ${wanted.size} images`);
