/**
 * The measurements for docs/mana-payment-study.md: both payment algorithms on the same random
 * cases, how often they agree, and how much work each does. Same seeds, same numbers:
 *   npx vite-node scripts/mana-study.ts
 */
import { performance } from 'node:perf_hooks';
import { greedyPayment, handAwarePayment, type Score } from '../src/engine/mana-study';
import { compare, lateCase, poolCase, stressCase, type Compared, type StudyCase } from '../tests/mana-study-cases';

const N = 20000;
const better = (a: Score, b: Score) => a.largest - b.largest || a.open - b.open || b.creatures - a.creatures;
const pct = (n: number, d: number) => `${((100 * n) / d).toFixed(1)}%`;
const quantile = (xs: number[], q: number) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]!; };

function timeEach(cs: StudyCase[], run: (c: StudyCase) => void): number {
  const t0 = performance.now();
  for (const c of cs) run(c);
  return ((performance.now() - t0) * 1000) / cs.length; // microseconds per call
}

for (const [kind, make, count] of [['pool', poolCase, N], ['stress', stressCase, N], ['late', lateCase, 2000]] as const) {
  const cs = Array.from({ length: count }, (_, i) => make(1 + i));
  const rs = cs.map(compare).filter((r): r is Compared => r !== null);
  const n = rs.length;
  const worse = (r: Compared) => better(r.scores.handAware, r.scores.greedy);
  const lostSpells = rs.filter((r) => r.scores.handAware.largest > r.scores.greedy.largest);
  const choice = rs.filter((r) => r.sizes.sources > r.sizes.symbols); // more than one way to pay at all
  const line = (label: string, xs: number[]) => `| ${label} | ${(xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(0)} | ${quantile(xs, 0.5)} | ${quantile(xs, 0.95)} | ${Math.max(...xs)} |`;
  const payableCases = cs.filter((_, i) => compare(cs[i]!) !== null);
  // Warm up, then time each algorithm alone on the payable cases.
  timeEach(payableCases.slice(0, 500), (c) => greedyPayment(c.cost, c.sources));
  timeEach(payableCases.slice(0, 500), (c) => handAwarePayment(c.cost, c.sources, c.hand));
  const tg = timeEach(payableCases, (c) => greedyPayment(c.cost, c.sources));
  const th = timeEach(payableCases, (c) => handAwarePayment(c.cost, c.sources, c.hand));
  let slowest = 0;
  for (const c of payableCases) { const t0 = performance.now(); handAwarePayment(c.cost, c.sources, c.hand); slowest = Math.max(slowest, performance.now() - t0); }
  console.log(`\n## ${kind}: ${count} cases, ${n} payable, ${choice.length} with a choice of sources\n`);
  console.log('| Measure | Cases | Share of payable |');
  console.log('|---|---|---|');
  console.log(`| Greedy and hand-aware tap the same sources | ${rs.filter((r) => r.same.greedyHandAware).length} | ${pct(rs.filter((r) => r.same.greedyHandAware).length, n)} |`);
  console.log(`| ... or the same kinds of sources | ${rs.filter((r) => r.same.greedyHandAwareKinds).length} | ${pct(rs.filter((r) => r.same.greedyHandAwareKinds).length, n)} |`);
  console.log(`| Same score (equally good by the hand-aware rules) | ${rs.filter((r) => worse(r) === 0).length} | ${pct(rs.filter((r) => worse(r) === 0).length, n)} |`);
  console.log(`| Greedy leaves fewer hand spells affordable | ${lostSpells.length} | ${pct(lostSpells.length, n)} |`);
  console.log(`| ... by more than one spell | ${lostSpells.filter((r) => r.scores.handAware.largest - r.scores.greedy.largest > 1).length} | ${pct(lostSpells.filter((r) => r.scores.handAware.largest - r.scores.greedy.largest > 1).length, n)} |`);
  console.log(`| Greedy keeps as many spells but fewer sets open | ${rs.filter((r) => r.scores.handAware.largest === r.scores.greedy.largest && r.scores.handAware.open > r.scores.greedy.open).length} | ${pct(rs.filter((r) => r.scores.handAware.largest === r.scores.greedy.largest && r.scores.handAware.open > r.scores.greedy.open).length, n)} |`);
  console.log(`| Hand-aware taps more creatures than greedy (the price of keeping spells) | ${rs.filter((r) => r.scores.handAware.creatures > r.scores.greedy.creatures).length} | ${pct(rs.filter((r) => r.scores.handAware.creatures > r.scores.greedy.creatures).length, n)} |`);
  console.log(`| Current solver taps more creatures than greedy | ${rs.filter((r) => r.scores.current.creatures > r.scores.greedy.creatures).length} | ${pct(rs.filter((r) => r.scores.current.creatures > r.scores.greedy.creatures).length, n)} |`);
  console.log(`| Current solver leaves fewer hand spells affordable than greedy | ${rs.filter((r) => r.scores.current.largest < r.scores.greedy.largest).length} | ${pct(rs.filter((r) => r.scores.current.largest < r.scores.greedy.largest).length, n)} |`);
  console.log(`\nWork per payment (operations: matching edge tests, Hall counter additions and comparisons):\n`);
  console.log('| Algorithm | Mean | Median | 95th percentile | Max |');
  console.log('|---|---|---|---|---|');
  console.log(line('Greedy', rs.map((r) => r.ops.greedy)));
  console.log(line('Hand-aware', rs.map((r) => r.ops.handAware)));
  console.log(`\nTime per payment on this machine (Node, payable cases): greedy ${tg.toFixed(1)} µs, hand-aware ${th.toFixed(1)} µs (slowest single payment ${slowest.toFixed(1)} ms).`);
  console.log(`Sizes: sources ${Math.min(...rs.map((r) => r.sizes.sources))}–${Math.max(...rs.map((r) => r.sizes.sources))}, mana in the spell ${Math.min(...rs.map((r) => r.sizes.symbols))}–${Math.max(...rs.map((r) => r.sizes.symbols))}, other hand spells ${Math.min(...rs.map((r) => r.sizes.hand))}–${Math.max(...rs.map((r) => r.sizes.hand))}.`);
}
