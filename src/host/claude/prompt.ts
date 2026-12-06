/**
 * The prompt for Claude's seat (v3.5 implementation plan, M1 task 3; scratchpad, "Prompt structure
 * and caching"). Three parts, in the order the prompt cache reads them:
 *
 * 1. Tools, fixed for the whole game: `choose` (an answer to the question) and `say` (a chat line).
 * 2. System text, fixed for the whole game, cache breakpoint 1: persona, rules primer, how the app
 *    works, how to answer, board notation, and every card in both decks.
 * 3. One append-only conversation: per decision, a message with the result of Claude's last choice,
 *    the public events since, the board and the question; Claude's tool call after it. Breakpoint 2
 *    sits on the newest block, so each call pays full price only for the new turn.
 *
 * Everything here is deterministic: the same game gives the same bytes, which cache hits need.
 * `tool_choice` and every other setting stay the same all game, since changing one invalidates the
 * cached messages. It's `auto`: Sonnet 5.5 and Opus 5.5 refuse forced tool use (`any`), so the tools
 * are strict (inputs always match their schemas) and a reply without `choose` counts as a refused
 * answer.
 */
import type { GameSetup, PlayerId, Printed } from '../../engine/types';
import type { PickNote } from './packets';
import type { Persona } from './personas';
import type { Prompt } from './prompts';
import * as v13 from './prompts/v13';

/** The prompt version Claude's seat plays from. */
export const PROMPT = v13;
import { costText } from './view';

/** A cache breakpoint. */
export interface CacheControl { type: 'ephemeral'; ttl?: '5m' | '1h' }

/** How long the cache keeps a game's conversation between calls, chosen in Settings. */
export type CacheTtl = '5m' | '1h';

/**
 * Five minutes by default: a five-minute write costs 1.25x the input price, an hour's 2x, and a game
 * played steadily calls Claude far more often than every five minutes (the longest gap in Lawrence's
 * first timed game was 51 seconds). A long pause then writes the conversation again; who pauses often
 * picks the hour in Settings (`withCache`).
 */
export const DEFAULT_CACHE: CacheTtl = '5m';
export const GAME_CACHE: CacheControl = { type: 'ephemeral', ttl: DEFAULT_CACHE };

/**
 * A request with every breakpoint set to one lifetime: all the same, so a longer one never follows a
 * shorter one. Switching mid-game costs nothing extra: an entry written for an hour is read by a
 * five-minute request (checked against the API), and the next write takes the new lifetime.
 */
export function withCache<B extends { system: Block[]; messages: { content: Block[] }[] }>(body: B, ttl: CacheTtl): B {
  const set = (b: Block): Block => (b.cache_control ? { ...b, cache_control: { type: 'ephemeral', ttl } } : b);
  return { ...body, system: body.system.map(set), messages: body.messages.map((m) => ({ ...m, content: m.content.map(set) })) };
}

export type Block =
  | { type: 'text'; text: string; cache_control?: CacheControl }
  | { type: 'tool_use'; id: string; name: string; input: unknown; cache_control?: CacheControl }
  | { type: 'tool_result'; tool_use_id: string; content: string; cache_control?: CacheControl };

export interface Message { role: 'user' | 'assistant'; content: Block[] }

/** Claude's conversation for one game: append-only, saved with the game later (scratchpad D19). */
export interface Conversation { messages: Message[] }

export const TOOLS = [
  {
    name: 'choose',
    description: 'Answer the current question. Fill only the fields that question uses.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        reasoning: { type: 'string', description: 'A few words on why: your plan, or what you are playing around.' },
        option: { type: 'integer', description: 'The number of the option you take (priority, mulligan).' },
        targets: { type: 'array', items: { type: 'array', items: { type: 'string' } }, description: 'One list of ids per target slot of the chosen option.' },
        x: { type: 'integer', description: 'The value of X, in the range the option gives.' },
        sacrifice: { type: 'array', items: { type: 'string' }, description: "Ids of what the option's cost sacrifices." },
        discard: { type: 'array', items: { type: 'string' }, description: "Ids of the cards the option's cost discards." },
        tap: { type: 'array', items: { type: 'string' }, description: "Ids of the creatures the option's cost taps (or that crew)." },
        attackers: { type: 'array', items: { type: 'string' }, description: 'Ids of the creatures that attack.' },
        blocks: { type: 'array', items: { type: 'object', properties: { blocker: { type: 'string' }, attacker: { type: 'string' } }, required: ['blocker', 'attacker'], additionalProperties: false }, description: 'Each blocker with the attacker it blocks.' },
        cards: { type: 'array', items: { type: 'string' }, description: 'Ids of the cards chosen (discard, bottom, pick).' },
        options: { type: 'array', items: { type: 'integer' }, description: 'The numbers of the options taken, when a question lets you take several.' },
        order: { type: 'array', items: { type: 'integer' }, description: 'Trigger order: every listed number once, the first put on the stack first.' },
        top: { type: 'array', items: { type: 'string' }, description: 'Arrange: the ids that stay on top, top card first.' },
        amounts: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, amount: { type: 'integer' } }, required: ['id', 'amount'], additionalProperties: false }, description: 'Distribute or damage: each id (or "player") with its amount.' },
        say: { type: 'string', description: 'Optional: a short line to your opponent.' },
      },
      required: ['reasoning'],
      additionalProperties: false,
    },
  },
  {
    name: 'say',
    description: 'Reply to your opponent in the chat, without making a move.',
    strict: true,
    input_schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
  },
  {
    name: 'remind',
    description: 'Set your reminder: one line (at most 200 characters) for something you mean to do but can\'t do yet. It replaces the last one; an empty text clears it. Never a record of what happened.',
    strict: true,
    input_schema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false },
  },
] as const;

/** One card of the reference: name, cost, type line, power/toughness, rules text. */
function cardLine(c: Printed): string {
  const type = [...c.supertypes, ...c.types].join(' ') + (c.subtypes.length ? ` — ${c.subtypes.join(' ')}` : '');
  const pt = c.power !== undefined ? ` · ${c.power}/${c.toughness}` : '';
  const cost = costText(c.manaCost);
  return `${c.name}${cost ? ` · ${cost}` : ''} · ${type}${c.token ? ' (token)' : ''}${pt}${c.text ? ` · ${c.text.replace(/\s*\n\s*/g, ' / ')}` : ''}`;
}

/**
 * Every distinct card that can appear in this game, sorted by name: both decks and the tokens, or,
 * given `only` (prompt v13), the cards that player owns (its deck, and any `owned` beyond it) and the tokens.
 */
export function cardReference(setup: GameSetup, only?: PlayerId, owned: readonly string[] = []): string {
  const mine = only ? new Set([...setup.players[only].deck, ...owned]) : null;
  const byName = new Map<string, Printed>();
  for (const [id, c] of Object.entries(setup.cards)) if (!byName.has(c.name) && (!mine || mine.has(id) || c.token)) byName.set(c.name, c);
  return [...byName.keys()].sort().map((n) => cardLine(byName.get(n)!)).join('\n');
}

/**
 * The opponent's cards seen so far (prompt v13): each card `opp` owns (its deck, and any `owned`
 * beyond it), not also `me`'s, whose name has been public, in a public log line or on the board as
 * `me` sees it; with its rules text.
 */
export function seenCards(setup: GameSetup, me: PlayerId, opp: PlayerId, publicText: string, owned: Record<PlayerId, readonly string[]> = { p1: [], p2: [] }): string[] {
  const mine = new Set([...setup.players[me].deck, ...owned[me]].map((id) => setup.cards[id]!.name));
  const byName = new Map<string, Printed>();
  for (const id of [...setup.players[opp].deck, ...owned[opp]]) { const c = setup.cards[id]!; if (!c.token && !mine.has(c.name) && !byName.has(c.name)) byName.set(c.name, c); }
  // A name counts when it stands alone: "Sokka" isn't seen in "Sokka, Lateral Strategist".
  const seen = (n: string) => new RegExp(`(^|[^\\w])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w,])`).test(publicText);
  return [...byName.keys()].filter(seen).sort().map((n) => cardLine(byName.get(n)!));
}

/** The packets of each deck by name, and how Claude's were picked, for the system text (from prompt v11). */
export interface DeckNames { mine: string[]; theirs: string[]; pick?: PickNote | undefined }

/** The system text: fixed for the game, so it's cached once and read on every call. */
export function system(setup: GameSetup, me: 'p1' | 'p2', persona: Persona, prompt: Prompt = PROMPT, decks?: DeckNames, owned: readonly string[] = []): Block[] {
  const opp = me === 'p1' ? 'p2' : 'p1';
  const who = `Your name in this game is ${setup.players[me].name} [${me}]; your opponent is ${setup.players[opp].name} [${opp}].`;
  const named = prompt.DECKS && decks ? [prompt.DECKS(decks)] : [];
  const reference = prompt.HIDDEN_DECK ? `${prompt.HIDDEN_DECK.reference}\n${cardReference(setup, me, owned)}` : `Card reference (every card in both decks, and their tokens):\n${cardReference(setup)}`;
  const game = [prompt.RULES, prompt.APP, prompt.ANSWERING, prompt.NOTATION, ...named, reference];
  const text = (prompt.PERSONA ? [...game, prompt.PERSONA.system(persona.play, who)] : [`${persona.play} ${who}`, ...game]).join('\n\n');
  return [{ type: 'text', text, cache_control: GAME_CACHE }];
}

/** The text of one turn's message: what happened, any chat, the board, the question, and the persona's reminder (from v6). */
export function turnText(parts: { events: string[]; chat?: string[]; board: string; question: string; reminder?: string | undefined }): string {
  return [
    parts.events.length ? `Since your last decision:\n${parts.events.map((e) => `- ${e}`).join('\n')}` : 'Since your last decision: nothing new.',
    parts.chat?.length ? `Chat:\n${parts.chat.join('\n')}` : '',
    parts.board,
    parts.question,
    parts.reminder ?? '',
  ].filter(Boolean).join('\n\n');
}

/** The result of one of Claude's tool calls, sent at the start of the next message. */
export interface ToolResult { toolUseId: string; result: string }

/**
 * The conversation with the next question added: the results of Claude's last tool calls (every
 * one needs its result) go first, as the API requires, then the turn's text.
 */
export function withTurn(c: Conversation, text: string, results: ToolResult[] = []): Conversation {
  const content: Block[] = results.map((r) => ({ type: 'tool_result', tool_use_id: r.toolUseId, content: r.result }));
  content.push({ type: 'text', text });
  return { messages: [...c.messages, { role: 'user', content }] };
}

/** The conversation with Claude's reply added, exactly as the API returned it. */
export const withReply = (c: Conversation, content: Block[]): Conversation => ({ messages: [...c.messages, { role: 'assistant', content }] });

/**
 * The most a reply may write. Sonnet 5.5 thinks by default and its thinking counts toward this, so
 * it's set well above any answer: a hard decision can think for thousands of tokens, and a reply cut
 * off before its answer is paid for and lost. Cost and time follow what's written, not this limit.
 */
export const MAX_TOKENS = 16_000;

/** What a reply that stopped before answering is told, so the retry knows why. */
export const noAnswer = (stopReason: string): string =>
  stopReason === 'max_tokens' ? `Your reply ran out of room (${MAX_TOKENS} tokens) before it answered: think more briefly and answer with the choose tool` : 'Answer with the choose tool';

/** The request body: breakpoint 1 on the system text, breakpoint 2 on the newest block. */
export function request(model: string, systemBlocks: Block[], c: Conversation, maxTokens = MAX_TOKENS) {
  const messages = c.messages.map((m, i) => {
    if (i !== c.messages.length - 1) return m;
    const content = m.content.map((b, k) => (k === m.content.length - 1 ? { ...b, cache_control: GAME_CACHE } : b));
    return { ...m, content };
  });
  // Every breakpoint the same lifetime: a longer one may not follow a shorter one, and saved seats
  // carry the system text's breakpoint from when they started.
  const system = systemBlocks.map((b) => (b.cache_control ? { ...b, cache_control: GAME_CACHE } : b));
  return { model, max_tokens: maxTokens, system, tools: TOOLS, tool_choice: { type: 'auto' as const }, messages };
}
