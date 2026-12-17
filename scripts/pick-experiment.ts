/**
 * The packet-pick experiment (docs/context-engineering.md, experiment 4): does showing each packet
 * as the packet guide describes it (prompt v10) change Claude's picks against the counted one-line
 * profiles (v9)? Each persona picks `repeats` times under each prompt, with the same history, and
 * every pick is scored from the guide's counts:
 * - taste: how many of its 3 packets the persona's own pick text names (personas that name packets);
 * - colours of the deck, its flyers + reach, removal and tempo;
 * - whether it took both Gliding packets (the pick Lawrence found unbeatable).
 *
 *   npx vite-node scripts/pick-experiment.ts --personas expert,teacher,toph --prompts v9,v10 --repeats 3 --budget 6
 *   npx vite-node scripts/pick-experiment.ts --standin        (a dry run: no API, no key)
 *
 * The history is docs/claude-runs/pick-history-2026-12-04.json (three of Lawrence's games), or --history <file>.
 * Writes docs/claude-runs/<run>.jsonl and prints a summary. The key comes from ANTHROPIC_API_KEY or
 * .claude-key (git-ignored) and is never printed.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { guideRows } from '../src/cards/guide-pages';
import { pool } from '../src/cards/pool';
import { call, Meter } from '../src/host/ai/claude/client';
import { pickPackets, type PastGame, type PickTexts } from '../src/host/ai/packets';
import { persona as personaById } from '../src/host/ai/personas';
import * as v9 from '../src/host/ai/claude/prompts/v9';
import * as v10 from '../src/host/ai/claude/prompts/v10';
import { claudeBrain, type Call } from '../src/host/ai/claude/brain';
import { standIn } from '../src/host/ai/claude/standin';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TEXTS: Record<string, PickTexts> = { v9: v9.PICK, v10: v10.PICK };
const ROWS = new Map(guideRows(pool).map((r) => [r.id, r]));

function args(): Record<string, string | true> {
  const out: Record<string, string | true> = {};
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i++) {
    if (!a[i]!.startsWith('--')) continue;
    const next = a[i + 1];
    out[a[i]!.slice(2)] = next && !next.startsWith('--') ? (i++, next) : true;
  }
  return out;
}

function key(): string {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY;
  const f = join(root, '.claude-key');
  if (existsSync(f)) return readFileSync(f, 'utf8').trim();
  throw new Error('No key: set ANTHROPIC_API_KEY or write it to .claude-key (git-ignored), or run with --standin');
}

/** A packet's name without its number: "Gliding (1)" → "Gliding". */
const base = (id: string) => ROWS.get(id)!.name.replace(/ \(\d\)$/, '');

/** How many of the packets the persona's pick text names; null when it names none at all. */
function taste(pickText: string, packets: string[]): number | null {
  const named = [...new Set([...ROWS.keys()].map(base))].filter((n) => new RegExp(`\\b${n.replace(/[()]/g, '\\$&')}\\b`).test(pickText));
  if (!named.length) return null;
  return packets.filter((id) => named.includes(base(id))).length;
}

function score(packets: string[]) {
  const rows = packets.map((id) => ROWS.get(id)!);
  return {
    colours: [...new Set(rows.flatMap((r) => [...r.colors]))].join(''),
    antiAir: rows.reduce((n, r) => n + r.flyers + r.reach, 0),
    removal: rows.reduce((n, r) => n + r.removal, 0),
    tempo: rows.reduce((n, r) => n + r.tempo, 0),
    bothGliding: packets.includes('js-gliding-1') && packets.includes('js-gliding-2'),
  };
}

async function main() {
  const a = args();
  const personas = String(a.personas ?? 'expert,teacher,azula,toph,zuko,bumi,wan-shi-tong,aang').split(',');
  const prompts = String(a.prompts ?? 'v9,v10').split(',');
  const repeats = Number(a.repeats ?? 3);
  const dry = a.standin === true;
  const meter = new Meter(Number(a.budget ?? 6));
  const history = JSON.parse(readFileSync(String(a.history ?? join(root, 'docs/claude-runs/pick-history-2026-12-04.json')), 'utf8')) as PastGame[];
  const send: Call = dry ? standIn({ seed: 1 }) : (body) => call(body, { key: key(), meter });
  const run = `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-picks-${prompts.join('-')}${dry ? '-standin' : ''}`;
  const lines: string[] = [];
  console.log(`Run ${run}: ${personas.length} personas × ${prompts.join(', ')} × ${repeats}, budget $${meter.budget}`);
  for (const id of personas) {
    const persona = personaById(id);
    for (const v of prompts) {
      for (let r = 0; r < repeats; r++) {
        if (meter.left < 0.15) { console.log('Budget reached: stopping.'); break; }
        const pick = await pickPackets(persona, claudeBrain({ call: send, pick: TEXTS[v]! }), r + 1, history);
        const s = score(pick.packets);
        const row = { persona: id, prompt: v, repeat: r, packets: pick.packets, play: pick.play, how: pick.how, taste: taste(persona.pick, pick.packets), ...s, reasoning: pick.reasoning ?? '', cost: pick.cost };
        lines.push(JSON.stringify(row));
        console.log(`${id.padEnd(13)} ${v.padEnd(4)} ${pick.packets.map((p) => ROWS.get(p)!.name).join(' + ').padEnd(52)} ${s.colours.padEnd(5)} air ${String(s.antiAir).padStart(2)} rem ${String(s.removal).padStart(2)} tempo ${s.tempo} taste ${row.taste ?? '-'}${s.bothGliding ? ' BOTH-GLIDING' : ''}`);
      }
    }
  }
  writeFileSync(join(root, `docs/claude-runs/${run}.jsonl`), lines.join('\n') + '\n');
  console.log(`\nSpent $${meter.spent.toFixed(3)} in ${meter.calls} calls. Picks in docs/claude-runs/${run}.jsonl`);
}

void main();
