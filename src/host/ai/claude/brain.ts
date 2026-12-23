/**
 * Claude as a provider of AI seats (technical design, "AI seats and providers"): how Claude is asked.
 * Its prompt versions (`prompts/vN.ts`), tools and request (`prompt.ts`), the client and prices. It
 * keeps no conversation between decisions: each decision is asked in a single message, the game's log
 * so far as its seat may see it (one block per stretch between calls, so the cache holds all but the
 * newest), then the board, its reminder and the question (docs/context-engineering.md, experiment 3c).
 * A retry or a step on the same decision goes on in that decision's exchange.
 *
 * `call` sends one request: the API client with the device's key, or the stand-in in tests.
 */
import type { Brain, BrainState, Decided, SeatStart, ThinkingLevel, Turn } from '../brain';
import { checkPick, NOTE_MAX, pickQuestion, PICKABLE, randomPick, type PacketPick, type PastGame, type PickTexts } from '../packets';
import { ADVISOR_PERSONA, brainOf, MODEL, type Persona } from '../personas';
import { REMINDER_MAX } from '../seat';
import type { Reply } from './client';
import { GAME_CACHE, noAnswer, PROMPT, request, system, withReply, withTurn, type Block, type Conversation, type ToolResult } from './prompt';
import type { Prompt } from './prompts';
import * as ADVISOR from './prompts/advisor-v1';

/** Sends one request: the API, or the stand-in. */
export type Call = (body: ReturnType<typeof request>) => Promise<Reply>;

/** What Claude keeps for a seat, saved with the game. */
interface ClaudeSeat {
  model: string;
  /** The system text, fixed for the game. */
  system: Block[];
  /** The persona's line at the end of every message (prompts v6 and v7), fixed with the system text. */
  personaLine?: string;
  /** The heading for the opponent's cards seen so far, in each message (prompt v13). */
  seenHead?: string;
  /** Where the log stood at each earlier call (events and chat lines): the log goes as one block per stretch between calls. */
  cuts?: { events: number; chat: number }[];
  /** Seats begun before v8 kept a conversation: kept for the record, no longer sent. */
  conversation?: Conversation;
  /** The advisor's exchange on the decision in front of the person: a follow-up goes on from it. */
  thread?: Conversation;
}

/** The exchange on the decision in hand, for a retry or a step: in memory only, as it lasts one decision. */
const exchanges = new WeakMap<BrainState, Conversation>();

const LOG_HEAD = 'The game so far, from its log, oldest first. Lines marked "(only you)" are what only you saw; the chat is in it where it was said.';
const MORE = 'Tell me more: walk me through the reasoning, and what you would do if the opponent answers it.';

/** The advisor's texts in a seat's persona slot (`prompts/advisor-vN.ts`). */
export const advisorPersona = (texts: AdvisorTexts = ADVISOR): Persona => ({ ...ADVISOR_PERSONA, play: texts.PLAY, short: texts.SHORT });

export interface AdvisorTexts { PLAY: string; SHORT: string }

const dataOf = (state: BrainState) => state.data as ClaudeSeat;

/**
 * The opening of each message: the log as the seat sees it, one block per stretch between its calls.
 * Earlier blocks are the same bytes every time, and the last carries a breakpoint, so each call reads
 * the earlier log from the cache and writes only the new stretch. Notes this call's cut.
 */
function logBlocks(d: ClaudeSeat, turn: Turn): Block[] {
  const chat = turn.chat;
  // An undo shortens the log: the stretches past it go, and are written again as it now stands.
  const cuts = (d.cuts ?? []).filter((c) => c.events <= turn.seen.events && c.chat <= chat.length);
  const now = { events: turn.seen.events, chat: chat.length };
  const last = cuts.at(-1);
  if (!last || last.events !== now.events || last.chat !== now.chat) cuts.push(now);
  d.cuts = cuts;
  const blocks: Block[] = [{ type: 'text', text: LOG_HEAD }];
  let from = { events: 0, chat: 0 };
  for (const to of cuts) {
    const text = turn.seen.log(chat.slice(from.chat, to.chat), from.events, to.events).join('\n');
    if (text) blocks.push({ type: 'text', text });
    from = to;
  }
  blocks[blocks.length - 1] = { ...blocks[blocks.length - 1]!, cache_control: GAME_CACHE };
  return blocks;
}

/** The opponent's cards seen so far, under their heading (prompt v13); '' before any is seen. */
function opponentSeen(d: ClaudeSeat, turn: Turn): string {
  if (!d.seenHead) return '';
  const lines = turn.seen.opponentCards();
  return lines.length ? `${d.seenHead}\n${lines.join('\n')}` : '';
}

/** One message: the log, then the board (if any), the reminder (if any) and the question. */
function messageFor(d: ClaudeSeat, turn: Turn, board: string, question: string): Conversation {
  const r = turn.reminder;
  const tail = [opponentSeen(d, turn), board, r ? `Your reminder (set on turn ${r.turn}): ${r.text}` : '', question, d.personaLine ?? ''].filter(Boolean).join('\n\n');
  return { messages: [{ role: 'user', content: [...logBlocks(d, turn), { type: 'text', text: tail }] }] };
}

export const toolUses = (content: Block[]) => content.filter((b): b is Extract<Block, { type: 'tool_use' }> => b.type === 'tool_use');

/** What Claude said with the `say` tool in a reply, if anything. */
export const sayText = (content: Block[]): string => toolUses(content).filter((t) => t.name === 'say').map((t) => (t.input as { text?: string }).text ?? '').join(' ').trim();

/** Claude's `choose` call in a reply: its id and input, or null. */
export function chooseCall(content: Block[]): { id: string; input: Decided['answer'] & object } | null {
  const t = content.find((b) => b.type === 'tool_use' && b.name === 'choose') as Extract<Block, { type: 'tool_use' }> | undefined;
  return t ? { id: t.id, input: t.input as Decided['answer'] & object } : null;
}

/** A reminder Claude set in a reply, cut to size: its text, '' to clear, or undefined if it didn't. */
function remindIn(content: Block[]): string | undefined {
  const t = content.find((b) => b.type === 'tool_use' && b.name === 'remind') as Extract<Block, { type: 'tool_use' }> | undefined;
  return t ? String((t.input as { text?: unknown }).text ?? '').trim().slice(0, REMINDER_MAX) : undefined;
}

/** What each tool call in a reply gets back: `choose` its verdict, `say` and `remind` a plain note. */
const resultsFor = (content: Block[], verdict: string): ToolResult[] =>
  toolUses(content).map((u) => ({ toolUseId: u.id, result: u.name === 'choose' ? verdict : u.name === 'say' ? 'said' : 'noted' }));

/** The last message of a conversation: Claude's reply. */
const lastReply = (c: Conversation): Block[] => c.messages.at(-1)!.content;

const spendOf = (r: Reply) => ({ dollars: r.cost, ms: r.ms, usage: r.usage });

/** The models Settings offers, each with the name it shows, the default first. Each has a price in `prices.ts`. */
export const CLAUDE_MODELS: { id: string; name: string }[] = [
  { id: MODEL, name: 'Sonnet 5.5' },
  { id: 'claude-haiku-5-5', name: 'Haiku 5.5' },
  { id: 'claude-opus-5-5', name: 'Opus 5.5' },
];

/** Each model's own effort, used when a request sends none (Anthropic's effort page, December 2026). */
const DEFAULT_EFFORT: Record<string, ThinkingLevel> = { 'claude-sonnet-5-5': 'high', 'claude-haiku-5-5': 'medium', 'claude-opus-5-5': 'medium' };

/**
 * Claude as a brain. `prompt`: the version a new seat plays from; `pick`: the deck pick's texts; `model`:
 * the model a new seat and the deck pick play on (Settings' choice; else the persona's).
 * Only versions from v13 are offered a seat: earlier ones knew both decks, which a seat may not.
 */
export function claudeBrain(o: { call: Call; prompt?: Prompt; pick?: PickTexts; advisor?: AdvisorTexts; effort?: ThinkingLevel; model?: string }): Brain {
  const prompt: Prompt = o.prompt ?? PROMPT;
  // Effort, when not the model's own (high on Sonnet 5.5, medium on Haiku and Opus 5.5): Sonnet at high
  // sends none, as before effort was a setting, so its prompt cache and its bytes are unchanged.
  const effortFor = (model: string) => (o.effort && o.effort !== DEFAULT_EFFORT[model] ? { output_config: { effort: o.effort } } : {});
  const call = (d: ClaudeSeat, c: Conversation) => o.call({ ...request(d.model, d.system, c), ...effortFor(d.model) });
  // A new seat's model: Settings' choice, else the persona's. A saved seat's comes in its persona, at start.
  const modelFor = (p: Persona) => o.model ?? (brainOf(p).provider === 'claude' ? brainOf(p).model : MODEL);
  return {
    provider: 'claude',
    version: prompt.VERSION ?? 'unrecorded',
    ...(o.effort ? { thinking: o.effort } : {}),
    modelFor,

    start({ me, persona: given, seen, decks }: SeatStart): BrainState {
      // The advisor is a seat with Claude's advisor texts in the persona's place.
      const persona = given.id === ADVISOR_PERSONA.id ? { ...advisorPersona(o.advisor), brain: brainOf(given) } : given;
      const personaLine = prompt.PERSONA?.reminder(persona.short);
      const data: ClaudeSeat = {
        model: brainOf(given).provider === 'claude' ? brainOf(given).model : MODEL, system: system(seen, me, persona, prompt, decks), cuts: [],
        ...(personaLine ? { personaLine } : {}), ...(prompt.HIDDEN_DECK ? { seenHead: prompt.HIDDEN_DECK.seen } : {}),
      };
      return { provider: 'claude', model: data.model, version: prompt.VERSION ?? 'unrecorded', data };
    },

    async decide(state, turn) {
      const d = dataOf(state);
      const earlier = exchanges.get(state);
      // A new decision gets its message; a retry or a step goes on in the decision's exchange, its
      // last tool calls answered first (refused, or noted when a step was taken).
      const conversation = (turn.refused === undefined && turn.step === undefined) || !earlier
        ? messageFor(d, turn, turn.seen.board(), turn.question!.text)
        : withTurn(earlier, turn.step ?? `Your answer was refused: ${turn.refused}. Answer the same question again.`, resultsFor(lastReply(earlier), turn.refused !== undefined ? `refused: ${turn.refused}` : 'noted'));
      const reply = await call(d, conversation);
      exchanges.set(state, withReply(conversation, reply.content));
      const c = chooseCall(reply.content);
      const say = [c?.input.say, sayText(reply.content)].filter(Boolean).join(' ');
      const reminder = remindIn(reply.content);
      return {
        state, ...(c ? { answer: c.input } : { noAnswer: noAnswer(reply.stopReason) }),
        ...(say ? { say } : {}), ...(reminder !== undefined ? { reminder } : {}), spend: spendOf(reply),
      };
    },

    async chat(state, turn) {
      const d = dataOf(state);
      const reply = await call(d, messageFor(d, turn, '', 'No question for you now: reply with the say tool if you like.'));
      return { state, text: sayText(reply.content) || ((chooseCall(reply.content)?.input.say ?? '').trim()), spend: spendOf(reply) };
    },

    async advise(state, turn, asked, followUp) {
      const d = dataOf(state);
      let conversation: Conversation;
      if (followUp && d.thread) {
        const results: ToolResult[] = toolUses(lastReply(d.thread)).map((u) => ({ toolUseId: u.id, result: u.name === 'choose' ? 'noted: advice only, not played' : 'shown to the player' }));
        conversation = withTurn(d.thread, `${asked ? `The player asks: "${asked}"` : MORE} Answer the player with the say tool: at most four plain sentences.`, results);
      } else {
        const asks = asked ? `\n\nThe player asks: "${asked}"` : '';
        conversation = messageFor(d, turn, turn.seen.board(), `${turn.question!.text}${asks}`);
      }
      const reply = await call(d, conversation);
      d.thread = withReply(conversation, reply.content);
      return { state, text: sayText(reply.content) || (chooseCall(reply.content)?.input.reasoning ?? '').trim(), spend: spendOf(reply) };
    },

    async pickDecks(persona, history: PastGame[], seed): Promise<PacketPick> {
      const texts = o.pick ?? prompt.PICK ?? PROMPT.PICK;
      const sys: Block[] = [{ type: 'text', text: `${persona.pick}\n\n${texts.system}`, cache_control: { type: 'ephemeral' } }];
      const d: ClaudeSeat = { model: modelFor(persona), system: sys };
      let conversation = withTurn({ messages: [] }, pickQuestion(history, texts));
      const pick: PacketPick = { packets: randomPick(seed), play: true, how: 'fallback', calls: 0, ms: 0, cost: 0 };
      for (let attempt = 0; attempt < 2; attempt++) {
        const reply = await call(d, conversation);
        pick.calls++; pick.ms += reply.ms; pick.cost += reply.cost;
        conversation = withReply(conversation, reply.content);
        const c = reply.content.find((b) => b.type === 'tool_use' && b.name === 'choose') as Extract<Block, { type: 'tool_use' }> | undefined;
        const input = (c?.input ?? {}) as { options?: number[]; option?: number; reasoning?: string; say?: string };
        if (input.reasoning) pick.reasoning = input.reasoning;
        if (input.say) pick.say = input.say;
        const note = reply.content.find((b) => b.type === 'tool_use' && b.name === 'remind') as Extract<Block, { type: 'tool_use' }> | undefined;
        const noteText = String((note?.input as { text?: unknown } | undefined)?.text ?? '').trim().slice(0, NOTE_MAX);
        if (noteText) pick.note = noteText;
        const why = c ? checkPick(input) : noAnswer(reply.stopReason);
        if (!why) return { ...pick, packets: input.options!.map((n) => PICKABLE[n - 1]!.id), play: input.option !== 2, how: attempt ? 'retried' : 'asked' };
        (pick.refusals ??= []).push(why);
        const results = toolUses(reply.content).map((b) => ({ toolUseId: b.id, result: `refused: ${why}` }));
        conversation = withTurn(conversation, `Your answer was refused: ${why}. Answer again.`, results);
      }
      return pick;
    },
  };
}
