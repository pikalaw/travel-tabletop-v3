/** Whole actions in one question (v3.5 M2 task 2): every branch of a cast or activation is an option. */
import { describe, expect, it } from 'vitest';
import { answer } from '../../src/engine/engine';
import type { Choice, GameState } from '../../src/engine/types';
import { ask, questionText, toChoice, type Answer, type Option, type Question } from '../../src/host/claude/questions';
import { board, lands } from '../cards/harness';

const priority = (s: GameState) => ask(s) as Extract<Question, { kind: 'priority' }>;
const named = (q: Extract<Question, { kind: 'priority' }>, name: string) => q.options.map((o, i) => ({ o, n: i + 1 })).filter(({ o }) => o.label.includes(name));
const legal = (s: GameState, q: Question, a: Answer) => {
  const c = toChoice(q, a);
  if ('error' in c) return c.error;
  const r = answer(s, c as Choice);
  return 'refused' in r ? r.refused : null;
};

describe('whole actions for Claude', () => {
  it("offers each mode of a modal spell as its own option, with that mode's targets", () => {
    const { s, ids } = board({ p1: lands(2, 'Mountain'), p2: ['Capital Guard'], hand1: ["Iroh's Demonstration"] });
    const q = priority(s);
    const [one, two] = named(q, "Iroh's Demonstration");
    expect(one!.o.label).toMatch(/mode 1: .*1 damage to each creature/);
    expect(one!.o.slots).toBeUndefined();
    expect(two!.o.label).toMatch(/mode 2: .*4 damage to target creature/);
    expect(two!.o.slots![0]!.legal).toEqual([ids.p2[0]]);
    expect(legal(s, q, { option: one!.n })).toBeNull();
    expect(legal(s, q, { option: two!.n, targets: [[ids.p2[0]!]] })).toBeNull();
  });

  it('gives the range of X it can pay for, and checks X', () => {
    const { s, ids } = board({ p1: lands(4, 'Mountain'), p2: ['Capital Guard'], hand1: ["Roku's Mastery"] });
    const q = priority(s);
    const [{ o, n }] = named(q, "Roku's Mastery") as [{ o: Option; n: number }];
    expect(o.x).toBe(2); // {X}{R}{R} with four Mountains
    expect(questionText(s, q)).toContain('X: 0 to 2');
    expect(legal(s, q, { option: n, x: 2, targets: [[ids.p2[0]!]] })).toBeNull();
    expect(legal(s, q, { option: n, x: 3, targets: [[ids.p2[0]!]] })).toMatch(/"x" from 0 to 2/);
  });

  it('offers each additional-cost option it can pay, with what a sacrifice takes', () => {
    const { s, ids } = board({ p1: ['Capital Guard', 'Warship Scout', ...lands(5, 'Swamp')], p2: ['Komodo Rhino'], hand1: ['Deadly Precision'] });
    const q = priority(s);
    const options = named(q, 'Deadly Precision');
    expect(options.map(({ o }) => o.label.replace(/.*paying: /, ''))).toEqual(['Pay {4}', 'Sacrifice an artifact or creature']);
    const sac = options[1]!;
    expect(sac.o.costs).toEqual([{ kind: 'sacrifice', count: 1, options: expect.arrayContaining([ids.p1[0], ids.p1[1]]) }]);
    expect(questionText(s, q)).toMatch(/sacrifice 1: .*Capital Guard/);
    const rhino = ids.p2[0]!;
    expect(legal(s, q, { option: options[0]!.n, targets: [[rhino]] })).toBeNull();
    expect(legal(s, q, { option: sac.n, targets: [[rhino]], sacrifice: [ids.p1[1]!] })).toBeNull();
    expect(legal(s, q, { option: sac.n, targets: [[rhino]] })).toMatch(/"sacrifice"/);
  });

  it('asks which creatures crew a Vehicle, by total power', () => {
    const { s, ids } = board({ p1: ['Fire Nation Warship', 'Warship Scout', 'Capital Guard'] });
    const q = priority(s);
    const [{ o, n }] = named(q, 'Fire Nation Warship') as [{ o: Option; n: number }];
    expect(o.costs).toEqual([{ kind: 'tap', count: 0, power: 2, options: expect.arrayContaining([ids.p1[1], ids.p1[2]]) }]);
    expect(questionText(s, q)).toMatch(/tap creatures with total power 2 or more: .*\(power 2\)/);
    expect(legal(s, q, { option: n, tap: [ids.p1[2]!] })).toBeNull();
  });

  it('an "up to X" slot may be left out: Crashing Wave with X = 0 targets nothing', () => {
    const { s, ids } = board({ p1: lands(2, 'Island'), p2: ['Capital Guard'], hand1: ['Crashing Wave'] });
    const q = priority(s);
    const [{ n }] = named(q, 'Crashing Wave') as [{ o: Option; n: number }];
    expect(legal(s, q, { option: n, x: 0 })).toBeNull();
    expect(legal(s, q, { option: n, x: 0, targets: [[]] })).toBeNull();
    expect(legal(s, q, { option: n, x: 0, targets: [[ids.p2[0]!]] })).not.toBeNull(); // more than X
  });
});
