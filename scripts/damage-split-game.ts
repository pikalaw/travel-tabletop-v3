/**
 * Finds a reproducible random game that stops where Lawrence divides an attacker's damage among two
 * or more blockers, for the browser test of the lines, "needs N" and scrolling
 * during the split (e2e/game.spec.ts), and writes it as a saved game. Re-run it if the engine changes
 * so the saved choices no longer replay:
 *   npx vite-node scripts/damage-split-game.ts
 */
import { writeFileSync } from 'node:fs';
import { gameSetup } from '../src/cards/setup';
import { characteristics } from '../src/engine/engine';
import { current, newGame } from '../src/host/controller';
import { playOut } from '../tests/random-player';

const OUT = 'e2e/damage-split-game.json';
const packets = { p1: ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial'], p2: ['bb-waterbending', 'bb-allies', 'bb-spells'] };

for (let seed = 1; seed < 600; seed++) {
  const setup = gameSetup({ p1: { name: 'Lawrence', packets: packets.p1 }, p2: { name: 'Claire', packets: packets.p2 } }, 'p1');
  let g = newGame(setup, seed);
  for (let i = 0; i < 2000 && !current(g).result; i++) {
    const s = current(g);
    const d = s.decision;
    if (d?.kind === 'damage' && d.player === 'p1' && d.blockers.length >= 2) {
      const spec = { id: 'damage-split', names: { p1: 'Lawrence', p2: 'Claire' }, packets, first: 'p1', seed };
      writeFileSync(OUT, JSON.stringify({ spec, choices: g.record.choices, player: d.player }) + '\n');
      console.log(`seed ${seed}, turn ${s.turn}: ${characteristics(s, s.objects[d.attacker]!).name} divides among ${d.blockers.length} blockers`);
      process.exit(0);
    }
    try { g = playOut(g, 1); } catch { break; }
  }
}
console.log('no damage split found');
