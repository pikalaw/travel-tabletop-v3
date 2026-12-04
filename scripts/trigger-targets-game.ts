/**
 * Finds a reproducible random game that stops at Earth Kingdom Soldier's trigger ("a +1/+1 counter
 * on each of up to two target creatures you control") with at least three creatures to choose from,
 * for the browser test of a trigger's slot that takes more than one target (e2e/payment.spec.ts),
 * and writes it as a saved game. Re-run it if the engine changes so the saved choices no longer replay:
 *   npx vite-node scripts/trigger-targets-game.ts
 */
import { writeFileSync } from 'node:fs';
import { gameSetup } from '../src/cards/setup';
import { triggerTargetOptions } from '../src/engine/engine';
import { current, newGame } from '../src/host/controller';
import { playOut } from '../tests/random-player';

const OUT = 'e2e/trigger-targets-game.json';
const packets = { p1: ['js-earth-kingdom-1', 'js-earth-kingdom-2', 'bb-earthbending'], p2: ['bb-waterbending', 'bb-allies', 'bb-spells'] };

for (let seed = 1; seed < 600; seed++) {
  const setup = gameSetup({ p1: { name: 'Lawrence', packets: packets.p1 }, p2: { name: 'Claire', packets: packets.p2 } }, 'p1');
  let g = newGame(setup, seed);
  for (let i = 0; i < 1500 && !current(g).result; i++) {
    const s = current(g);
    const d = s.decision;
    if (d?.kind === 'triggerTargets' && s.pendingTriggers[d.trigger]!.sourceName === 'Earth Kingdom Soldier' && (triggerTargetOptions(s)[0]?.legal.length ?? 0) >= 3) {
      const spec = { id: 'trigger-targets', names: { p1: 'Lawrence', p2: 'Claire' }, packets, first: 'p1', seed };
      writeFileSync(OUT, JSON.stringify({ spec, choices: g.record.choices, player: d.player }) + '\n');
      console.log(`seed ${seed}, turn ${s.turn}: ${d.player} chooses up to two of ${triggerTargetOptions(s)[0]!.legal.length} creatures`);
      process.exit(0);
    }
    try { g = playOut(g, 1); } catch { break; }
  }
}
console.log('no Earth Kingdom Soldier trigger found');
