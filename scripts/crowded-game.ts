/**
 * Finds a reproducible random game whose battlefield gets crowded, for the browser test of crowded
 * rows and heaps (e2e/crowded.spec.ts), and writes it as a saved game. Re-run it if the engine
 * changes so the saved choices no longer replay:
 *   npx vite-node scripts/crowded-game.ts
 */
import { writeFileSync } from 'node:fs';
import { gameSetup } from '../src/cards/setup';
import { pool } from '../src/cards/pool';
import { current, newGame, type Game } from '../src/host/controller';
import { battlefieldRow, heaps } from '../src/ui/model';
import { playOut } from '../tests/random-player';
import type { PlayerId } from '../src/engine/types';

const ids = pool.packets.map((p) => p.id);
const OUT = 'e2e/crowded-game.json';

function crowded(g: Game): PlayerId | null {
  const s = current(g);
  if (s.result || s.decision?.kind !== 'priority' || s.decision.player !== s.active || s.zones.stack.length) return null;
  for (const p of ['p1', 'p2'] as const) {
    const row = battlefieldRow(s, p);
    const piles = heaps(s, row);
    if (row.length >= 9 && piles.some((h) => h.ids.length >= 3)) return p;
  }
  return null;
}

for (let seed = 1; seed < 400; seed++) {
  const pick = (k: number) => [0, 1, 2].map((i) => ids[(seed * 7 + k * 3 + i * 11) % ids.length]!);
  const packets = { p1: pick(0), p2: pick(1) };
  const setup = gameSetup({ p1: { name: 'Lawrence', packets: packets.p1 }, p2: { name: 'Claire', packets: packets.p2 } }, 'p1');
  let g = newGame(setup, seed);
  for (let i = 0; i < 1500 && !current(g).result; i++) {
    try { g = playOut(g, 1); } catch { break; }
    const p = crowded(g);
    if (!p) continue;
    const spec = { id: 'crowded', names: { p1: 'Lawrence', p2: 'Claire' }, packets, first: 'p1', seed };
    writeFileSync(OUT, JSON.stringify({ spec, choices: g.record.choices, facing: current(g).decision!.player, crowded: p }) + '\n');
    console.log(`seed ${seed}: ${p}'s row has ${battlefieldRow(current(g), p).length} permanents after ${g.record.choices.length} choices`);
    process.exit(0);
  }
}
console.log('no crowded game found');
