/**
 * Finds a reproducible random game that stops at a pick from a library with copies of a card among
 * the cards listed, for the browser test of a prompt's cards (e2e/piles.spec.ts), and writes it as a
 * saved game. Re-run it if the engine changes so the saved choices no longer replay:
 *   npx vite-node scripts/library-pick-game.ts
 */
import { writeFileSync } from 'node:fs';
import { gameSetup } from '../src/cards/setup';
import { pool } from '../src/cards/pool';
import { current, newGame } from '../src/host/controller';
import { playOut } from '../tests/random-player';

const ids = pool.packets.map((p) => p.id);
const OUT = 'e2e/library-pick-game.json';

for (let seed = 1; seed < 600; seed++) {
  const pick = (k: number) => [0, 1, 2].map((i) => ids[(seed * 5 + k * 3 + i * 13) % ids.length]!);
  const packets = { p1: pick(0), p2: pick(1) };
  const setup = gameSetup({ p1: { name: 'Lawrence', packets: packets.p1 }, p2: { name: 'Claire', packets: packets.p2 } }, 'p1');
  let g = newGame(setup, seed);
  for (let i = 0; i < 1500 && !current(g).result; i++) {
    const s = current(g);
    const d = s.decision;
    if (d?.kind === 'pick' && d.from.length >= 8 && d.from.every((id) => s.objects[id]!.zone === `${d.player}.library`)) {
      const cards = d.from.map((id) => s.objects[id]!.card);
      if (new Set(cards).size < cards.length) {
        const spec = { id: 'library-pick', names: { p1: 'Lawrence', p2: 'Claire' }, packets, first: 'p1', seed };
        writeFileSync(OUT, JSON.stringify({ spec, choices: g.record.choices, player: d.player, text: d.text }) + '\n');
        console.log(`seed ${seed}: ${d.player} picks from ${d.from.length} library cards (${new Set(cards).size} different): ${d.text}`);
        process.exit(0);
      }
    }
    try { g = playOut(g, 1); } catch { break; }
  }
}
console.log('no library pick found');
