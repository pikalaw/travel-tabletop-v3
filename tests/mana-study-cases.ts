/**
 * Random payment problems for the mana payment study (docs/mana-payment-study.md): a board of
 * mana sources, a spell to pay, and the rest of the hand. Two kinds, from one seed:
 *
 * - `poolCase`: from the card pool as played. Three random packets make a deck; its lands make the
 *   board (basics, Thriving lands with the deck's other colour chosen, other lands as colourless),
 *   a basic is sometimes earthbent (a creature); the hand is the deck's spells.
 * - `stressCase`: three colours, hybrid symbols and many creatures, so that choices conflict often.
 */
import { parseCost, type ManaSource } from '../src/engine/mana';
import type { Color, ManaSymbol } from '../src/engine/types';
import { pool } from '../src/cards/pool';

export interface StudyCase { sources: ManaSource[]; cost: ManaSymbol[]; hand: ManaSymbol[][]; label: string }

/** A small linear congruential generator: the same seed, the same cases. */
export function rng(seed: number) {
  let x = seed >>> 0 || 1;
  return (n: number) => { x = (Math.imul(x, 1103515245) + 12345) >>> 0; return (x >>> 8) % n; };
}

const BASIC: Record<string, Color> = { Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G' };
const THRIVING: Record<string, Color> = { 'Thriving Heath': 'W', 'Thriving Isle': 'U', 'Thriving Moor': 'B', 'Thriving Bluff': 'R', 'Thriving Grove': 'G' };

type Card = { name: string; typeLine: string; manaCost?: string };
const cards = pool.cards as unknown as Record<string, Card>;
const packets = pool.packets as unknown as { id: string; cards: string[] }[];

function deckOf(r: (n: number) => number): { lands: string[]; spells: string[]; colours: Color[] } {
  const ids = [0, 1, 2].flatMap(() => packets[r(packets.length)]!.cards);
  const lands = ids.filter((id) => cards[id]!.typeLine.includes('Land')).map((id) => cards[id]!.name);
  const spells = ids.filter((id) => !cards[id]!.typeLine.includes('Land') && cards[id]!.manaCost).map((id) => cards[id]!.manaCost!);
  const count = new Map<Color, number>();
  for (const l of lands) { const c = BASIC[l]; if (c) count.set(c, (count.get(c) ?? 0) + 1); }
  const colours = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  return { lands, spells, colours };
}

function landSource(name: string, colours: Color[], id: string, r: (n: number) => number): ManaSource {
  const basic = BASIC[name];
  if (basic) return { id, makes: [basic], ...(r(10) === 0 ? { creature: true } : {}) };
  const own = THRIVING[name];
  if (own) { const other = colours.find((c) => c !== own) ?? (own === 'W' ? 'U' : 'W'); return { id, makes: [own, other] }; }
  return { id, makes: ['C'] };
}

export function poolCase(seed: number): StudyCase { return fromPool(seed, 2, 9, 2, 7, 'pool'); }

/** A late game: 12 to 15 lands and a full hand of 7, the largest boards a game reaches. */
export function lateCase(seed: number): StudyCase { return fromPool(seed, 12, 15, 7, 7, 'late'); }

function fromPool(seed: number, minLands: number, maxLands: number, minHand: number, maxHand: number, label: string): StudyCase {
  const r = rng(seed);
  const deck = deckOf(r);
  const pick = <T,>(xs: T[]) => xs.splice(r(xs.length), 1)[0]!;
  const landPile = [...deck.lands], spellPile = [...deck.spells];
  const nLands = Math.min(landPile.length, minLands + r(maxLands - minLands + 1));
  const sources = Array.from({ length: nLands }, (_, i) => landSource(pick(landPile), deck.colours, `L${i}`, r));
  const nHand = Math.min(spellPile.length, minHand + r(maxHand - minHand + 1));
  const costs = Array.from({ length: nHand }, () => parseCost(pick(spellPile)));
  return { sources, cost: costs[0]!, hand: costs.slice(1), label };
}

export function stressCase(seed: number): StudyCase {
  const r = rng(seed);
  const C: Color[] = ['W', 'U', 'B'];
  const colour = () => C[r(3)]!;
  const n = 3 + r(7);
  const sources: ManaSource[] = Array.from({ length: n }, (_, i) => {
    const makes = [...new Set(Array.from({ length: 1 + r(2) }, colour))];
    return { id: `S${i}`, makes, ...(r(3) === 0 ? { creature: true } : {}) };
  });
  const spell = (): ManaSymbol[] => {
    const out: ManaSymbol[] = Array.from({ length: 1 + r(3) }, () => (r(4) === 0 ? { kind: 'hybrid', colors: [colour(), colour()] as [Color, Color] } : { kind: 'color', color: colour() }));
    const g = r(3);
    return g ? [...out, { kind: 'generic', amount: g }] : out;
  };
  return { sources, cost: spell(), hand: Array.from({ length: 1 + r(5) }, spell), label: 'stress' };
}

import { solvePayment } from '../src/engine/mana';
import { greedyPayment, handAwarePayment, needOf, scoreLeft, profileOf, type Ops, type Score } from '../src/engine/mana-study';

const KINDS = ['W', 'U', 'B', 'R', 'G', 'C'] as const;
const maskOf = (ks: readonly string[]) => ks.reduce((m, k) => m | (1 << KINDS.indexOf(k as never)), 0);

/** What each algorithm chose for one case, scored by the hand-aware rules, with the work each did. */
export interface Compared {
  label: string;
  payable: boolean;
  scores: { current: Score; greedy: Score; handAware: Score };
  same: { greedyHandAware: boolean; greedyHandAwareKinds: boolean; currentGreedy: boolean };
  ops: { greedy: number; handAware: number };
  sizes: { sources: number; symbols: number; hand: number };
}

const kinds = (c: StudyCase, ids: number[]) => ids.map((i) => `${maskOf(c.sources[i]!.makes)}${c.sources[i]!.creature ? 'c' : ''}`).sort().join(',');

export function scoreOf(c: StudyCase, payment: number[]): Score {
  const left = c.sources.map((s, i) => ({ s, i })).filter(({ i }) => !payment.includes(i)).map(({ s }) => maskOf(s.makes));
  const none: Ops = { n: 0 };
  return scoreLeft(left, c.hand.map((h) => profileOf(needOf(h), none)), payment.filter((i) => c.sources[i]!.creature).length, none);
}

export function compare(c: StudyCase): Compared | null {
  const g: Ops = { n: 0 }, h: Ops = { n: 0 };
  const greedy = greedyPayment(c.cost, c.sources, g);
  const aware = handAwarePayment(c.cost, c.sources, c.hand, h);
  const cur = solvePayment(c.cost, c.sources);
  if (!greedy || !aware || !cur) {
    if (!!greedy !== !!aware || !!greedy !== !!cur) throw new Error(`payability disagrees: ${JSON.stringify(c)}`);
    return null;
  }
  const current = cur.sources.map((id) => c.sources.findIndex((s) => s.id === id));
  const set = (xs: number[]) => [...xs].sort((a, b) => a - b).join(',');
  return {
    label: c.label,
    payable: true,
    scores: { current: scoreOf(c, current), greedy: scoreOf(c, greedy), handAware: aware.score },
    same: { greedyHandAware: set(greedy) === set(aware.payment), greedyHandAwareKinds: kinds(c, greedy) === kinds(c, aware.payment), currentGreedy: set(current) === set(greedy) },
    ops: { greedy: g.n, handAware: h.n },
    sizes: { sources: c.sources.length, symbols: needOf(c.cost).symbols.length + needOf(c.cost).generic, hand: c.hand.length },
  };
}

