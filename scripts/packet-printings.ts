/**
 * The packets' own printings (technical design, "Card data"). The v2 export gives a few cards in
 * another product's printing (Brainstorm from Star Trek Commander, the Thriving lands from Marvel
 * Super Heroes Commander) though the Avatar packet holds its own reprint. scripts/packet-printings.json
 * names that reprint for each such card, and the card build prefers it: every card in a packet is an
 * Avatar printing. An entry with `packets` applies to those packets only (Run Amok is printed twice
 * in the Eternal set, once for the Zuko Beginner Box deck); one without applies to every other packet.
 *
 *   node scripts/packet-printings.ts
 *
 * fetches from Scryfall each listed printing whose image isn't stored yet (its large front image goes
 * to public/cards/, named by its SHA-256), checks its record against the table, then applies the
 * table to src/cards/cards.json. Rerun it after editing the table; build-cards.ts applies the same
 * table whenever the pool is rebuilt from an export. Only fetching needs the network.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CardPool, CardPrinting } from '../src/cards/types';

/** The fields of a Scryfall card record the pool keeps. */
export interface ScryfallCard {
  id: string; oracle_id: string; name: string; mana_cost?: string; cmc: number; type_line: string;
  oracle_text?: string; power?: string; toughness?: string; colors?: string[]; color_identity: string[];
  keywords: string[]; layout: string; set: string; set_name: string; collector_number: string; rarity: string;
}

export interface PacketPrinting {
  /** The packets, by name, this printing is for; without it, every packet not named by another entry. */
  packets?: string[];
  record: ScryfallCard;
  /** Its large front image in public/cards/, named by its SHA-256; null until fetched. */
  image: string | null;
}

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tablePath = join(root, 'scripts/packet-printings.json');
const imagesDir = join(root, 'public/cards');

export const readPacketPrintings = (): PacketPrinting[] => JSON.parse(readFileSync(tablePath, 'utf8')) as PacketPrinting[];

/** A pool printing from a Scryfall record. */
export function printingOf(r: ScryfallCard, image: string, token: boolean): CardPrinting {
  return {
    id: r.id, oracleId: r.oracle_id, name: r.name, manaCost: r.mana_cost ?? '', manaValue: r.cmc,
    typeLine: r.type_line, oracleText: r.oracle_text ?? '',
    ...(r.power !== undefined ? { power: r.power } : {}),
    ...(r.toughness !== undefined ? { toughness: r.toughness } : {}),
    colors: r.colors ?? [], colorIdentity: r.color_identity, keywords: r.keywords, layout: r.layout,
    set: r.set, setName: r.set_name, collectorNumber: r.collector_number, rarity: r.rarity, image, token,
  };
}

const isAvatar = (c: CardPrinting) => c.setName.startsWith('Avatar');

/** The Oracle values a card script relies on: a packet's printing must match the export's on all of them. */
const oracleOf = (c: CardPrinting) => JSON.stringify([c.oracleId, c.name, c.manaCost, c.manaValue, c.typeLine, c.oracleText,
  c.power ?? null, c.toughness ?? null, c.colors, c.colorIdentity, c.keywords]);

/**
 * The pool with each packet's cards in the packet's own printing. Fails on a card in a packet that is
 * neither an Avatar printing nor listed, on a listed printing not fetched yet, and on one whose Oracle
 * values differ from the printing it replaces. Printings no packet uses any more leave the pool.
 */
export function preferPacketPrintings(pool: CardPool, table: PacketPrinting[]): CardPool {
  const cards: Record<string, CardPrinting> = {};
  const packets = pool.packets.map((p) => ({
    ...p,
    cards: p.cards.map((id) => {
      const c = pool.cards[id];
      if (!c) throw new Error(`${p.name} names a card the pool doesn't define: ${id}`);
      if (c.token || isAvatar(c)) { cards[id] = c; return id; }
      const mine = table.filter((e) => e.record.oracle_id === c.oracleId);
      const entry = mine.find((e) => e.packets?.includes(p.name)) ?? mine.find((e) => !e.packets);
      if (!entry) throw new Error(`${c.name} in ${p.name} is a ${c.setName} printing, and scripts/packet-printings.json names no Avatar printing for it`);
      if (!entry.image) throw new Error(`${entry.record.name} (${entry.record.set} ${entry.record.collector_number}) has no image yet: run node scripts/packet-printings.ts`);
      const packetOwn = printingOf(entry.record, entry.image, false);
      if (!isAvatar(packetOwn)) throw new Error(`${packetOwn.name} (${packetOwn.set} ${packetOwn.collectorNumber}) is not an Avatar printing`);
      if (oracleOf(packetOwn) !== oracleOf(c)) throw new Error(`${packetOwn.name} (${packetOwn.set} ${packetOwn.collectorNumber}) doesn't match the Oracle values of ${c.set} ${c.collectorNumber}`);
      cards[packetOwn.id] = packetOwn;
      return packetOwn.id;
    }),
  }));
  for (const id of pool.tokens) cards[id] = pool.cards[id]!;
  const sorted = Object.fromEntries(Object.entries(cards).sort(([a], [b]) => a.localeCompare(b)));
  return { ...pool, packets, cards: sorted };
}

/** Throws unless `file` is in public/cards/ and matches the hash it is named by. */
export function checkImage(file: string): void {
  const path = join(imagesDir, file);
  if (!existsSync(path)) throw new Error(`public/cards/ is missing an image: ${file}`);
  const hash = createHash('sha256').update(readFileSync(path)).digest('hex');
  if (!file.startsWith(hash)) throw new Error(`${file} doesn't match its hash (${hash})`);
}

/** Removes the files in public/cards/ that no printing in the pool uses. */
export function pruneImages(pool: CardPool): void {
  const wanted = new Set(Object.values(pool.cards).map((c) => c.image));
  for (const file of readdirSync(imagesDir)) if (!wanted.has(file)) rmSync(join(imagesDir, file));
}

const KEPT: (keyof ScryfallCard)[] = ['id', 'oracle_id', 'name', 'mana_cost', 'cmc', 'type_line', 'oracle_text', 'power', 'toughness',
  'colors', 'color_identity', 'keywords', 'layout', 'set', 'set_name', 'collector_number', 'rarity'];

/** Fetches a listed printing's record and large image from Scryfall; the record must match the table's. */
async function fetchPrinting(e: PacketPrinting): Promise<string> {
  const headers = { 'User-Agent': 'travel-tabletop-v3 card build', Accept: 'application/json' };
  const url = `https://api.scryfall.com/cards/${e.record.set}/${e.record.collector_number}`;
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  const live = await res.json() as ScryfallCard & { image_uris?: { large?: string } };
  for (const k of KEPT) {
    if (JSON.stringify(live[k]) !== JSON.stringify(e.record[k])) throw new Error(`${url}: ${k} is ${JSON.stringify(live[k])}, the table has ${JSON.stringify(e.record[k])}`);
  }
  const large = live.image_uris?.large;
  if (!large) throw new Error(`${url} has no large image`);
  const img = await fetch(large, { headers: { 'User-Agent': headers['User-Agent'] } });
  if (!img.ok) throw new Error(`${large}: ${img.status}`);
  const bytes = Buffer.from(await img.arrayBuffer());
  const file = `${createHash('sha256').update(bytes).digest('hex')}.jpg`;
  writeFileSync(join(imagesDir, file), bytes);
  return file;
}

async function main(): Promise<void> {
  const table = readPacketPrintings();
  for (const e of table) {
    if (e.image && existsSync(join(imagesDir, e.image))) continue;
    e.image = await fetchPrinting(e);
    console.log(`fetched ${e.record.name} (${e.record.set} ${e.record.collector_number})`);
    await new Promise((r) => setTimeout(r, 100)); // Scryfall asks for 50-100 ms between requests
  }
  writeFileSync(tablePath, JSON.stringify(table, null, 1) + '\n');
  for (const e of table) checkImage(e.image!);
  const poolPath = join(root, 'src/cards/cards.json');
  const pool = preferPacketPrintings(JSON.parse(readFileSync(poolPath, 'utf8')) as CardPool, table);
  writeFileSync(poolPath, JSON.stringify(pool, null, 1) + '\n');
  pruneImages(pool);
  const others = Object.values(pool.cards).filter((c) => !c.token && !isAvatar(c));
  console.log(`${Object.keys(pool.cards).length} printings; ${others.length} non-token printings outside the Avatar sets`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
