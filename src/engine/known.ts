import type { GameState, ObjectId, PlayerId } from './types';
import { zoneOf } from './state';

/**
 * What a player knows of their own library's order: the cards they have seen at its top and at its
 * bottom, in order. Kept as the ids seen (`PlayerState.known`) and checked against the library as it
 * is whenever asked, so a draw, a mill or a card put there unseen needs no bookkeeping of its own:
 * what's known is the unbroken run of seen cards from each end. Only seeing and shuffling update it.
 */

/** The cards a player knows on top of their library, top first. */
export const knownTop = (s: GameState, p: PlayerId): ObjectId[] => run([...s.zones[zoneOf(p, 'library')]].reverse(), s.players[p].known.top);

/** The cards a player knows at the bottom of their library, bottom first. */
export const knownBottom = (s: GameState, p: PlayerId): ObjectId[] => run(s.zones[zoneOf(p, 'library')], s.players[p].known.bottom);

/** The unbroken run of seen cards from one end of the library: those still there, in the order seen. */
function run(fromEnd: ObjectId[], seen: ObjectId[]): ObjectId[] {
  const there = seen.filter((id) => fromEnd.includes(id));
  const out: ObjectId[] = [];
  for (let i = 0; i < there.length && fromEnd[i] === there[i]; i++) out.push(there[i]!);
  return out;
}

/** The player has seen these cards on top of their library, top first, above what they knew there. */
export function seeTop(s: GameState, p: PlayerId, ids: ObjectId[]): void {
  const k = s.players[p].known;
  k.top = [...ids, ...knownTop(s, p).filter((id) => !ids.includes(id))];
}

/** The player has seen these cards at the bottom of their library, bottom first, below what they knew there. */
export function seeBottom(s: GameState, p: PlayerId, ids: ObjectId[]): void {
  const k = s.players[p].known;
  k.bottom = [...ids, ...knownBottom(s, p).filter((id) => !ids.includes(id))];
}

/** A shuffle: nothing of the order is known. */
export function forget(s: GameState, p: PlayerId): void {
  s.players[p].known = { top: [], bottom: [] };
}
