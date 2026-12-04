/**
 * Claude's packets and play or draw (scratchpad D28, D30): before the game, Claude picks three
 * packets blind, before seeing the person's, from short profiles of every playable packet (about
 * 50 tokens each, not full card lists), and says whether it would play or draw if it wins the coin
 * flip. One call with its own small prompt; a refused answer gets one retry, then a seeded random
 * pick. The profiles are quick summaries for now; tuning them is part of the prompt hill-climbing.
 * The question carries the last few finished games against Claude, one line each (both players'
 * packets, the result, Claude's reason for its pick), so the persona can vary or counter its picks.
 */
import { packetPlayable } from '../../cards/coverage';
import { guideRows } from '../../cards/guide-pages';
import { pool } from '../../cards/pool';
import type { Packet } from '../../cards/types';
import { seedRng, nextInt } from '../../engine/engine';
import type { GameResult, PlayerId } from '../../engine/types';
import type { Brain } from './seat';
import type { Persona } from './personas';
import { noAnswer, PROMPT, request, withReply, withTurn, type Block } from './prompt';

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

/** How many past games the pick sees. */
export const HISTORY_GAMES = 10;

/** A finished game against Claude, as the pick's history needs it. */
export interface PastGame {
  /** When it was last played (ms since 1970). */
  at: number;
  /** Claude's seat. */
  claude: PlayerId;
  persona: string;
  names: Record<PlayerId, string>;
  packets: Record<PlayerId, string[]>;
  pick?: PickNote;
  result: GameResult;
  turn: number;
}

/** The most a pick's note to Claude's play may hold: a reminder's length. */
const NOTE_MAX = 200;

export const packetName = (id: string) => (pool.packets.find((p) => p.id === id)?.name ?? id).replace(/^Avatar (BB|JS): /, '');

/** One past game in a line: date, persona, both players' packets, Claude's reason, the result. */
export function historyLine(g: PastGame): string {
  const person: PlayerId = g.claude === 'p1' ? 'p2' : 'p1';
  const whose = g.pick?.by === 'person' ? ' (picked for you)' : g.pick?.by === 'random' ? ' (random)' : '';
  const why = g.pick?.by === 'claude' && g.pick.reasoning ? `; your reason: "${g.pick.reasoning}"` : '';
  const result = g.result.winner === g.claude ? 'you won' : g.result.winner === person ? `${g.names[person]} won` : 'a draw';
  return `${new Date(g.at).toISOString().slice(0, 10)}, as ${g.persona}: ${g.names[person]} played ${g.packets[person].map(packetName).join(', ')}; you played ${g.packets[g.claude].map(packetName).join(', ')}${whose}${why}; ${result} on turn ${g.turn}.`;
}

/**
 * A prompt version's pick texts. `described` (from v10): each packet is shown as the packet guide
 * shows it, with its written description, rather than as a counted profile.
 */
export interface PickTexts { system: string; history: string; question: string; described?: boolean }

/** One packet as the packet guide describes it (src/cards/guide.ts), in a line. */
export function packetDescription(p: Packet): string {
  const r = guideRows(pool).find((x) => x.id === p.id)!;
  return `${r.name} [${r.colors}]: ${r.creatures} creatures (${r.flyers} flying, ${r.reach} reach), ${r.removal} removal, ${r.tempo} tempo, average mana value ${r.curve}. ${r.theme}: ${r.text}`;
}

/** The question, in words: the recent games, if any, then every pickable packet, numbered. */
export function pickQuestion(history: PastGame[] = [], texts: PickTexts = PROMPT.PICK): string {
  const recent = [...history].sort((a, b) => b.at - a.at).slice(0, HISTORY_GAMES);
  return [
    ...(recent.length ? [texts.history, ...recent.map((g) => `- ${historyLine(g)}`), ''] : []),
    texts.question,
    ...PICKABLE.map((p, i) => `  ${i + 1}. ${texts.described ? packetDescription(p) : packetProfile(p)}`),
  ].join('\n');
}

function system(persona: Persona, texts: PickTexts): Block[] {
  return [{ type: 'text', text: `${persona.pick}\n\n${texts.system}`, cache_control: { type: 'ephemeral' } }];
}

export interface PacketPick {
  packets: string[];
  /** Whether Claude plays first when it wins the coin flip. */
  play: boolean;
  how: 'asked' | 'retried' | 'fallback';
  reasoning?: string;
  say?: string;
  /** A note to itself for the game, set with the remind tool when its past games show something that matters in play (prompt v11). */
  note?: string;
  refusals?: string[];
  calls: number;
  ms: number;
  cost: number;
}

/**
 * Who picked Claude's packets, kept in the game's spec: Claude (with its pick, less the packets the
 * spec already has), the person, or chance.
 */
export type PickNote = ({ by: 'claude' } & Omit<PacketPick, 'packets'>) | { by: 'person' } | { by: 'random' };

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
export async function pickPackets(persona: Persona, brain: Brain, seed: number, history: PastGame[] = [], texts: PickTexts = PROMPT.PICK): Promise<PacketPick> {
  const sys = system(persona, texts);
  let conversation = withTurn({ messages: [] }, pickQuestion(history, texts));
  const pick: PacketPick = { packets: randomPick(seed), play: true, how: 'fallback', calls: 0, ms: 0, cost: 0 };
  for (let attempt = 0; attempt < 2; attempt++) {
    const reply = await brain(request(persona.model, sys, conversation));
    pick.calls++; pick.ms += reply.ms; pick.cost += reply.cost;
    conversation = withReply(conversation, reply.content);
    const call = reply.content.find((b) => b.type === 'tool_use' && b.name === 'choose') as Extract<Block, { type: 'tool_use' }> | undefined;
    const input = (call?.input ?? {}) as { options?: number[]; option?: number; reasoning?: string; say?: string };
    if (input.reasoning) pick.reasoning = input.reasoning;
    if (input.say) pick.say = input.say;
    const note = reply.content.find((b) => b.type === 'tool_use' && b.name === 'remind') as Extract<Block, { type: 'tool_use' }> | undefined;
    const noteText = String((note?.input as { text?: unknown } | undefined)?.text ?? '').trim().slice(0, NOTE_MAX);
    if (noteText) pick.note = noteText;
    const why = call ? check(input) : noAnswer(reply.stopReason);
    if (!why) return { ...pick, packets: input.options!.map((n) => PICKABLE[n - 1]!.id), play: input.option !== 2, how: attempt ? 'retried' : 'asked' };
    (pick.refusals ??= []).push(why);
    const results = reply.content.filter((b) => b.type === 'tool_use').map((b) => ({ toolUseId: (b as { id: string }).id, result: `refused: ${why}` }));
    conversation = withTurn(conversation, `Your answer was refused: ${why}. Answer again.`, results);
  }
  return pick;
}
