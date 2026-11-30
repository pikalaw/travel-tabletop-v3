/**
 * Claude's packets and play or draw (scratchpad D28, D30): before the game, Claude picks three
 * packets blind, before seeing the person's, from short profiles of every playable packet (about
 * 50 tokens each, not full card lists), and says whether it would play or draw if it wins the coin
 * flip. One call with its own small prompt; a refused answer gets one retry, then a seeded random
 * pick. The profiles are quick summaries for now; tuning them is part of the prompt hill-climbing.
 */
import { packetPlayable } from '../../cards/coverage';
import { pool } from '../../cards/pool';
import type { Packet } from '../../cards/types';
import { seedRng, nextInt } from '../../engine/engine';
import type { Brain } from './seat';
import type { Persona } from './personas';
import { request, withReply, withTurn, type Block } from './prompt';

const COLOR_ORDER = ['W', 'U', 'B', 'R', 'G'];
const KEYWORDS = ['flying', 'haste', 'trample', 'lifelink', 'deathtouch', 'menace', 'vigilance', 'reach', 'flash', 'first strike', 'defender', 'prowess', 'firebending', 'waterbend', 'earthbend', 'airbend'];

/** The packets Claude may pick: the playable ones, in the pool's order. */
export const PICKABLE: Packet[] = pool.packets.filter(packetPlayable);

/** One packet in a line: name, colours, what's in it, its curve, its keywords, its biggest cards. */
export function packetProfile(p: Packet): string {
  const cards = p.cards.map((id) => pool.cards[id]!);
  const lands = cards.filter((c) => c.typeLine.includes('Land'));
  const spells = cards.filter((c) => !c.typeLine.includes('Land'));
  const creatures = spells.filter((c) => c.typeLine.includes('Creature'));
  const colors = COLOR_ORDER.filter((c) => cards.some((x) => x.colors.includes(c))).join('') || 'colourless';
  const curve = spells.length ? (spells.reduce((n, c) => n + c.manaValue, 0) / spells.length).toFixed(1) : '0';
  // Without reminder text: "(…blocked except by creatures with flying or reach.)" isn't reach.
  const text = (c: (typeof cards)[number]) => `${c.keywords.join(' ')} ${(c.oracleText ?? '').replace(/\([^)]*\)/g, '')}`.toLowerCase();
  const kws = KEYWORDS.map((k) => [k, spells.filter((c) => new RegExp(`\\b${k}\\b`).test(text(c))).length] as const).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, n]) => `${k}×${n}`);
  const top = [...new Set([...spells].sort((a, b) => b.manaValue - a.manaValue).map((c) => c.name))].slice(0, 2);
  return `${p.name.replace(/^Avatar (BB|JS): /, '')} [${colors}]: ${creatures.length} creatures, ${spells.length - creatures.length} other spells, ${lands.length} lands; average mana value ${curve}${kws.length ? `; ${kws.join(', ')}` : ''}; biggest: ${top.join(', ')}`;
}

/** The question, in words: every pickable packet, numbered. */
export function pickQuestion(): string {
  return [
    'Question (packets): before the game, build your deck: choose 3 different packets of 20 cards each (your opponent picks theirs without seeing yours). Answer with two fields: "options", the 3 packet numbers, and "option", 1 to play first or 2 to draw first if you win the coin flip; e.g. {"options": [4, 17, 30], "option": 1}.',
    ...PICKABLE.map((p, i) => `  ${i + 1}. ${packetProfile(p)}`),
  ].join('\n');
}

function system(persona: Persona): Block[] {
  const text = `${persona.text}\n\nYou are about to play Magic: The Gathering against one opponent, a person, through an app that enforces the rules. Decks are three 20-card packets put together: pick packets whose colours and plans work well together, as your persona would. Answer with the choose tool, reasoning first.`;
  return [{ type: 'text', text, cache_control: { type: 'ephemeral' } }];
}

export interface PacketPick {
  packets: string[];
  /** Whether Claude plays first when it wins the coin flip. */
  play: boolean;
  how: 'asked' | 'retried' | 'fallback';
  reasoning?: string;
  say?: string;
  refusals?: string[];
  calls: number;
  ms: number;
  cost: number;
}

/** Why an answer is refused, or null. */
function check(input: { options?: number[]; option?: number }): string | null {
  const nums = input.options ?? [];
  if (nums.length !== 3 || new Set(nums).size !== 3 || nums.some((n) => !Number.isInteger(n) || n < 1 || n > PICKABLE.length)) return `Give "options": 3 different packet numbers from 1 to ${PICKABLE.length}`;
  if (input.option !== undefined && input.option !== 1 && input.option !== 2) return 'Give "option": 1 to play first or 2 to draw first';
  return null; // without "option", it plays first: its packets are what matters
}

/** Three random packets, the same for a seed: the fallback, and "Random" in setup. */
export function randomPick(seed: number): string[] {
  let rng = seedRng(seed);
  const left = [...PICKABLE];
  const out: string[] = [];
  for (let i = 0; i < 3; i++) { const [k, next] = nextInt(rng, left.length); rng = next; out.push(left.splice(k, 1)[0]!.id); }
  return out;
}

/** Claude's packets and its play-or-draw choice, from one call (or two, after a refusal). */
export async function pickPackets(persona: Persona, brain: Brain, seed: number): Promise<PacketPick> {
  const sys = system(persona);
  let conversation = withTurn({ messages: [] }, pickQuestion());
  const pick: PacketPick = { packets: randomPick(seed), play: true, how: 'fallback', calls: 0, ms: 0, cost: 0 };
  for (let attempt = 0; attempt < 2; attempt++) {
    const reply = await brain(request(persona.model, sys, conversation, 512));
    pick.calls++; pick.ms += reply.ms; pick.cost += reply.cost;
    conversation = withReply(conversation, reply.content);
    const call = reply.content.find((b) => b.type === 'tool_use' && b.name === 'choose') as Extract<Block, { type: 'tool_use' }> | undefined;
    const input = (call?.input ?? {}) as { options?: number[]; option?: number; reasoning?: string; say?: string };
    if (input.reasoning) pick.reasoning = input.reasoning;
    if (input.say) pick.say = input.say;
    const why = call ? check(input) : 'Answer with the choose tool';
    if (!why) return { ...pick, packets: input.options!.map((n) => PICKABLE[n - 1]!.id), play: input.option !== 2, how: attempt ? 'retried' : 'asked' };
    (pick.refusals ??= []).push(why);
    const results = reply.content.filter((b) => b.type === 'tool_use').map((b) => ({ toolUseId: (b as { id: string }).id, result: `refused: ${why}` }));
    conversation = withTurn(conversation, `Your answer was refused: ${why}. Answer again.`, results);
  }
  return pick;
}
