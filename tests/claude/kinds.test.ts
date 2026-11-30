/** Every kind of question (v3.5 M2 task 3): asked, worded, and answered back into a choice the engine takes. */
import { describe, expect, it } from 'vitest';
import { answer } from '../../src/engine/engine';
import type { Choice, GameState } from '../../src/engine/types';
import { ask, questionText, toChoice, type Answer } from '../../src/host/claude/questions';
import { act, decisionIs, passUntil } from '../engine-support';
import { board, lands, named, passBoth } from '../cards/harness';
import { randomGameStates } from './games';

const legal = (s: GameState, a: Answer) => {
  const c = toChoice(ask(s)!, a);
  if ('error' in c) return c.error;
  const r = answer(s, c as Choice);
  return 'refused' in r ? r.refused : null;
};

describe('every kind of question', () => {
  it('asks every decision the random games reach: none is left to a safe default', () => {
    const kinds = new Set<string>();
    for (const seed of [1, 8, 9, 11, 12]) {
      for (const s of randomGameStates(seed)) {
        if (!s.decision) continue;
        kinds.add(s.decision.kind);
        const q = ask(s);
        expect(q, s.decision.kind).not.toBeNull();
        expect(questionText(s, q!)).toMatch(/^Question \(/);
      }
    }
    expect([...kinds].sort()).toEqual(['arrange', 'attackers', 'blockers', 'bottom', 'chooseColor', 'choose', 'damage', 'discard', 'legend', 'mulligan', 'may', 'payOrElse', 'pick', 'priority', 'triggerOrder', 'triggerTargets'].sort());
  }, 300_000);

  it('distribute: amounts among the creatures offered, all of the total', () => {
    const { s, ids } = board({ p1: lands(4, 'Island'), p2: ['Komodo Rhino', 'Capital Guard'], hand1: ['Crashing Wave'] });
    const t = passUntil(passBoth(act(s, { kind: 'cast', object: ids.hand1[0]!, x: 2, targets: [[ids.p2[0]!, ids.p2[1]!]] })), decisionIs('distribute'));
    expect(questionText(t, ask(t)!)).toMatch(/Question \(distribute\): .*exactly 3 in all/);
    expect(legal(t, { amounts: [{ id: ids.p2[0]!, amount: 2 }, { id: ids.p2[1]!, amount: 1 }] })).toBeNull();
    expect(legal(t, { amounts: [{ id: ids.p2[0]!, amount: 2 }] })).toMatch(/all 3/);
  });

  it("cast-for-free: don't, or each way to cast it, with its targets", () => {
    const { s, ids } = board({ p1: ['Capital Guard', ...lands(5)], graveyard1: ['Cunning Maneuver'], hand1: ['Storm of Memories'] });
    const t = passUntil(act(s, { kind: 'cast', object: ids.hand1[0]! }), decisionIs('castFree'));
    const text = questionText(t, ask(t)!);
    expect(text).toMatch(/1\. Don't cast\n {2}2\. Cast Cunning Maneuver/);
    expect(legal(t, { option: 1 })).toBeNull();
    expect(legal(t, { option: 2, targets: [[ids.p1[0]!]] })).toBeNull();
    expect(named(t, 'Cunning Maneuver', 'p1.exile')).toHaveLength(1);
  });
});
