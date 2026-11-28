/**
 * What happened this turn (GameState.thisTurn), in order: "if you attacked this turn", "your second
 * card each turn", "the first creature spell you cast each turn". Effects note facts as they
 * happen; conditions and amounts ask about them. The list starts empty each turn.
 */
import type { GameState, TurnFact } from './types';

/** Notes something that happened this turn. */
export const record = (s: GameState, fact: TurnFact) => { s.thisTurn.push(fact); };

/** This turn's facts of one kind, matching `where`. */
export function happened<K extends TurnFact['kind']>(s: GameState, kind: K, where: (f: Extract<TurnFact, { kind: K }>) => boolean = () => true): Extract<TurnFact, { kind: K }>[] {
  return s.thisTurn.filter((f): f is Extract<TurnFact, { kind: K }> => f.kind === kind && where(f as Extract<TurnFact, { kind: K }>));
}

