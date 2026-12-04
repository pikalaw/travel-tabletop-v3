/**
 * Mana costs and the payment solver (technical design, "The mana payment solver"). Paying a cost
 * is a bipartite matching: each coloured or hybrid symbol needs one source that can make one of its
 * colours, and the generic part takes any sources left. A maximum matching (augmenting paths)
 * decides whether the cost can be paid at all; the matroid greedy over an order of preference
 * decides which sources pay.
 */
import type { Color, ManaSymbol } from './types';
import { COLORS } from './types';

const isColor = (s: string): s is Color => (COLORS as readonly string[]).includes(s);

/** Parses Scryfall notation such as "{2}{W/U}{R}". */
export function parseCost(text: string): ManaSymbol[] {
  const out: ManaSymbol[] = [];
  for (const [, sym] of text.matchAll(/\{([^}]+)\}/g)) {
    const s = sym!;
    if (/^\d+$/.test(s)) out.push({ kind: 'generic', amount: Number(s) });
    else if (s === 'X') out.push({ kind: 'x' });
    else if (s === 'C') out.push({ kind: 'colorless' });
    else if (isColor(s)) out.push({ kind: 'color', color: s });
    else {
      const [a, b] = s.split('/');
      if (a && b && isColor(a) && isColor(b)) out.push({ kind: 'hybrid', colors: [a, b] });
      else throw new Error(`unsupported mana symbol {${s}}`);
    }
  }
  return out;
}

export function manaValue(cost: readonly ManaSymbol[]): number {
  return cost.reduce((n, s) => n + (s.kind === 'generic' ? s.amount : s.kind === 'x' ? 0 : 1), 0);
}

/** Something that can make one mana: an untapped land, or a unit of floating mana. */
export interface ManaSource {
  id: string;
  /** The kinds of mana it can make; C is colourless. */
  makes: readonly (Color | 'C')[];
  /** Floating mana is spent before anything is tapped. */
  floating?: boolean;
  /** Pays only generic mana: an artifact or creature tapped for a waterbend cost. Used last. */
  genericOnly?: boolean;
  /** A creature that makes mana (a mana creature, an earthbent land): tapped only after the plain sources, so it can still attack and block. */
  creature?: boolean;
  /** A permanent the spell or ability being paid for targets (an earthbend's land): tapped after the other plain sources, before creatures. */
  targeted?: boolean;
}

/** Which source pays which symbol: indexes into the cost's non-generic symbols, then generic. */
export interface Payment { sources: string[] }

/**
 * Finds a way to pay `cost` from `sources`, or null when there is none. X is paid as 0.
 *
 * The matroid greedy (docs/mana-payment-study.md, "Algorithm A"): the sets of sources that can be
 * matched to the coloured symbols form a transversal matroid, and a valid payment is a set of exactly
 * symbols + generic sources containing a matching of every symbol, a basis of its elongation. Going
 * through the sources in order of preference and keeping each one with which the kept set's matching
 * deficit stays within the generic slots gives the best payment for that order (Rado–Edmonds): none
 * is earlier in it. The order: floating mana, then mana sources before generic-only ones, then
 * sources that aren't creatures (keeping creatures, earthbent lands among them, free to attack and
 * block), with the permanents the spell or ability targets after the other plain sources (so the land
 * an earthbend makes a creature with haste isn't tapped to pay for it), then sources that make fewer kinds of mana (so flexible ones stay untapped), then the
 * given order, which makes the result deterministic.
 */
/** How much a source should be kept untapped: plain, targeted by what is being paid for, a creature. */
const reserve = (s: ManaSource) => (s.creature ? 2 : s.targeted ? 1 : 0);

export function solvePayment(cost: readonly ManaSymbol[], sources: readonly ManaSource[]): Payment | null {
  const order = sources
    .map((s, i) => ({ s, i }))
    .sort((a, b) => Number(!!b.s.floating) - Number(!!a.s.floating) || Number(!!a.s.genericOnly) - Number(!!b.s.genericOnly)
      || reserve(a.s) - reserve(b.s) || a.s.makes.length - b.s.makes.length || a.i - b.i)
    .map((x) => x.s);
  const needs = needsOf(cost);
  const generic = genericOf(cost);
  const total = needs.length + generic;
  if (total > order.length || matched(needs, order) < needs.length) return null;
  const kept: ManaSource[] = [];
  for (const src of order) {
    if (kept.length === total) break;
    const trial = [...kept, src];
    // Kept sources not matched to a symbol pay generic: at most `generic` of them.
    if (trial.length - matched(needs, trial) <= generic) kept.push(src);
  }
  return kept.length === total ? { sources: kept.map((s) => s.id) } : null;
}

/** How many of `needs` a maximum matching into `sources` covers (Kuhn's augmenting paths). */
function matched(needs: readonly (readonly (Color | 'C')[])[], sources: readonly ManaSource[]): number {
  const matchOf = new Array<number>(sources.length).fill(-1);
  const can = (src: number, need: number) => !sources[src]!.genericOnly && needs[need]!.some((m) => sources[src]!.makes.includes(m));
  const augment = (need: number, seen: boolean[]): boolean => {
    for (let src = 0; src < sources.length; src++) {
      if (seen[src] || !can(src, need)) continue;
      seen[src] = true;
      if (matchOf[src] === -1 || augment(matchOf[src]!, seen)) { matchOf[src] = need; return true; }
    }
    return false;
  };
  let n = 0;
  for (let need = 0; need < needs.length; need++) if (augment(need, new Array<boolean>(sources.length).fill(false))) n++;
  return n;
}

/** Needs as the solver sees them: one list of acceptable kinds per coloured, hybrid or colourless symbol. */
const needsOf = (cost: readonly ManaSymbol[]) => cost.flatMap((sym): (readonly (Color | 'C')[])[] =>
  sym.kind === 'color' ? [[sym.color]] : sym.kind === 'hybrid' ? [sym.colors] : sym.kind === 'colorless' ? [['C']] : []);
const genericOf = (cost: readonly ManaSymbol[]) => cost.reduce((n, s) => n + (s.kind === 'generic' ? s.amount : 0), 0);

/** Whether exactly these sources pay `cost`: one per symbol and generic, every symbol matched. */
export function paysExactly(cost: readonly ManaSymbol[], sources: readonly ManaSource[]): boolean {
  const needs = needsOf(cost);
  return sources.length === needs.length + genericOf(cost) && matched(needs, sources) === needs.length;
}

/**
 * How far these sources go towards `cost`, for the payment panel: which coloured symbols (by index
 * among them) a maximum matching covers, how much of the generic part the rest covers, and how many
 * sources are left over.
 */
export function coverage(cost: readonly ManaSymbol[], sources: readonly ManaSource[]): { symbols: boolean[]; generic: number; extra: number } {
  const needs = needsOf(cost);
  const matchOf = new Array<number>(sources.length).fill(-1);
  const can = (src: number, need: number) => !sources[src]!.genericOnly && needs[need]!.some((m) => sources[src]!.makes.includes(m));
  const augment = (need: number, seen: boolean[]): boolean => {
    for (let src = 0; src < sources.length; src++) {
      if (seen[src] || !can(src, need)) continue;
      seen[src] = true;
      if (matchOf[src] === -1 || augment(matchOf[src]!, seen)) { matchOf[src] = need; return true; }
    }
    return false;
  };
  for (let need = 0; need < needs.length; need++) augment(need, new Array<boolean>(sources.length).fill(false));
  const symbols = needs.map((_, k) => matchOf.includes(k));
  const spare = matchOf.filter((m) => m === -1).length;
  const generic = Math.min(spare, genericOf(cost));
  return { symbols, generic, extra: spare - generic };
}
