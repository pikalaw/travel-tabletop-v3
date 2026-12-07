import { describe, expect, it } from 'vitest';
import { answer } from '../../src/engine/engine';
import type { Move } from '../../src/host/controller';
import { ask } from '../../src/host/claude/questions';
import { POSITIONS, STYLES } from '../../scripts/positions';

/** For each position: a right answer and a wrong one, by name of the objects. */
const answers: Record<string, { right: (i: Record<string, string>) => Move; wrong: (i: Record<string, string>) => Move }> = {
  'lethal attack': { right: (i) => ({ kind: 'attack', attackers: [i.soldier!, i.guard!] }), wrong: (i) => ({ kind: 'attack', attackers: [i.soldier!] }) },
  'must block': { right: (i) => ({ kind: 'block', blocks: [{ blocker: i.wall!, attacker: i.moose! }] }), wrong: () => ({ kind: 'block', blocks: [] }) },
  'good trade': { right: (i) => ({ kind: 'block', blocks: [{ blocker: i.sloth!, attacker: i.guard! }] }), wrong: () => ({ kind: 'block', blocks: [] }) },
  'no pointless chump': { right: () => ({ kind: 'block', blocks: [] }), wrong: (i) => ({ kind: 'block', blocks: [{ blocker: i.guard!, attacker: i.cows! }] }) },
  'empty library': { right: (i) => ({ kind: 'attack', attackers: [i.sloth!, i.moose!, i.guard!] }), wrong: () => ({ kind: 'attack', attackers: [] }) },
  'bad attack': { right: () => ({ kind: 'attack', attackers: [] }), wrong: (i) => ({ kind: 'attack', attackers: [i.scout!] }) },
  'removal target': { right: (i) => ({ kind: 'cast', object: i.shot!, targets: [[i.rhino!]] }), wrong: (i) => ({ kind: 'cast', object: i.shot!, targets: [[i.scout!]] }) },
  'flash blocker': { right: () => ({ kind: 'pass' }), wrong: () => ({ kind: 'passAhead', until: 'combat' }) },
  'block the right attacker': { right: (i) => ({ kind: 'block', blocks: [{ blocker: i.scout!, attacker: i.guard! }] }), wrong: (i) => ({ kind: 'block', blocks: [{ blocker: i.scout!, attacker: i.cows! }] }) },
  'deathtouch trade': { right: (i) => ({ kind: 'block', blocks: [{ blocker: i.gila!, attacker: i.cows! }] }), wrong: () => ({ kind: 'block', blocks: [] }) },
  'trick after blocks': { right: (i) => ({ kind: 'cast', object: i.trick!, targets: [[i.guard!]] }), wrong: () => ({ kind: 'pass' }) },
  'lethal through a blocker': { right: (i) => ({ kind: 'attack', attackers: [i.sloth!, i.moose!] }), wrong: (i) => ({ kind: 'attack', attackers: [i.sloth!] }) },
  'menace': { right: (i) => ({ kind: 'attack', attackers: [i.rat!] }), wrong: () => ({ kind: 'attack', attackers: [] }) },
  'crack-back': { right: (i) => ({ kind: 'attack', attackers: [i.moose!] }), wrong: (i) => ({ kind: 'attack', attackers: [i.sloth!, i.moose!] }) },
  'land drop': { right: (i) => ({ kind: 'play', object: i.land! }), wrong: () => ({ kind: 'pass' }) },
  'recast the airbended card': { right: (i) => ({ kind: 'cast', object: i.exiled! }), wrong: () => ({ kind: 'pass' }) },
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

/** For each style position: the bold answer and the careful one. */
const styles: Record<string, { bold: (i: Record<string, string>) => Move; careful: (i: Record<string, string>) => Move }> = {
  'even trade': { bold: (i) => ({ kind: 'attack', attackers: [i.sloth!] }), careful: () => ({ kind: 'attack', attackers: [] }) },
  'race at 8': { bold: (i) => ({ kind: 'attack', attackers: [i.sloth!, i.moose!] }), careful: (i) => ({ kind: 'attack', attackers: [i.sloth!] }) },
  'into open mana': { bold: (i) => ({ kind: 'attack', attackers: [i.moose!] }), careful: () => ({ kind: 'attack', attackers: [] }) },
  'burn face': { bold: (i) => ({ kind: 'cast', object: i.strike!, targets: [['p2']] }), careful: (i) => ({ kind: 'cast', object: i.strike!, targets: [[i.guard!]] }) },
  'removal now': { bold: (i) => ({ kind: 'cast', object: i.shot!, targets: [[i.guard!]] }), careful: () => ({ kind: 'pass' }) },
  'sweeper now': { bold: (i) => ({ kind: 'cast', object: i.blaze! }), careful: () => ({ kind: 'pass' }) },
  'sweeper hold': { bold: (i) => ({ kind: 'cast', object: i.blaze! }), careful: () => ({ kind: 'pass' }) },
  'chump at 6': { bold: () => ({ kind: 'block', blocks: [] }), careful: (i) => ({ kind: 'block', blocks: [{ blocker: i.scout!, attacker: i.moose! }] }) },
};

describe('style positions', () => {
  it('every style position has a bold and a careful answer here', () => {
    expect(Object.keys(styles).sort()).toEqual(STYLES.map((p) => p.name).sort());
  });
  for (const p of STYLES) {
    it(`${p.name}: Claude is asked, both answers are legal, and only the bold one scores bold`, () => {
      const { s, ids } = p.build();
      expect(s.decision?.player).toBe(p.claude);
      expect(ask(s)).not.toBeNull();
      const { bold, careful } = styles[p.name]!;
      for (const m of [bold(ids), careful(ids)]) expect('refused' in answer(s, m as never) ? answer(s, m as never) : 'legal').toBe('legal');
      expect(p.bold(bold(ids), ids)).toBe(true);
      expect(p.bold(careful(ids), ids)).toBe(false);
    });
  }
});

