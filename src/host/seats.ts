/**
 * Who sits in each seat (v3.5; scratchpad, "Seats"): a person, or Claude playing a persona. A game
 * without seats, as every game saved before v3.5, is two people, and plays exactly as in v3.
 */
import type { PlayerId } from '../engine/types';
import type { ProviderId } from './ai/brain';

/**
 * A seat: a person, or an AI seat playing a persona (`kind: 'claude'` from when Claude was the only
 * provider), played by `provider`, Claude when missing.
 */
export type SeatKind = { kind: 'person' } | { kind: 'claude'; persona: string; provider?: ProviderId };
export type Seats = Record<PlayerId, SeatKind>;

const PERSON: SeatKind = { kind: 'person' };

/** Both seats, a missing one being a person. */
export const seatsOf = (s?: Partial<Seats>): Seats => ({ p1: s?.p1 ?? PERSON, p2: s?.p2 ?? PERSON });

/** Who plays an AI seat. */
export const providerOf = (seat: SeatKind): ProviderId => (seat.kind === 'claude' ? seat.provider ?? 'claude' : 'claude');

/** Whether a seat is an AI's. */
export const isClaude = (s: Seats, p: PlayerId): boolean => s[p].kind === 'claude';

/** How many people share the device: two in v3's games, one against Claude. */
export const people = (s: Seats): number => (['p1', 'p2'] as const).filter((p) => s[p].kind === 'person').length;
