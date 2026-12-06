/**
 * A deck's summary in setup (PRD, Decks, "Deck summary"): counted from the card data of its three
 * packets, so it is free, offline and exact. Shown under each player's picker once three are picked,
 * for a game between two people as much as one against Claude.
 */
import { REMOVAL } from './guide';
import type { CardPool, CardPrinting } from './types';

const COLORS = ['W', 'U', 'B', 'R', 'G'] as const;
const BASIC: Record<string, string> = { Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G' };

export interface DeckSummary {
  /** The colours its basic lands make, in WUBRG order. */
  colors: string;
  cards: number; lands: number; creatures: number;
  /** Creatures by mana value: 1, 2, 3, 4, then 5 or more (a 0 counts with 1). */
  curve: [number, number, number, number, number];
  flyers: number; reach: number; removal: number;
  /** Spells that are neither creatures nor lands. */
  otherSpells: number;
  /** Cards needing a colour its basic lands don't make, each with what in the deck can make it. */
  offColor: { name: string; colors: string; sources: string[] }[];
  /** Hybrid cards it can cast with its own colours alone ("{W/U}" in a blue deck). */
  hybrid: string[];
}

const isLand = (c: CardPrinting) => c.typeLine.includes('Land');
const isBody = (c: CardPrinting) => c.typeLine.includes('Creature') || c.typeLine.includes('Vehicle');
/** Single-colour mana symbols in a cost; a hybrid symbol is two of them, either one paying. */
const needs = (c: CardPrinting) => [...c.manaCost.matchAll(/\{([WUBRG])\}/g)].map((m) => m[1]!);
const hybrids = (c: CardPrinting) => [...c.manaCost.matchAll(/\{([WUBRG])\/([WUBRG])\}/g)].map((m) => [m[1]!, m[2]!]);
/** What can make `x` beyond its basics: a Thriving land (its chosen colour) or anything that adds any colour. */
const fixes = (c: CardPrinting) => /choose a color other than|one mana of any color/i.test(c.oracleText);

export function deckSummary(pool: CardPool, packets: readonly string[]): DeckSummary {
  const cards = packets.flatMap((id) => pool.packets.find((p) => p.id === id)?.cards ?? []).map((id) => pool.cards[id]!);
  const colors = COLORS.filter((x) => cards.some((c) => isLand(c) && c.typeLine.includes('Basic') && BASIC[c.name] === x)).join('');
  const spells = cards.filter((c) => !isLand(c));
  const bodies = spells.filter(isBody);
  const creatures = spells.filter((c) => c.typeLine.includes('Creature'));
  const curve: DeckSummary['curve'] = [0, 0, 0, 0, 0];
  for (const c of creatures) curve[Math.min(Math.max(c.manaValue, 1), 5) - 1]!++;
  const sources = [...new Map(cards.filter(fixes).map((c) => [c.name, c])).values()];
  const count = (name: string) => cards.filter((c) => c.name === name).length;
  const offColor = [...new Map(spells.map((c) => [c.name, c])).values()].flatMap((c) => {
    const missing = [...new Set(needs(c).filter((x) => !colors.includes(x)))];
    if (!missing.length) return [];
    return [{ name: c.name, colors: missing.join(''), sources: sources.map((s) => (count(s.name) > 1 ? `${count(s.name)} ${s.name}` : s.name)) }];
  });
  const hybrid = [...new Set(spells.filter((c) => hybrids(c).some(([a, b]) => colors.includes(a!) || colors.includes(b!)) && hybrids(c).some(([a, b]) => !colors.includes(a!) || !colors.includes(b!))).map((c) => c.name))];
  return {
    colors, cards: cards.length, lands: cards.filter(isLand).length, creatures: creatures.length, curve,
    flyers: bodies.filter((c) => c.keywords.includes('Flying')).length,
    reach: bodies.filter((c) => c.keywords.includes('Reach')).length,
    removal: spells.filter((c) => REMOVAL.includes(c.name)).length,
    otherSpells: spells.length - creatures.length,
    offColor, hybrid,
  };
}
