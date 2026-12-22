/**
 * What plays an AI seat (technical design, "AI seats and providers"): one `Brain` per provider. The
 * shared seat (`seat.ts`) owns what the seat may know (`Seen`), what counts as an answer (`toChoice`),
 * the refusal loop and the records; a provider owns how its model is asked: its prompt versions, tool
 * schemas, thread, caching, API client and prices. A provider is made with its key and budget, so
 * none of that passes through here.
 */
import type { PlayerId } from '../../engine/types';
import type { DeckNames } from './decks';
import type { PacketPick, PastGame } from './packets';
import type { Persona } from './personas';
import type { Answer, Question } from './questions';
import type { ChatLine } from './seat';
import type { Seen } from './seen';

export type ProviderId = 'claude' | 'gemini';

/** Each provider's name, wherever the service rather than the persona is meant (cost, failures, Settings). */
export const PROVIDER_NAMES: Record<ProviderId, string> = { claude: 'Claude', gemini: 'Gemini' };

/**
 * A provider's state for one seat in one game: its prompt version and whatever it keeps between calls
 * (Claude's system text, log cuts and the exchange on the decision in hand). Saved with the game,
 * read only by the provider that wrote it.
 */
export interface BrainState {
  provider: ProviderId;
  /** The model it plays on (a state saved before this keeps it in `data`: see `playedBy`). */
  model?: string;
  /** The provider's prompt version. */
  version: string;
  data: unknown;
}

/**
 * How hard a bot thinks: Claude's effort (`output_config.effort`) or Gemini's thinking level
 * (`thinkingLevel`). Set in Settings per provider, read when a game starts and kept in its seat.
 */
export type ThinkingLevel = 'low' | 'medium' | 'high';
export const THINKING_LEVELS: ThinkingLevel[] = ['low', 'medium', 'high'];

/** Who played a seat, for the screen and the game record: the provider, its model and its prompt version. */
export interface PlayedBy { provider: ProviderId; model: string; prompt: string }

export function playedBy(b: BrainState): PlayedBy {
  return { provider: b.provider, model: b.model ?? (b.data as { model?: string } | null)?.model ?? 'unrecorded', prompt: b.version };
}

/** One call's input: what the seat may know now, and what it's asked. Nothing else reaches a provider. */
export interface Turn {
  seen: Seen;
  /** The chat so far, both ways, oldest first: it goes in the log where it was said. */
  chat: ChatLine[];
  /** The seat's reminder in force: the line it set, and the turn it set it. */
  reminder: { text: string; turn: number } | null;
  /** The decision asked, with its text as the seat's records keep it. Absent for a chat reply. */
  question?: { q: Question; text: string };
  /** The last answer on this decision was refused, and why: the provider tells its model. */
  refused?: string;
  /** The step-by-step fallback: the one part of the answer asked for now. */
  step?: string;
}

/** A decision's answer, as the provider read it from its model's reply, and what the call cost. */
export interface Decided {
  state: BrainState;
  /** The answer, with the model's reasoning and words as it gave them; absent when it gave none. */
  answer?: Answer & { reasoning?: string; say?: string };
  /** Why there is no answer, in words for the model's next try ("ran out of room"). */
  noAnswer?: string;
  /** What the seat says with this reply. */
  say?: string;
  /** A change to the reminder: the line, '' to clear it, or undefined when unchanged. */
  reminder?: string;
  spend: Spend;
}

/** A chat reply or a piece of advice: its text ('' when nothing was said). */
export interface Said { state: BrainState; text: string; spend: Spend }

/** What a call cost. `usage` is the provider's own token report, kept in the records as it came. */
export interface Spend { dollars: number; ms: number; usage: unknown }

/** What a seat begins with: who it is, how its packets were picked, and what it may know. */
export interface SeatStart { me: PlayerId; persona: Persona; seen: Seen; decks?: DeckNames | undefined }

export interface Brain {
  readonly provider: ProviderId;
  /** The prompt version a seat started now plays on. */
  readonly version: string;
  /** How hard it thinks, when set; else the model's default. */
  readonly thinking?: ThinkingLevel;
  /** The model a persona plays on with this provider. */
  modelFor(persona: Persona): string;
  /** A seat's start: the provider writes its fixed text from the persona and what the seat may know. */
  start(seat: SeatStart): BrainState;
  /** One call on a decision. It never checks legality: the shared seat does, and asks again with `refused`. */
  decide(state: BrainState, turn: Turn): Promise<Decided>;
  /** A reply to the chat when no question is open. */
  chat(state: BrainState, turn: Turn): Promise<Said>;
  /**
   * The advisor: advice on the decision in `turn`, the person's own question in `asked` ('' for
   * "What should I do?"). With `followUp`, it goes on from the advice just given on the same decision.
   */
  advise(state: BrainState, turn: Turn, asked: string, followUp: boolean): Promise<Said>;
  /** The persona's three packets and play or draw, given its past games against this person. */
  pickDecks(persona: Persona, history: PastGame[], seed: number): Promise<PacketPick>;
}

/** Failures, in the terms the app shows; every provider throws these. */
export class BrainError extends Error {
  /** Seconds the server asked us to wait before retrying. */
  retryAfter: number | undefined;
  constructor(readonly kind: 'network' | 'auth' | 'rate' | 'overloaded' | 'server' | 'request' | 'budget', message: string, readonly status?: number) { super(message); }
}

/** A running total against a dollar limit (scratchpad D25). */
export class Meter {
  spent = 0;
  calls = 0;
  constructor(readonly budget = Infinity) {}
  add(dollars: number) { this.spent += dollars; this.calls++; }
  get left() { return this.budget - this.spent; }
}
