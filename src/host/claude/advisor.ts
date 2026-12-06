/**
 * The advisor (PRD, "The advisor"): Claude advising the person, in a game against Claude, on the
 * decision in front of them. It is a seat on the person's side, with no persona but the advisor's
 * prompt, so it sees exactly what the person sees (the seat's view: their hand, the board, the log
 * with their private lines; their own deck, and the opponent's cards once public). Its answer is the
 * option it would take, never played, and the advice the person reads.
 */
import type { GameState, PlayerId } from '../../engine/types';
import type { Persona } from './personas';
import { PROMPT } from './prompt';
import * as ADVISOR from './prompts/advisor-v1';
import type { Prompt } from './prompts';
import { decide, newSeat, type Brain, type Seat } from './seat';
import type { Move } from '../controller';

/** The advisor in a seat's persona slot. */
export const advisorPersona = (prompt: { PLAY: string; SHORT: string } = ADVISOR): Persona => ({
  id: 'advisor', name: 'Advisor', model: 'claude-sonnet-5-5', play: prompt.PLAY, short: prompt.SHORT, pick: '',
});

/** An advisor for `me`, the person, in this game. */
export const newAdvisor = (s: GameState, me: PlayerId, game: Prompt = PROMPT): Seat => newSeat(s, me, advisorPersona(), game);

/**
 * The advice on `me`'s decision now: the option the advisor would take, and what it says to the
 * person (its reasoning when it said nothing). Kept in the advisor's records, with its cost.
 */
export async function advise(seat: Seat, s: GameState, brain: Brain): Promise<{ move: Move; text: string; cost: number }> {
  const move = await decide(seat, s, brain);
  const rec = seat.records.at(-1)!;
  return { move, text: (rec.say ?? rec.reasoning ?? '').trim(), cost: rec.cost };
}
