import { describe, expect, it } from 'vitest';
import { answer } from '../../src/engine/engine';
import type { Move } from '../../src/host/controller';
import { ask } from '../../src/host/claude/questions';
import { POSITIONS } from '../../scripts/positions';

/** For each position: a right answer and a wrong one, by name of the objects. */
const answers: Record<string, { right: (i: Record<string, string>) => Move; wrong: (i: Record<string, string>) => Move }> = {
  'lethal attack': { right: (i) => ({ kind: 'attack', attackers: [i.soldier!, i.guard!] }), wrong: (i) => ({ kind: 'attack', attackers: [i.soldier!] }) },
  'must block': { right: (i) => ({ kind: 'block', blocks: [{ blocker: i.wall!, attacker: i.moose! }] }), wrong: () => ({ kind: 'block', blocks: [] }) },
  'good trade': { right: (i) => ({ kind: 'block', blocks: [{ blocker: i.sloth!, attacker: i.guard! }] }), wrong: () => ({ kind: 'block', blocks: [] }) },
  'no pointless chump': { right: () => ({ kind: 'block', blocks: [] }), wrong: (i) => ({ kind: 'block', blocks: [{ blocker: i.guard!, attacker: i.cows! }] }) },
  'bad attack': { right: () => ({ kind: 'attack', attackers: [] }), wrong: (i) => ({ kind: 'attack', attackers: [i.scout!] }) },
  'removal target': { right: (i) => ({ kind: 'cast', object: i.shot!, targets: [[i.rhino!]] }), wrong: (i) => ({ kind: 'cast', object: i.shot!, targets: [[i.scout!]] }) },
  'flash blocker': { right: () => ({ kind: 'pass' }), wrong: () => ({ kind: 'passAhead', until: 'combat' }) },
  'land drop': { right: (i) => ({ kind: 'play', object: i.land! }), wrong: () => ({ kind: 'pass' }) },
};

describe('test positions', () => {
  it('every position has a right and a wrong answer here', () => {
    expect(Object.keys(answers).sort()).toEqual(POSITIONS.map((p) => p.name).sort());
  });
  for (const p of POSITIONS) {
    it(`${p.name}: Claude is asked, the right answer is legal and scores good, the wrong one bad`, () => {
      const { s, ids } = p.build();
      expect(s.decision?.player).toBe(p.claude);
      expect(ask(s)).not.toBeNull();
      const { right, wrong } = answers[p.name]!;
      for (const m of [right(ids), wrong(ids)]) { const c = m.kind === 'passAhead' ? { kind: 'pass' as const } : m; expect('refused' in answer(s, c) ? answer(s, c) : 'legal').toBe('legal'); }
      expect(p.good(right(ids), ids, s)).toBe(true);
      expect(p.good(wrong(ids), ids, s)).toBe(false);
    });
  }
});
