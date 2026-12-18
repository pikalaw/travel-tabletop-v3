/**
 * The mana payment study (docs/mana-payment-study.md): both algorithms checked against brute force
 * that shares none of their shortcuts (no Hall counters, no matroid, every payment and every subset
 * of the hand tried with a plain matching). The measured comparison is scripts/mana-study.ts.
 */
import { describe, expect, it } from 'vitest';
import { solvePayment, type ManaSource } from '../src/engine/mana';
import { greedyPayment, handAwarePayment, needOf, preferenceOrder, type Score } from '../src/engine/mana-study';
import type { ManaSymbol } from '../src/engine/types';
import { compare, poolCase, stressCase, type StudyCase } from './mana-study-cases';

const KINDS = ['W', 'U', 'B', 'R', 'G', 'C'] as const;
const maskOf = (ks: readonly string[]) => ks.reduce((m, k) => m | (1 << KINDS.indexOf(k as never)), 0);

/** Whether these symbols and generic can be paid from these sources: try every assignment. */
function payable(symbols: number[], generic: number, masks: number[]): boolean {
  if (symbols.length + generic > masks.length) return false;
  const used = new Array<boolean>(masks.length).fill(false);
  const go = (k: number): boolean => k === symbols.length || masks.some((m, i) => !used[i] && (m & symbols[k]!) !== 0 && ((used[i] = true), go(k + 1) || ((used[i] = false), false)));
  return go(0);
}

const needs = (costs: ManaSymbol[][]) => costs.map(needOf).reduce((a, n) => ({ symbols: [...a.symbols, ...n.symbols], generic: a.generic + n.generic }), { symbols: [] as number[], generic: 0 });

/** Every valid payment of the case's spell: sets of exactly the right size that can pay it. */
function payments(c: StudyCase): number[][] {
  const need = needOf(c.cost), k = need.symbols.length + need.generic, out: number[][] = [];
  const masks = c.sources.map((s) => maskOf(s.makes));
  const go = (from: number, picked: number[]) => {
    if (picked.length === k) { if (payable(need.symbols, need.generic, picked.map((i) => masks[i]!))) out.push([...picked]); return; }
    for (let i = from; i < c.sources.length; i++) go(i + 1, [...picked, i]);
  };
  go(0, []);
  return out;
}

/** The hand-aware score of a payment, by brute force: every subset of the hand, matched outright. */
function bruteScore(c: StudyCase, payment: number[]): Score {
  const left = c.sources.map((s, i) => ({ s, i })).filter(({ i }) => !payment.includes(i)).map(({ s }) => maskOf(s.makes));
  let largest = 0, open = 1;
  for (let mask = 1; mask < 1 << c.hand.length; mask++) {
    const chosen = c.hand.filter((_, i) => mask & (1 << i));
    const n = needs(chosen);
    if (!payable(n.symbols, n.generic, left)) continue;
    if (chosen.length > largest) { largest = chosen.length; open = 1; } else if (chosen.length === largest) open++;
  }
  return { largest, open, creatures: payment.filter((i) => c.sources[i]!.creature).length };
}

/** The hand-aware rules in order, written out here so a change to the module can't change the test with it. */
const better = (a: Score, b: Score) => a.largest - b.largest || a.open - b.open || b.creatures - a.creatures;

const cases = (n: number, make: (seed: number) => StudyCase) => Array.from({ length: n }, (_, i) => make(1000 + i));
/** A case as a failure names it: the seed that makes it again, and its cost and sources. */
const named = (make: (seed: number) => StudyCase, k: number) => `${make.name} seed ${1000 + k}: ${JSON.stringify(make(1000 + k)).slice(0, 300)}`;

describe('mana payment study', () => {
  for (const [kind, make] of [['pool', poolCase], ['stress', stressCase]] as const) {
    it(`${kind}: the greedy is the best payment for its order of preference, never tapping a creature it needn't`, () => {
      for (const [k, c] of cases(400, make).entries()) {
        const all = payments(c);
        const got = greedyPayment(c.cost, c.sources);
        expect(!!got, `${named(make, k)}: payable`).toBe(all.length > 0);
        if (!got) continue;
        expect(all.some((p) => [...p].sort().join() === [...got].sort().join()), `${named(make, k)}: a valid payment`).toBe(true);
        const pos = new Map(preferenceOrder(c.sources).map((i, k) => [i, k]));
        const key = (p: number[]) => p.map((i) => pos.get(i)!).sort((a, b) => a - b);
        const mine = key(got);
        for (const p of all) {
          const theirs = key(p);
          const first = mine.findIndex((x, j) => x !== theirs[j]);
          expect(first === -1 || mine[first]! < theirs[first]!, `${named(make, k)}: no payment earlier in preference order than ${JSON.stringify(got)}, but ${JSON.stringify(p)} is`).toBe(true);
        }
        const creatures = (p: number[]) => p.filter((i) => c.sources[i]!.creature).length;
        expect(creatures(got), `${named(make, k)}: creatures tapped by ${JSON.stringify(got)}`).toBe(Math.min(...all.map(creatures)));
      }
    });

    it(`${kind}: the hand-aware payment scores best of all payments, by brute force`, () => {
      for (const [k, c] of cases(150, make).entries()) {
        const all = payments(c);
        const got = handAwarePayment(c.cost, c.sources, c.hand);
        expect(!!got, `${named(make, k)}: payable`).toBe(all.length > 0);
        if (!got) continue;
        expect(got.score, `${named(make, k)}: the score of ${JSON.stringify(got.payment)}`).toEqual(bruteScore(c, got.payment));
        const best = all.map((p) => bruteScore(c, p)).reduce((a, b) => (better(b, a) > 0 ? b : a));
        expect(better(got.score, best), `${named(make, k)}: ${JSON.stringify(got.score)} against the best ${JSON.stringify(best)}`).toBe(0);
      }
    });
  }

  it('the game\'s solver is the studied greedy: the same sources on every case', () => {
    for (const make of [poolCase, stressCase]) {
      for (const [k, c] of cases(2000, make).entries()) {
        const studied = greedyPayment(c.cost, c.sources);
        const game = solvePayment(c.cost, c.sources);
        expect(game?.sources.map((id) => c.sources.findIndex((s) => s.id === id)).sort((a, b) => a - b) ?? null, `${named(make, k)}: the game's solver against the studied greedy`).toEqual(studied ? [...studied].sort((a, b) => a - b) : null);
      }
    }
  });

  it('the comparison runs on every case, and the hand-aware payment never scores worse', () => {
    for (const make of [poolCase, stressCase]) {
      for (const [k, c] of cases(300, make).entries()) {
        const r = compare(c);
        if (!r) continue;
        expect(better(r.scores.handAware, r.scores.greedy), `${named(make, k)}: ${JSON.stringify(r.scores)}`).toBeGreaterThanOrEqual(0);
        expect(better(r.scores.handAware, r.scores.current), `${named(make, k)}: ${JSON.stringify(r.scores)}`).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('a small case: pays {U} with the only blue source, so the hand\'s {W}{B} spell stays affordable', () => {
    const sources: ManaSource[] = [{ id: 'a', makes: ['W'] }, { id: 'b', makes: ['W', 'U'] }, { id: 'c', makes: ['B'] }];
    const ok = handAwarePayment([{ kind: 'color', color: 'U' }], sources, [[{ kind: 'color', color: 'W' }, { kind: 'color', color: 'B' }]]);
    expect(ok!.payment).toEqual([1]);
    expect(ok!.score).toMatchObject({ largest: 1 });
  });
});
