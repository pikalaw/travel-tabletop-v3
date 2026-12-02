/**
 * From Lawrence's airbended game (e2e/airbended-game.json), plays on at random until Lawrence is
 * asked something other than priority while his airbended Zhao is still castable from exile, for the
 * browser test that Cast shows greyed with the reason then (e2e/piles.spec.ts). Re-run it if the
 * engine changes so the saved choices no longer replay:
 *   npx vite-node scripts/airbended-question-game.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { gameSetup } from '../src/cards/setup';
import { current, restore } from '../src/host/controller';
import { cardLinks } from '../src/engine/engine';
import { playOut } from '../tests/random-player';

const saved = JSON.parse(readFileSync('e2e/airbended-game.json', 'utf8'));
const spec = saved.spec;
const setup = gameSetup({ p1: { name: spec.names.p1, packets: spec.packets.p1 }, p2: { name: spec.names.p2, packets: spec.packets.p2 } }, spec.first);
const start = restore({ setup, seed: spec.seed, choices: saved.choices });
const zhaoCastable = (s: ReturnType<typeof current>) => s.zones['p1.exile'].some((id) => cardLinks(s, id).some((l) => l.kind === 'castable' && l.player === 'p1'));
for (let tries = 0; tries < 200; tries++) {
  let g = start;
  for (let i = 0; i < 300 && !current(g).result; i++) {
    try { g = playOut(g, 1); } catch { break; }
    const s = current(g);
    if (s.decision && s.decision.player === 'p1' && s.decision.kind !== 'priority' && s.decision.kind !== 'mulligan' && zhaoCastable(s)) {
      writeFileSync('e2e/airbended-question-game.json', JSON.stringify({ spec: { ...spec, id: 'airbended-question' }, choices: g.record.choices }) + '\n');
      console.log(`after ${g.record.choices.length} choices: Lawrence is asked ${s.decision.kind}, turn ${s.turn}`);
      process.exit(0);
    }
    if (!zhaoCastable(s)) break;
  }
}
console.log('none found');
