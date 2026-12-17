/**
 * The advisor (PRD, "The advisor"): an AI advising the person, in a game against an AI seat, on the
 * decision in front of them. It is a seat on the person's side, with the provider's advisor texts in
 * its persona's place, so it sees exactly what the person sees (`Seen`: their hand, the board, the log
 * with their private lines; their own deck, and the opponent's cards once public). The opponent's
 * seat never sees the advice: it lives here, apart from that seat's chat and log.
 */
import type { GameState, PlayerId } from '../../engine/types';
import type { Move } from '../controller';
import type { Brain } from './brain';
import { ADVISOR_PERSONA } from './personas';
import { ask as question } from './questions';
import { decide, newSeat, stateOf, turnFor, type Seat } from './seat';

/** An advisor for `me`, the person, in this game. */
export const newAdvisor = (s: GameState, me: PlayerId, brain: Brain): Seat => newSeat(s, me, ADVISOR_PERSONA, brain);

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

/** The advisor's side of a game: its seat, the advice so far, and which decision its last advice was on. */
export interface AdvisorSave {
  seat: Seat;
  lines: AdviceLine[];
  /** The decision (the state's `seq`) the last advice was on: a follow-up on it goes on from that advice. */
  thread?: { seq: number };
}

export const newAdvisorSave = (s: GameState, me: PlayerId, brain: Brain): AdvisorSave => ({ seat: newAdvisor(s, me, brain), lines: [] });

/** What the advisor costs so far, in dollars. */
export const adviceCost = (a: AdvisorSave | undefined): number => (a?.lines ?? []).reduce((n, l) => n + l.cost, 0);

/** The thread's state is the decision in front of the person: any other state starts afresh. */
export const threadOn = (a: AdvisorSave | undefined, s: GameState): boolean => !!a?.thread && a.thread.seq === s.seq;

/**
 * Asks the advisor about the person's decision now. The first ask on a decision is "What should I
 * do?" (or the person's own question); after that, the person's question, or "Tell me more" when
 * empty, goes on from the advice so far. Returns the advice, kept as a line; null when the advisor
 * said nothing.
 */
export async function askAdvisor(a: AdvisorSave, s: GameState, brain: Brain, asked = ''): Promise<string | null> {
  const ask = asked.trim();
  const state = stateOf(a.seat);
  // Saved before providers, the thread's exchange was kept here: it's Claude's, and goes into its state.
  const old = a.thread as { seq: number; conversation?: unknown } | undefined;
  if (old?.conversation) { (state.data as { thread?: unknown }).thread = old.conversation; a.thread = { seq: old.seq }; }
  const followUp = threadOn(a, s);
  const q = question(s);
  if (!followUp && !q) return null;
  const turn = turnFor(a.seat, s, q ? { question: { q, text: '' } } : {});
  if (turn.question) turn.question.text = turn.seen.question(turn.question.q);
  const said = await brain.advise(state, turn, ask, followUp);
  a.seat.brain = said.state;
  a.thread = { seq: s.seq };
  a.lines.push({ at: s.events.length, turn: s.turn, ask, text: said.text, cost: said.spend.dollars });
  return said.text || null;
}
