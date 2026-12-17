/**
 * The request for a Gemini seat (`generateContent`): the system instruction, fixed for the game; one
 * user content per decision (the log so far as text parts, one per stretch between calls, then the
 * board, the reminder and the question); and three functions, `choose`, `say` and `remind`, the same
 * fields as Claude's tools. Gemini caches a request's repeated start by itself (implicit caching), so
 * there are no breakpoints: keeping the start the same bytes call after call is what makes it hit.
 *
 * Gemini's replies carry thought signatures on their parts; a retry or a step on the same decision
 * sends the reply back exactly as it came, then a `functionResponse` for each of its calls.
 */
import type { PlayerId } from '../../../engine/types';
import type { DeckNames } from '../decks';
import type { Persona } from '../personas';
import type { Seen } from '../seen';
import * as v1 from './prompts/v1';

/** A version of Gemini's prompt. */
export type GeminiPrompt = typeof v1;
/** The prompt version a Gemini seat plays from. */
export const PROMPT: GeminiPrompt = v1;
export const PROMPTS: Record<string, GeminiPrompt> = { v1 };

export type Part =
  | { text: string; thought?: boolean; thoughtSignature?: string }
  | { functionCall: { name: string; args?: Record<string, unknown>; id?: string }; thoughtSignature?: string }
  | { functionResponse: { name: string; response: { result: string }; id?: string } };

export interface Content { role: 'user' | 'model'; parts: Part[] }

/** One decision's exchange, or the pick's, or the advisor's: Gemini's `contents`. */
export interface Conversation { contents: Content[] }

const ids = (description: string) => ({ type: 'array', items: { type: 'string' }, description });

/** The functions, as Claude's tools but in Gemini's form (no `additionalProperties`: reports say it breaks calls). */
export const FUNCTIONS = [
  {
    name: 'choose',
    description: 'Answer the current question. Fill only the fields that question uses.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        reasoning: { type: 'string', description: 'A few words on why: your plan, or what you are playing around.' },
        option: { type: 'integer', description: 'The number of the option you take (priority, mulligan).' },
        targets: { type: 'array', items: { type: 'array', items: { type: 'string' } }, description: 'One list of ids per target slot of the chosen option.' },
        x: { type: 'integer', description: 'The value of X, in the range the option gives.' },
        sacrifice: ids("Ids of what the option's cost sacrifices."),
        discard: ids("Ids of the cards the option's cost discards."),
        tap: ids("Ids of the creatures the option's cost taps (or that crew)."),
        attackers: ids('Ids of the creatures that attack.'),
        blocks: { type: 'array', items: { type: 'object', properties: { blocker: { type: 'string' }, attacker: { type: 'string' } }, required: ['blocker', 'attacker'] }, description: 'Each blocker with the attacker it blocks.' },
        cards: ids('Ids of the cards chosen (discard, bottom, pick).'),
        options: { type: 'array', items: { type: 'integer' }, description: 'The numbers of the options taken, when a question lets you take several.' },
        order: { type: 'array', items: { type: 'integer' }, description: 'Trigger order: every listed number once, the first put on the stack first.' },
        top: ids('Arrange: the ids that stay on top, top card first.'),
        amounts: { type: 'array', items: { type: 'object', properties: { id: { type: 'string' }, amount: { type: 'integer' } }, required: ['id', 'amount'] }, description: 'Distribute or damage: each id (or "player") with its amount.' },
        say: { type: 'string', description: 'Optional: a short line to your opponent.' },
      },
      required: ['reasoning'],
    },
  },
  {
    name: 'say',
    description: 'Reply to your opponent in the chat, without making a move.',
    parametersJsonSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
  },
  {
    name: 'remind',
    description: 'Set your reminder: one line (at most 200 characters) for something you mean to do but can\'t do yet. It replaces the last one; an empty text clears it. Never a record of what happened.',
    parametersJsonSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
  },
] as const;

/** The system instruction, as Claude's v13 has it: the persona and who's who, the rules, the app, how to answer, the notation, the decks, the seat's own cards. */
export function system(seen: Seen, me: PlayerId, persona: Persona, prompt: GeminiPrompt = PROMPT, decks?: DeckNames): string {
  const opp = me === 'p1' ? 'p2' : 'p1';
  const who = `Your name in this game is ${seen.name(me)} [${me}]; your opponent is ${seen.name(opp)} [${opp}].`;
  const named = decks ? [prompt.DECKS(decks)] : [];
  return [`${persona.play} ${who}`, prompt.RULES, prompt.APP, prompt.ANSWERING, prompt.NOTATION, ...named, `${prompt.HIDDEN_DECK.reference}\n${seen.ownCards()}`].join('\n\n');
}

/**
 * The most a reply may write, thinking included: well above any answer, so a hard decision has room
 * to finish; a reply cut off before its answer is paid for and lost.
 */
export const MAX_TOKENS = 16_000;

/** What a reply that stopped before answering is told, so the retry knows why. */
export const noAnswer = (finishReason: string): string =>
  finishReason === 'MAX_TOKENS' ? `Your reply ran out of room (${MAX_TOKENS} tokens) before it answered: think more briefly and answer with the choose tool`
    : finishReason === 'MALFORMED_FUNCTION_CALL' ? 'Your call to the choose tool was malformed: call it again with valid fields' : 'Answer with the choose tool';

/** Gemini's generation settings: the reply's limit, and the thinking level when one is set. */
export interface GenerationConfig { maxOutputTokens: number; thinkingConfig?: { thinkingLevel: string } }

/** The request body. */
export function request(systemText: string, c: Conversation, maxTokens = MAX_TOKENS) {
  const generationConfig: GenerationConfig = { maxOutputTokens: maxTokens };
  return {
    systemInstruction: { parts: [{ text: systemText }] },
    contents: c.contents,
    tools: [{ functionDeclarations: FUNCTIONS }],
    toolConfig: { functionCallingConfig: { mode: 'AUTO' as const } },
    generationConfig,
  };
}

/** The result of one function call, sent back before the next text. */
export interface CallResult { name: string; id?: string | undefined; result: string }

/** The conversation with the next user content: the results of the model's last calls first, then the text. */
export function withTurn(c: Conversation, text: string, results: CallResult[] = []): Conversation {
  const parts: Part[] = results.map((r) => ({ functionResponse: { name: r.name, response: { result: r.result }, ...(r.id ? { id: r.id } : {}) } }));
  parts.push({ text });
  return { contents: [...c.contents, { role: 'user', parts }] };
}

/** The conversation with the model's reply added, exactly as it came (its thought signatures with it). */
export const withReply = (c: Conversation, parts: Part[]): Conversation => ({ contents: [...c.contents, { role: 'model', parts }] });
