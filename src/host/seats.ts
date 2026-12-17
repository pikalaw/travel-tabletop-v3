/**
 * Who sits in each seat (v3.5; scratchpad, "Seats"): a person, or a bot, Claude or Gemini, playing a
 * persona, with the model and prompt version it plays on. A game without seats, as every game saved
 * before v3.5, is two people, and plays exactly as in v3.
 */
import type { PlayerId } from '../engine/types';
import type { ProviderId, ThinkingLevel } from './ai/brain';
import { persona as personaById, type Persona } from './ai/personas';

/**
 * A bot's seat: `kind` is the provider that plays it, with the model, prompt version and thinking level
 * it plays on. Saved before these were recorded, it has none of them (thinking: the model's default).
 */
export interface BotSeat { kind: ProviderId; persona: string; model?: string; prompt?: string; thinking?: ThinkingLevel }
export type SeatKind = { kind: 'human' } | BotSeat;
export type Seats = Record<PlayerId, SeatKind>;

/**
 * A seat as saved: also the kinds of games saved before, `person` for a human and `claude` for any
 * bot, with `provider` naming Gemini when it played.
 */
export type SavedSeat = SeatKind | { kind: 'person' } | { kind: 'claude'; persona: string; provider?: ProviderId; model?: string; prompt?: string };

const HUMAN: SeatKind = { kind: 'human' };

/** A saved seat as a seat: a missing one is a human. */
export function seatOf(s?: SavedSeat): SeatKind {
  if (!s || s.kind === 'person' || s.kind === 'human') return HUMAN;
  const { provider, ...rest } = s as BotSeat & { provider?: ProviderId };
  return { ...rest, kind: provider ?? s.kind };
}

/** Both seats, a missing one being a human. */
export const seatsOf = (s?: Partial<Record<PlayerId, SavedSeat>>): Seats => ({ p1: seatOf(s?.p1), p2: seatOf(s?.p2) });

/** Whether a seat is a bot's. */
export const isBot = (s: Seats, p: PlayerId): boolean => s[p].kind !== 'human';

/** The bot seat's provider, or null for a human. */
export const providerOf = (seat: SeatKind): ProviderId | null => (seat.kind === 'human' ? null : seat.kind);

/** How many people share the device: two in v3's games, one against a bot. */
export const people = (s: Seats): number => (['p1', 'p2'] as const).filter((p) => s[p].kind === 'human').length;

/**
 * The persona a bot seat plays, on the model the seat records (a seat saved without one plays on its
 * provider's model for the persona). A human's seat has none: the Teacher stands in, never asked.
 */
export function botPersona(seat: SeatKind, storage: Pick<Storage, 'getItem'>): Persona {
  const persona = personaById(seat.kind === 'human' ? 'teacher' : seat.persona, storage);
  return seat.kind !== 'human' && seat.model ? { ...persona, brain: { provider: seat.kind, model: seat.model } } : persona;
}
