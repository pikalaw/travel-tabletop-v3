/**
 * The advisor (PRD, "The advisor"): Claude advising the person, in a game against Claude, on the
 * decision in front of them. It is a seat on the person's side, with no persona but the advisor's
 * prompt, so it sees exactly what the person sees (the seat's view: their hand, the board, the log
 * with their private lines; their own deck, and the opponent's cards once public). Claude's own seat
 * never sees the advice: it lives here, apart from Claude's chat and log.
 */
import type { GameState, PlayerId } from '../../engine/types';
import type { Move } from '../controller';
import type { Persona } from './personas';
import { PROMPT, request, withReply, withTurn, type Block, type Conversation, type ToolResult } from './prompt';
import * as ADVISOR from './prompts/advisor-v1';
import type { Prompt } from './prompts';
import { ask as question, questionText } from './questions';
import { chooseCall, decide, messageFor, newSeat, sayText, toolUses, type Brain, type Seat } from './seat';
import { seatView } from './view';

/** The advisor in a seat's persona slot. */
export const advisorPersona = (prompt: { PLAY: string; SHORT: string } = ADVISOR): Persona => ({
  id: 'advisor', name: 'Advisor', model: 'claude-sonnet-5-5', play: prompt.PLAY, short: prompt.SHORT, pick: '',
});

/** An advisor for `me`, the person, in this game. */
export const newAdvisor = (s: GameState, me: PlayerId, game: Prompt = PROMPT): Seat => newSeat(s, me, advisorPersona(), game);

/**
 * The advice on `me`'s decision now, as the scoring runs take it: the option the advisor would take,
 * and what it says to the person (its reasoning when it said nothing).
 */
export async function advise(seat: Seat, s: GameState, brain: Brain): Promise<{ move: Move; text: string; cost: number }> {
  const move = await decide(seat, s, brain);
  const rec = seat.records.at(-1)!;
  return { move, text: (rec.say ?? rec.reasoning ?? '').trim(), cost: rec.cost };
}

/** One piece of advice, kept as a private log line of the person's: what they asked ('' for "What should I do?"), and the answer. */
export interface AdviceLine { at: number; turn: number; ask: string; text: string; cost: number }

/** The advisor's side of a game: its seat (system text, log cuts), the advice so far, and the thread on the decision in front of the person. */
export interface AdvisorSave {
  seat: Seat;
  lines: AdviceLine[];
  /** The exchange on one decision (the state's `seq`): a follow-up goes on from it, so most of it is read from the cache. */
  thread?: { seq: number; conversation: Conversation };
}

export const newAdvisorSave = (s: GameState, me: PlayerId): AdvisorSave => ({ seat: newAdvisor(s, me), lines: [] });

/** What the advisor costs so far, in dollars. */
export const adviceCost = (a: AdvisorSave | undefined): number => (a?.lines ?? []).reduce((n, l) => n + l.cost, 0);

/** The thread's state is the decision in front of the person: any other state starts afresh. */
export const threadOn = (a: AdvisorSave | undefined, s: GameState): boolean => !!a?.thread && a.thread.seq === s.seq;

const MORE = 'Tell me more: walk me through the reasoning, and what you would do if the opponent answers it.';

/**
 * Asks the advisor about the person's decision now. The first ask on a decision is "What should I
 * do?" (or the person's own question); after that, the person's question, or "Tell me more" when
 * empty, goes on in the same thread, with the same board and the advice so far. Returns the advice,
 * kept as a line; null when the advisor said nothing.
 */
export async function askAdvisor(a: AdvisorSave, s: GameState, brain: Brain, asked = ''): Promise<string | null> {
  const ask = asked.trim();
  let conversation: Conversation;
  if (threadOn(a, s)) {
    const last = a.thread!.conversation.messages.at(-1)!.content;
    const results: ToolResult[] = toolUses(last).map((u) => ({ toolUseId: u.id, result: u.name === 'choose' ? 'noted: advice only, not played' : 'shown to the player' }));
    conversation = withTurn(a.thread!.conversation, `${ask ? `The player asks: "${ask}"` : MORE} Answer the player with the say tool: at most four plain sentences.`, results);
  } else {
    const q = question(s);
    if (!q) return null;
    const asks = ask ? `\n\nThe player asks: "${ask}"` : '';
    conversation = messageFor(a.seat, s, seatView(s, a.seat.me), `${questionText(s, q)}${asks}`);
  }
  const reply = await brain(request(a.seat.persona.model, a.seat.system, conversation));
  a.thread = { seq: s.seq, conversation: withReply(conversation, reply.content as Block[]) };
  const text = sayText(reply.content) || (chooseCall(reply.content)?.input.reasoning ?? '').trim();
  a.lines.push({ at: s.events.length, turn: s.turn, ask, text, cost: reply.cost });
  return text || null;
}
