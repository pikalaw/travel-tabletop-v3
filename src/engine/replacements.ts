/**
 * Replacement effects (CR 614), in one place: what each event becomes before it happens. The pool's
 * replacements are of three kinds:
 *
 * - A permanent's own, as it enters (614.1c–d, 614.12): enters tapped, with counters, choosing a colour.
 * - Static abilities of permanents (614.1a): "that many plus one" counters (Solid Ground), untapping
 *   in every untap step (Bender's Waterskin).
 * - Where a card goes instead (614.6): exiled if it would die (Combustion Technique), exiled as it
 *   leaves the stack (flashback, Storm of Memories).
 *
 * Competing replacements apply in a fixed order, the object's own first and then by timestamp
 * (616.1 lets the affected player choose; for every pair the pool can produce the result is the
 * same, see the technical design). A permanent that has lost its abilities has no replacements.
 */
import type { Replacement } from './abilities';
import { view } from './characteristics';
import type { GameObject, GameState, ObjectId } from './types';

/** A permanent's own replacement effects (its script's), unless it has lost its abilities. */
export function ownReplacements(s: GameState, o: GameObject): Replacement[] {
  if (o.zone === 'battlefield' && view(s)(o).abilitiesRemoved) return [];
  return (s.setup.cards[o.card]?.script?.replacements ?? []).map((r) => r.replace);
}

/** Replacement effects of permanents on the battlefield, each with its source, in timestamp order. */
export function replacementsInForce(s: GameState): { replace: Replacement; source: GameObject }[] {
  return s.zones.battlefield.map((id) => s.objects[id]!).sort((a, b) => a.timestamp - b.timestamp)
    .flatMap((source) => ownReplacements(s, source).map((replace) => ({ replace, source })));
}

/** Where a card goes instead of `to` as it leaves its zone (614.6): `dies` when it's a creature going to the graveyard from the battlefield. */
export function destinationInstead<Z extends string>(s: GameState, o: GameObject, to: Z, dies = false): Z | 'exile' {
  // 702.34a: a spell cast with flashback is exiled instead of going anywhere else as it leaves the stack.
  if (o.zone === 'stack' && o.exileFromStack && to !== 'stack') return 'exile';
  // "If that creature would die this turn, exile it instead."
  if (dies && s.effects.some((e) => e.effect.exileIfWouldDie && e.affected.includes(o.id))) return 'exile';
  return to;
}

/** "Untaps during each other player's untap step" (Bender's Waterskin). */
export const untapsEveryUntapStep = (s: GameState, o: GameObject) => ownReplacements(s, o).some((r) => 'untapsEachUntapStep' in r);

/** "As it enters, choose a color other than red": the colours to choose from, if it asks. */
export function entersChoosingColor(s: GameState, id: ObjectId) {
  for (const r of ownReplacements(s, s.objects[id]!)) if ('entersChoosingColor' in r) return r.entersChoosingColor;
  return undefined;
}
