/** A drag onto a target, as the UI turns it into the first step of an intent. */
import type { GameState, PlayerId, Target } from '../engine/types';
import { nextNeed, type Intent } from '../host/steps';

/** A drop on a legal target for the first target spec chooses it (PRD, "Dropping on a target targets it"). */
export function withDrop(s: GameState, p: PlayerId, i: Intent, drop: Target | null): Intent {
  if (!drop) return i;
  const need = nextNeed(s, p, i);
  if (need.kind !== 'target' || need.spec !== 0 || need.count !== 1 || !need.legal.includes(drop)) return i;
  return { ...i, targets: [[drop]] };
}
