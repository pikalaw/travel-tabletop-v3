/**
 * Gemini as a provider of AI seats (technical design, "AI seats and providers"): how Gemini is asked.
 * Its prompt versions (`prompts/vN.ts`), functions and request (`prompt.ts`), the client and prices.
 * Like Claude's, it keeps no conversation between decisions: each is asked in one user content, the
 * log so far as its seat may see it (one text part per stretch between calls, the same bytes each
 * time, so Gemini's implicit cache can hold the start), then the board, the reminder and the
 * question. A retry or a step on the same decision goes on in that decision's exchange, Gemini's reply
 * sent back exactly as it came, thought signatures and all.
 *
 * `call` sends one request: the API client with the device's key, or the stand-in in tests.
 */
import type { Brain, BrainState, Decided, SeatStart, ThinkingLevel, Turn } from '../brain';
import { checkPick, NOTE_MAX, pickQuestion, PICKABLE, randomPick, type PacketPick, type PastGame, type PickTexts } from '../packets';
import { ADVISOR_PERSONA, brainOf, type Persona } from '../personas';
import { REMINDER_MAX } from '../seat';
import type { Reply } from './client';
import { noAnswer, PROMPT, request, system, withReply, withTurn, type CallResult, type Content, type Conversation, type GeminiPrompt, type Part } from './prompt';

/** The model a seat plays on when its persona doesn't name a Gemini one and Settings names none. */
export const GEMINI_MODEL = 'gemini-3.8-flash';

/** The models Settings offers, each with the name it shows, the default first. Each has a price in `prices.ts`. */
export const GEMINI_MODELS: { id: string; name: string }[] = [
  { id: GEMINI_MODEL, name: '3.8 Flash' },
  { id: 'gemini-helium', name: 'Helium' },
  { id: 'gemini-4-hydrogen', name: '4 Hydrogen' },
  { id: 'gemini-4-neon', name: '4 Neon' },
];

/** Sends one request to a model: the API, or the stand-in. */
export type GeminiCall = (model: string, body: ReturnType<typeof request>) => Promise<Reply>;

/** What Gemini keeps for a seat, saved with the game. */
interface GeminiSeat {
  model: string;
  system: string;
  /** Where the log stood at each earlier call (events and chat lines): the log goes as one part per stretch between calls. */
  cuts?: { events: number; chat: number }[];
  /** The advisor's exchange on the decision in front of the person: a follow-up goes on from it. */
  thread?: Conversation;
}

/** The exchange on the decision in hand, for a retry or a step: in memory only, as it lasts one decision. */
const exchanges = new WeakMap<BrainState, Conversation>();

const LOG_HEAD = 'The game so far, from its log, oldest first. Lines marked "(only you)" are what only you saw; the chat is in it where it was said.';
const MORE = 'Tell me more: walk me through the reasoning, and what you would do if the opponent answers it.';

const dataOf = (state: BrainState) => state.data as GeminiSeat;


/** The log as the seat sees it, one part per stretch between its calls; notes this call's cut. */
function logParts(d: GeminiSeat, turn: Turn): Part[] {
  const chat = turn.chat;
  const cuts = (d.cuts ?? []).filter((c) => c.events <= turn.seen.events && c.chat <= chat.length);
  const now = { events: turn.seen.events, chat: chat.length };
  const last = cuts.at(-1);
  if (!last || last.events !== now.events || last.chat !== now.chat) cuts.push(now);
  d.cuts = cuts;
  const parts: Part[] = [{ text: LOG_HEAD }];
  let from = { events: 0, chat: 0 };
  for (const to of cuts) {
    const text = turn.seen.log(chat.slice(from.chat, to.chat), from.events, to.events).join('\n');
    if (text) parts.push({ text });
    from = to;
  }
  return parts;
}

/** One user content: the log, then the opponent's cards seen, the board (if any), the reminder (if any) and the question. */
function messageFor(d: GeminiSeat, prompt: GeminiPrompt, turn: Turn, board: string, question: string): Conversation {
  const r = turn.reminder;
  const seen = turn.seen.opponentCards();
  const tail = [seen.length ? `${prompt.HIDDEN_DECK.seen}\n${seen.join('\n')}` : '', board, r ? `Your reminder (set on turn ${r.turn}): ${r.text}` : '', question].filter(Boolean).join('\n\n');
  return { contents: [{ role: 'user', parts: [...logParts(d, turn), { text: tail }] }] };
}

type Call = { name: string; args: Record<string, unknown>; id?: string };
const callsIn = (parts: Part[]): Call[] => parts.flatMap((p) => ('functionCall' in p ? [{ name: p.functionCall.name, args: p.functionCall.args ?? {}, ...(p.functionCall.id ? { id: p.functionCall.id } : {}) }] : []));
const said = (parts: Part[]): string => callsIn(parts).filter((c) => c.name === 'say').map((c) => String(c.args.text ?? '')).join(' ').trim();
const chosen = (parts: Part[]) => callsIn(parts).find((c) => c.name === 'choose')?.args as (Decided['answer'] & object) | undefined;
function reminded(parts: Part[], max: number): string | undefined {
  const c = callsIn(parts).find((x) => x.name === 'remind');
  return c ? String(c.args.text ?? '').trim().slice(0, max) : undefined;
}
/** What each function call in a reply gets back: `choose` its verdict, `say` and `remind` a plain note. */
const resultsFor = (parts: Part[], verdict: string): CallResult[] =>
  callsIn(parts).map((c) => ({ name: c.name, id: c.id, result: c.name === 'choose' ? verdict : c.name === 'say' ? 'said' : 'noted' }));
const lastReply = (c: Conversation): Part[] => (c.contents.at(-1) as Content).parts;
const spendOf = (r: Reply) => ({ dollars: r.cost, ms: r.ms, usage: r.usage });

/**
 * Gemini as a brain. `prompt`: the version a new seat plays from; `pick`: the deck pick's texts; `model`: the
 * model a seat plays on when its persona names no Gemini one (Settings' choice; else `GEMINI_MODEL`).
 */
export function geminiBrain(o: { call: GeminiCall; prompt?: GeminiPrompt; pick?: PickTexts; thinking?: ThinkingLevel; model?: string }): Brain {
  const prompt = o.prompt ?? PROMPT;
  // The model for a persona: its own if it names a Gemini model (a saved seat's), else this brain's.
  const modelFor = (p: Persona) => { const b = brainOf(p); return b.provider === 'gemini' ? b.model : o.model ?? GEMINI_MODEL; };
  // The thinking level, when set (none: the model's default).
  const withThinking = (body: ReturnType<typeof request>): ReturnType<typeof request> => (o.thinking ? { ...body, generationConfig: { ...body.generationConfig, thinkingConfig: { thinkingLevel: o.thinking } } } : body);
  const send = (d: GeminiSeat, c: Conversation) => o.call(d.model, withThinking(request(d.system, c)));
  return {
    provider: 'gemini',
    version: prompt.VERSION,
    ...(o.thinking ? { thinking: o.thinking } : {}),
    modelFor,

    start({ me, persona: given, seen, decks }: SeatStart): BrainState {
      // The advisor is a seat with Gemini's advisor texts in the persona's place.
      const persona = given.id === ADVISOR_PERSONA.id ? { ...given, play: prompt.ADVISOR.PLAY, short: prompt.ADVISOR.SHORT } : given;
      const data: GeminiSeat = { model: modelFor(given), system: system(seen, me, persona, prompt, decks), cuts: [] };
      return { provider: 'gemini', model: data.model, version: prompt.VERSION, data };
    },

    async decide(state, turn) {
      const d = dataOf(state);
      const earlier = exchanges.get(state);
      const conversation = (turn.refused === undefined && turn.step === undefined) || !earlier
        ? messageFor(d, prompt, turn, turn.seen.board(), turn.question!.text)
        : withTurn(earlier, turn.step ?? `Your answer was refused: ${turn.refused}. Answer the same question again.`, resultsFor(lastReply(earlier), turn.refused !== undefined ? `refused: ${turn.refused}` : 'noted'));
      const reply = await send(d, conversation);
      exchanges.set(state, withReply(conversation, reply.parts));
      const answer = chosen(reply.parts);
      const say = [answer?.say, said(reply.parts)].filter(Boolean).join(' ');
      const reminder = reminded(reply.parts, REMINDER_MAX);
      return {
        state, ...(answer ? { answer } : { noAnswer: noAnswer(reply.finishReason) }),
        ...(say ? { say } : {}), ...(reminder !== undefined ? { reminder } : {}), spend: spendOf(reply),
      };
    },

    async chat(state, turn) {
      const d = dataOf(state);
      const reply = await send(d, messageFor(d, prompt, turn, '', 'No question for you now: reply with the say tool if you like.'));
      return { state, text: said(reply.parts) || String(chosen(reply.parts)?.say ?? '').trim(), spend: spendOf(reply) };
    },

    async advise(state, turn, asked, followUp) {
      const d = dataOf(state);
      let conversation: Conversation;
      if (followUp && d.thread) {
        const results = callsIn(lastReply(d.thread)).map((c) => ({ name: c.name, id: c.id, result: c.name === 'choose' ? 'noted: advice only, not played' : 'shown to the player' }));
        conversation = withTurn(d.thread, `${asked ? `The player asks: "${asked}"` : MORE} Answer the player with the say tool: at most four plain sentences.`, results);
      } else {
        conversation = messageFor(d, prompt, turn, turn.seen.board(), `${turn.question!.text}${asked ? `\n\nThe player asks: "${asked}"` : ''}`);
      }
      const reply = await send(d, conversation);
      d.thread = withReply(conversation, reply.parts);
      return { state, text: said(reply.parts) || String(chosen(reply.parts)?.reasoning ?? '').trim(), spend: spendOf(reply) };
    },

    async pickDecks(persona, history: PastGame[], seed): Promise<PacketPick> {
      const texts = o.pick ?? prompt.PICK;
      const d: GeminiSeat = { model: modelFor(persona), system: `${persona.pick}\n\n${texts.system}` };
      let conversation = withTurn({ contents: [] }, pickQuestion(history, texts));
      const pick: PacketPick = { packets: randomPick(seed), play: true, how: 'fallback', calls: 0, ms: 0, cost: 0 };
      for (let attempt = 0; attempt < 2; attempt++) {
        const reply = await send(d, conversation);
        pick.calls++; pick.ms += reply.ms; pick.cost += reply.cost;
        conversation = withReply(conversation, reply.parts);
        const input = (chosen(reply.parts) ?? {}) as { options?: number[]; option?: number; reasoning?: string; say?: string };
        if (input.reasoning) pick.reasoning = input.reasoning;
        if (input.say) pick.say = input.say;
        const note = reminded(reply.parts, NOTE_MAX);
        if (note) pick.note = note;
        const why = chosen(reply.parts) ? checkPick(input) : noAnswer(reply.finishReason);
        if (!why) return { ...pick, packets: input.options!.map((n) => PICKABLE[n - 1]!.id), play: input.option !== 2, how: attempt ? 'retried' : 'asked' };
        (pick.refusals ??= []).push(why);
        conversation = withTurn(conversation, `Your answer was refused: ${why}. Answer again.`, resultsFor(reply.parts, `refused: ${why}`));
      }
      return pick;
    },
  };
}
