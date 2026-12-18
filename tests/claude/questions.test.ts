/** The questions put to Claude, and its answers back (v3.5 M1 task 2). */
import { describe, expect, it } from 'vitest';
import type { Move } from '../../src/host/controller';
import { answer } from '../../src/engine/engine';
import type { Choice, GameState } from '../../src/engine/types';
import { ask, questionText, safeDefault, toChoice, type Answer, type Question } from '../../src/host/ai/questions';
import { randomGameStates } from './games';
import { act } from '../engine-support';
import { board, lands, passBoth, settle } from '../cards/harness';

/** Whether the engine takes it; an announcement of passing ahead is a pass. */
const accepted = (s: GameState, c: Choice | Move) => {
  const r = answer(s, c.kind === 'passAhead' ? { kind: 'pass' } : c);
  return 'refused' in r ? r.refused : null;
};

/** For each question, the simplest legal answer per option: the first targets for each slot. */
function answersFor(q: Question): Answer[] {
  switch (q.kind) {
    case 'priority': case 'mulligan':
      return q.options.flatMap((o, i) => (o.x !== undefined ? [0, o.x] : [undefined]).map((x) => ({
        option: i + 1,
        ...(x !== undefined ? { x } : {}),
        ...(o.slots ? { targets: o.slots.map((sl) => (sl.upTo ? [] : sl.legal.slice(0, sl.count === 'x' ? x ?? 0 : sl.count) as string[])) } : {}),
        ...Object.fromEntries((o.costs ?? []).map((c) => [c.kind, c.kind === 'tap' && c.power !== undefined ? c.options : c.options.slice(0, c.count)])),
      })));
    case 'attackers': return [{ attackers: [] }, ...q.candidates.map((id) => ({ attackers: [id] }))];
    case 'blockers': return [{ blocks: [] }];
    case 'cards': return [{ cards: q.from.slice(0, q.count) }];
    case 'options':
      if (q.many) return [{ options: [] }, { options: [1] }];
      return q.options.map((o, i) => ({ option: i + 1, ...(o.slots ? { targets: o.slots.map((sl) => (sl.upTo ? [] : sl.legal.slice(0, sl.count === 'x' ? 0 : sl.count) as string[])) } : {}) }));
    case 'order': return [{ order: q.triggers.map((_, i) => i + 1) }, { order: q.triggers.map((_, i) => q.triggers.length - i) }];
    case 'targets': return [{ targets: q.slots.map((sl) => (sl.upTo ? [] : sl.legal.slice(0, sl.count === 'x' ? 0 : sl.count) as string[])) }];
    case 'arrange': return [{ top: q.cards }, { top: [] }, { top: [...q.cards].reverse() }];
    case 'pick': return [{ cards: q.orNone || q.maxPower !== undefined ? [] : q.options.slice(0, q.min) }, ...(q.min > 0 && q.maxPower === undefined ? [{ cards: q.options.slice(0, q.max) }] : [])];
    case 'amounts': return q.damage
      ? [{ amounts: Object.entries(q.damage.proposed).map(([id, amount]) => ({ id, amount })) }]
      : [{ amounts: [{ id: q.to[0]!, amount: q.total }] }];
  }
}

describe('questions for Claude', () => {
  // Each state's game and place in it, for the failure messages.
  const where = new WeakMap<GameState, string>();
  const states = [21, 22, 23, 1, 8, 9, 11, 12].flatMap((seed) => randomGameStates(seed).map((s, k) => (where.set(s, `game seed ${seed}, state ${k} (turn ${s.turn}, ${s.step})`), s)));
  const at = (s: GameState) => where.get(s) ?? '';

  it('a safe default is always accepted, for every kind of decision', () => {
    const kinds = new Set<string>();
    for (const s of states) {
      if (!s.decision) continue;
      kinds.add(s.decision.kind);
      expect(accepted(s, safeDefault(s)), `${at(s)}: the safe default for ${s.decision.kind}`).toBeNull();
    }
    expect(kinds.size).toBeGreaterThan(5);
  }, 120_000);

  it('every option offered can be answered legally, and every question reads', () => {
    let offered = 0, refusedAlone = 0;
    for (const s of states) {
      const q = ask(s);
      if (!q) continue;
      expect(questionText(s, q).length, `${at(s)}: the ${q.kind} question's text`).toBeGreaterThan(10);
      for (const a of answersFor(q)) {
        const c = toChoice(q, a);
        expect(c, `${at(s)}: answer ${JSON.stringify(a)} to ${q.kind}`).not.toHaveProperty('error');
        offered++;
        // An attacker alone can be refused by its own rules ("can't attack alone"); everything else is accepted.
        const why = accepted(s, c as Move);
        if (why && q.kind === 'attackers') { refusedAlone++; continue; }
        expect(why, `${at(s)}: ${q.kind}: ${JSON.stringify(c)}`).toBeNull();
      }
    }
    expect(offered).toBeGreaterThan(200);
    expect(refusedAlone).toBeLessThan(offered / 10);
  }, 120_000);

  it('a wrong option number or missing targets is caught before the engine', () => {
    // An option whose targets are required (not "up to", which may be left empty).
    const required = (o: { slots?: { upTo: boolean }[] }) => !!o.slots?.some((sl) => !sl.upTo);
    const s = states.find((x) => ask(x)?.kind === 'priority' && (ask(x) as { options: { slots?: { upTo: boolean }[] }[] }).options.some(required))!;
    const q = ask(s)!;
    expect(toChoice(q, { option: 999 })).toMatchObject({ error: expect.stringContaining('Choose an option') });
    const withTargets = (q as { options: { slots?: { upTo: boolean }[] }[] }).options.findIndex(required) + 1;
    expect(toChoice(q, { option: withTargets })).toMatchObject({ error: expect.stringContaining('targets') });
  }, 120_000);

  it('an "up to X" target left out is sent back when X lets it take some, and none needs []', () => {
    // Azula cast Crashing Wave with X = 7 to tap the blockers, and named none: it tapped nothing.
    const { s } = board({ p1: lands(4, 'Island'), p2: ['Komodo Rhino', 'Komodo Rhino'], hand1: ['Crashing Wave'] });
    const q = ask(s)! as Extract<Question, { kind: 'priority' }>;
    const wave = q.options.findIndex((o) => o.label.startsWith('Cast Crashing Wave')) + 1;
    expect(toChoice(q, { option: wave, x: 2 })).toMatchObject({ error: expect.stringContaining('targets') });
    expect(toChoice(q, { option: wave, x: 2, targets: [[]] })).toMatchObject({ kind: 'cast', x: 2, targets: [[]] });
    expect(toChoice(q, { option: wave, x: 0 })).toMatchObject({ kind: 'cast', x: 0, targets: [[]] });
  });

  it('an option to cast says what it costs now: an airbended card for {2}, not its mana cost', () => {
    // Lawrence's game, turn 14: an airbended Koala-Sheep was offered "for {2}{W}", so Claude never recast it.
    const { s, ids } = board({ p1: ['Koala-Sheep', ...lands(4, 'Plains')], hand1: ["Airbender's Reversal"] });
    const t = settle(passBoth(act(s, { kind: 'cast', object: ids.hand1[0]!, modes: [1], targets: [[ids.p1[0]!]] })));
    const sheep = t.zones['p1.exile'][0]!;
    const q = ask(t)!;
    expect(q.kind).toBe('priority');
    expect(questionText(t, q)).toContain(`Cast Koala-Sheep [${sheep}] for {2} (instead of its mana cost {2}{W})`);
  });
});

