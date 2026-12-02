/**
 * Two ways to choose which sources pay a spell, side by side for the study in
 * docs/mana-payment-study.md. The game pays with the first (`solvePayment` in mana.ts is the same
 * algorithm, without the counters; tests/mana-study.test.ts checks they agree).
 *
 * - `greedyPayment`: the matroid greedy. Sources in a fixed order of preference; keep each one
 *   that still fits a valid payment. Optimal for that order (Rado–Edmonds), blind to the hand.
 * - `handAwarePayment`: every payment of the spell, scored by what it leaves for the rest of the
 *   hand: the largest affordable set of the other spells, then how many such sets stay open, then
 *   the fewest creatures tapped, then the earliest sources.
 *
 * Both count their work in `Ops` (one unit: an edge test in a matching, or one Hall counter added
 * or compared), so the study can compare them by work done, not only by time.
 */
import type { Color, ManaSymbol } from './types';
import { COLORS } from './types';
import type { ManaSource } from './mana';

/** The kinds of mana, as bits: W U B R G C. */
const KINDS = [...COLORS, 'C'] as const;
const bit = (k: Color | 'C') => 1 << KINDS.indexOf(k);
const maskOf = (ks: readonly (Color | 'C')[]) => ks.reduce((m, k) => m | bit(k), 0);
/** Every non-empty set of kinds: 63 masks. */
const UNIONS = Array.from({ length: 63 }, (_, i) => i + 1);

export interface Ops { n: number }

/** A cost as the solver sees it: one mask per coloured, hybrid or colourless symbol, and a generic count. */
export interface Need { symbols: number[]; generic: number }

export function needOf(cost: readonly ManaSymbol[]): Need {
  const symbols: number[] = [];
  let generic = 0;
  for (const s of cost) {
    if (s.kind === 'color') symbols.push(bit(s.color));
    else if (s.kind === 'hybrid') symbols.push(maskOf(s.colors));
    else if (s.kind === 'colorless') symbols.push(bit('C'));
    else if (s.kind === 'generic') generic += s.amount;
  }
  return { symbols, generic };
}

/** The size of a maximum matching of `symbols` into `sources` (Kuhn's augmenting paths). */
function matchingSize(symbols: readonly number[], sources: readonly number[], ops: Ops): number {
  const matchOf = new Array<number>(sources.length).fill(-1);
  const augment = (need: number, seen: boolean[]): boolean => {
    for (let src = 0; src < sources.length; src++) {
      ops.n++;
      if (seen[src] || !(sources[src]! & symbols[need]!)) continue;
      seen[src] = true;
      if (matchOf[src] === -1 || augment(matchOf[src]!, seen)) { matchOf[src] = need; return true; }
    }
    return false;
  };
  let size = 0;
  for (let need = 0; need < symbols.length; need++) if (augment(need, new Array<boolean>(sources.length).fill(false))) size++;
  return size;
}

/** The order of preference both algorithms break ties by: floating, then not a creature, then fewer kinds, then given order. */
export function preferenceOrder(sources: readonly ManaSource[]): number[] {
  return sources.map((s, i) => ({ s, i }))
    .sort((a, b) => Number(!!b.s.floating) - Number(!!a.s.floating) || Number(!!a.s.creature) - Number(!!b.s.creature)
      || a.s.makes.length - b.s.makes.length || a.i - b.i)
    .map((x) => x.i);
}

/**
 * The matroid greedy. Valid payments are the sets of exactly |symbols| + generic sources that
 * contain a matching of every symbol: the bases of an elongation of a transversal matroid. Going
 * through the sources in preference order and keeping each one with which the kept set can still
 * become such a set (its matching deficit stays within the generic slots) gives the best basis
 * for that order. Returns source indexes, or null when the cost can't be paid.
 */
export function greedyPayment(cost: readonly ManaSymbol[], sources: readonly ManaSource[], ops: Ops = { n: 0 }): number[] | null {
  const need = needOf(cost);
  const masks = sources.map((s) => maskOf(s.makes));
  const total = need.symbols.length + need.generic;
  if (matchingSize(need.symbols, masks, ops) < need.symbols.length || sources.length < total) return null;
  const kept: number[] = [];
  let rank = 0;
  for (const i of preferenceOrder(sources)) {
    if (kept.length === total) break;
    const trial = [...kept, i];
    const r = matchingSize(need.symbols, trial.map((j) => masks[j]!), ops);
    // Kept sources not matched to a symbol pay generic: at most `generic` of them.
    if (trial.length - r <= need.generic) { kept.push(i); rank = r; }
  }
  return rank === need.symbols.length && kept.length === total ? kept : null;
}

/**
 * Hall's condition with five colours and colourless (technical note in the study doc): `symbols`
 * plus `generic` can be paid from sources with these masks exactly when, for every non-empty set
 * U of kinds, the symbols that allow only kinds in U are no more than the sources making a kind in
 * U; and all symbols plus generic are no more than all sources.
 */
export interface Profile { within: number[]; total: number }

/** A cost's Hall profile: for each of the 63 unions, how many of its symbols allow only kinds in it. */
export function profileOf(need: Need, ops: Ops): Profile {
  const within = new Array<number>(64).fill(0);
  for (const u of UNIONS) for (const s of need.symbols) { ops.n++; if ((s & ~u) === 0) within[u]!++; }
  return { within, total: need.symbols.length + need.generic };
}

/** Sources' capacities: for each union, how many make some kind in it. */
export function capacityOf(masks: readonly number[], ops: Ops): Profile {
  const within = new Array<number>(64).fill(0);
  for (const u of UNIONS) for (const m of masks) { ops.n++; if (m & u) within[u]!++; }
  return { within, total: masks.length };
}

function fits(p: Profile, cap: Profile, ops: Ops): boolean {
  ops.n++;
  if (p.total > cap.total) return false;
  for (const u of UNIONS) { ops.n++; if (p.within[u]! > cap.within[u]!) return false; }
  return true;
}

function add(a: Profile, b: Profile, ops: Ops): Profile {
  ops.n += 64;
  return { within: a.within.map((x, i) => x + b.within[i]!), total: a.total + b.total };
}

/** A payment's score for the hand-aware rules, compared in order. */
export interface Score {
  /** The largest number of the other hand spells still affordable together. */
  largest: number;
  /** How many sets of that size are affordable. */
  open: number;
  /** Creatures tapped by the payment. */
  creatures: number;
}

/** The score of the lands left after paying, against the other spells of the hand. */
export function scoreLeft(left: readonly number[], hand: readonly Profile[], creatures: number, ops: Ops): Score {
  const cap = capacityOf(left, ops);
  // Every subset of the hand by its lowest member: sum[mask] = sum[mask without it] + that spell.
  const sums: (Profile | null)[] = new Array(1 << hand.length).fill(null);
  sums[0] = { within: new Array<number>(64).fill(0), total: 0 };
  let largest = 0, open = 1;
  for (let mask = 1; mask < 1 << hand.length; mask++) {
    const low = mask & -mask;
    const rest = sums[mask ^ low];
    if (!rest) continue; // a superset of a set that doesn't fit doesn't fit either
    const sum = add(rest, hand[31 - Math.clz32(low)]!, ops);
    if (!fits(sum, cap, ops)) continue;
    sums[mask] = sum;
    const size = popcount(mask);
    if (size > largest) { largest = size; open = 1; } else if (size === largest) open++;
  }
  return { largest, open, creatures };
}

const popcount = (m: number) => { let c = 0; for (; m; m &= m - 1) c++; return c; };

export const better = (a: Score, b: Score) => a.largest - b.largest || a.open - b.open || b.creatures - a.creatures;

/**
 * The hand-aware payment: of every set of sources that pays `cost`, the one whose leftovers score
 * best against `hand` (the other spells), ties to the set earliest in preference order. Payments
 * that leave the same kinds of sources behind score alike, so each is scored once.
 */
export function handAwarePayment(cost: readonly ManaSymbol[], sources: readonly ManaSource[], hand: readonly (readonly ManaSymbol[])[], ops: Ops = { n: 0 }): { payment: number[]; score: Score } | null {
  const need = needOf(cost);
  const masks = sources.map((s) => maskOf(s.makes));
  const k = need.symbols.length + need.generic;
  const order = preferenceOrder(sources);
  const own = profileOf(need, ops);
  const profiles = hand.map((c) => profileOf(needOf(c), ops));
  const scored = new Map<string, Score>();
  let best: { payment: number[]; score: Score } | null = null;
  const choose = (from: number, picked: number[]) => {
    if (picked.length === k) {
      if (!fits(own, capacityOf(picked.map((i) => masks[i]!), ops), ops)) return;
      const left = order.filter((i) => !picked.includes(i));
      // What's left, as kinds: the same leftovers score the same.
      const key = left.map((i) => `${masks[i]}${sources[i]!.creature ? 'c' : ''}`).sort().join(',');
      const creatures = picked.filter((i) => sources[i]!.creature).length;
      const cached = scored.get(key);
      const score = cached ?? scoreLeft(left.map((i) => masks[i]!), profiles, creatures, ops);
      if (!cached) scored.set(key, score);
      if (!best || better(score, best.score) > 0) best = { payment: [...picked], score };
      return;
    }
    for (let j = from; j < order.length; j++) { picked.push(order[j]!); choose(j + 1, picked); picked.pop(); }
  };
  choose(0, []);
  return best;
}
