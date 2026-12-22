/** Claude's seat in the app (v3.5 M4 task 3): one call at a time, and the timing mask on every window. */
import { claudeBrain } from '../../src/host/ai/claude/brain';
import { call as claudeCall } from '../../src/host/ai/claude/client';
import { geminiBrain } from '../../src/host/ai/gemini/brain';
import { call as geminiCall } from '../../src/host/ai/gemini/client';
import { describe, expect, it } from 'vitest';
import { type Body } from './brains';
import { current, newGame } from '../../src/host/controller';
import { choose, chooseFor, startSession, undoLast, type Session } from '../../src/host/session';
import type { Move } from '../../src/host/controller';
import { driver, MASK_MS, spent } from '../../src/host/ai/driver';
import { standIn } from '../../src/host/ai/claude/standin';
import { canRewind, rewind, type Seat } from '../../src/host/ai/seat';
import { deck, setup } from '../engine-support';
import { persona } from '../../src/host/ai/personas';

describe("Claude's driver", () => {
  const vsClaude = () => startSession(newGame(setup(deck('mountain', ['goblin'], 40), deck('forest', ['bear'], 40)), 3), { p1: { kind: 'claude', persona: 'teacher' } });

  it('waits at least the mask for every window, however fast the answer', async () => {
    let clock = 0;
    const slept: number[] = [];
    const brain = claudeBrain({ call: async (body) => standIn({ seed: 1, ms: 0 })(body) });
    const d = driver({ brain, personaOf: () => persona('teacher'), now: () => clock, sleep: async (ms) => { slept.push(ms); clock += ms; }, random: () => 0.99 });
    const x = vsClaude();
    expect(current(x.game).decision?.player).toBe('p1'); // Claude's mulligan
    const move = await d.answer(x, 'p1');
    expect('refused' in chooseFor(x, 'p1', move)).toBe(false);
    expect(slept).toEqual([MASK_MS.at(-1)]); // the answer took no time: the whole mask is waited
  });

  it("names Claude's own packets in its system text, never its opponent's (prompt v13)", async () => {
    const brain = claudeBrain({ call: async (body) => standIn({ seed: 1, ms: 0 })(body) });
    const d = driver({ brain, personaOf: () => persona('teacher'), now: () => 0, sleep: async () => undefined, decks: { packets: { p1: ['js-toph', 'js-earthbending-2', 'js-earth-rumble-1'], p2: ['js-gliding-1', 'js-gliding-2', 'js-aang'] }, pick: { by: 'random' } } });
    await d.answer(vsClaude(), 'p1');
    const text = JSON.stringify((d.seats.p1!.brain!.data as { system: unknown }).system);
    expect(text).toContain('yours is three packets of 20 cards, Toph, Earthbending (2) and Earth Rumble (1). They were picked at random.');
    expect(text).not.toContain('Gliding');
  });

  it('asks one question at a time: a second waits for the first', async () => {
    const order: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const inner = standIn({ seed: 2, ms: 0 });
    const brain = claudeBrain({ call: async (body) => { order.push('start'); await gate; order.push('end'); return inner(body); } });
    const d = driver({ brain, personaOf: () => persona('teacher'), now: () => 0, sleep: async () => undefined });
    const x = vsClaude();
    const a = d.answer(x, 'p1'), b = d.answer(x, 'p1');
    await Promise.resolve(); await Promise.resolve();
    expect(order).toEqual(['start']);
    release();
    await Promise.all([a, b]);
    expect(order).toEqual(['start', 'end', 'start', 'end']);
  });

  it("names the seat's own provider when its call fails: Gemini's, not Claude's", async () => {
    // Gemini's real client, its connection failing as a browser's fetch does, with no waiting between tries.
    const offline = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
    for (const [brain, who] of [
      [geminiBrain({ call: (model, body) => geminiCall(model, body, { key: 'k', fetch: offline, sleep: async () => undefined }) }), 'Gemini'],
      [claudeBrain({ call: (body) => claudeCall(body, { key: 'k', fetch: offline, sleep: async () => undefined }) }), 'Claude'],
    ] as const) {
      const d = driver({ brain, personaOf: () => persona('teacher'), now: () => 0, sleep: async () => undefined });
      await expect(d.answer(vsClaude(), 'p1'), who).rejects.toMatchObject({ kind: 'network' });
      expect(d.seats.p1!.systemLines!.map((l) => l.text), who).toEqual([`${who}'s call failed: can't be reached: Failed to fetch`]);
    }
  });

  it('goes on with saved seats, adds up their cost, and tells Claude when an undo overtook its answer', async () => {
    const brain = claudeBrain({ call: async (body) => standIn({ seed: 1, ms: 0 })(body) });
    const fast = { personaOf: () => persona('teacher'), now: () => 0, sleep: async () => undefined };
    const first = driver({ brain, ...fast });
    const x = vsClaude();
    await first.answer(x, 'p1');
    const seat = first.seats.p1!;
    expect(seat.records).toHaveLength(1);
    expect(spent(first.seats)).toBeGreaterThan(0);
    // A reload: the seats come back from storage as plain data, and the driver goes on with them.
    const saved = JSON.parse(JSON.stringify(first.seats)) as typeof first.seats;
    const again = driver({ brain, seats: saved, ...fast });
    expect(again.seats.p1!.records).toEqual(seat.records);
    expect(spent(again.seats)).toBe(spent(first.seats));
    // The answer was never played: the record is marked, and the next call's log shows the position as it is.
    again.discard('p1', current(x.game), 'Lawrence');
    expect(again.seats.p1!.records.at(-1)!.undone).toBe(true);
  });

  it("chat: the line is heard at once, Claude replies in a call of its own, and both are in the log Claude is sent next", async () => {
    const bodies: Body[] = [];
    const inner = standIn({ seed: 4, ms: 0 });
    const brain = claudeBrain({ call: async (body) => { bodies.push(body); return inner(body); } });
    const d = driver({ brain, personaOf: () => persona('teacher'), now: () => 0, sleep: async () => undefined });
    const x = vsClaude();
    const s = () => current(x.game);
    const said = await d.chat('p1', 'p2', 'good luck!', s);
    expect(said).toBe('(stand-in) heard: good luck!');
    const seat = d.seats.p1!;
    expect(seat.chat!.map((l) => [l.from, l.text])).toEqual([['p2', 'good luck!'], ['p1', '(stand-in) heard: good luck!']]);
    expect(seat.chatCost).toBeGreaterThan(0);
    // A line written before Claude's next decision rides that decision's message, in the log: no call of its own.
    seat.inbox!.push('Claire: still there?');
    (seat.chat ??= []).push({ from: 'p2', text: 'still there?', at: s().events.length, turn: s().turn });
    const calls = bodies.length;
    await d.answer(x, 'p1');
    expect(bodies.length).toBe(calls + 1);
    const sent = JSON.stringify(bodies.at(-1)!.messages);
    expect(sent).toContain('chat, Claire: \\"good luck!\\"');
    expect(sent).toContain('you said: \\"(stand-in) heard: good luck!\\"');
    expect(sent).toContain('chat, Claire: \\"still there?\\"');
    expect(bodies.at(-1)!.messages).toHaveLength(1); // no conversation: one message
    expect(seat.inbox).toEqual([]);
  });
});

describe('Undo back through one pass of Claude’s (D18)', () => {
  it('takes back Claude’s pass: its record is undone, and asked again its request starts with the log the cache holds', async () => {
    const bodies: Body[] = [];
    const inner = standIn({ seed: 5, ms: 0 });
    const brain = claudeBrain({ call: async (body) => { bodies.push(body); return inner(body); } });
    const fast = { brain, personaOf: () => persona('teacher'), now: () => 0, sleep: async () => undefined };
    const claude = driver(fast), person = driver(fast);
    // The person's moves, picked by a second stand-in and made as the person makes them.
    const byPerson = (y: Session, m: Move) => (m.kind === 'passAhead' ? choose(y, { kind: 'pass' }, { ahead: m.until }) : choose(y, m));
    let x = startSession(newGame(setup(deck('mountain', ['goblin'], 40), deck('forest', ['bear'], 40)), 3), { p1: { kind: 'claude', persona: 'teacher' } });
    let mark: Body | null = null;
    for (let i = 0; i < 400 && !mark; i++) {
      const d = current(x.game).decision;
      if (!d) break;
      const who = d.player === 'p1' ? claude : person;
      const n = bodies.length;
      const move = await who.answer(x, d.player);
      const next = d.player === 'p1' ? chooseFor(x, 'p1', move) : byPerson(x, move);
      if ('refused' in next) throw new Error(next.refused);
      x = next;
      const rec = claude.seats.p1?.records.at(-1);
      const manuals = x.game.record.choices.filter((c) => !c.auto);
      if (d.player === 'p1' && rec?.how === 'asked' && move.kind === 'pass' && manuals.at(-2)?.player === 'p2' && canRewind(claude.seats.p1) && bodies.length > n) mark = bodies.at(-1)!;
    }
    expect(mark).not.toBeNull();
    const seat = claude.seats.p1!;
    const back = undoLast(undoLast(x));
    expect(rewind(seat, current(back.game))).toBe(true);
    expect(seat.records.at(-1)!.undone).toBe(true);
    expect(canRewind(seat)).toBe(false); // never more than that one pass
    let y = back;
    while (current(y.game).decision?.player === 'p2') { const r = byPerson(y, await person.answer(y, 'p2')); if ('refused' in r) throw new Error(r.refused); y = r; }
    expect(current(y.game).decision?.player).toBe('p1');
    const n = bodies.length;
    await claude.answer(y, 'p1');
    expect(bodies.length).toBeGreaterThan(n);
    // Every log block before the pass's last one is the same bytes again, so the cache holds them.
    const was = mark!.messages[0]!.content, now = bodies.at(-1)!.messages[0]!.content;
    const kept = was.length - 2; // all but the last log block (which carries the breakpoint) and the board and question
    expect(now.slice(0, kept)).toEqual(was.slice(0, kept));
  });

  it('refuses when Claude’s last move wasn’t a pass, or something was asked since', () => {
    const seat = { mark: { record: 0, inbox: [], chat: 0 }, records: [{ choice: { kind: 'pass' } }] } as unknown as Seat;
    expect(canRewind(seat)).toBe(true);
    seat.records[0]!.choice = { kind: 'concede', player: 'p1' };
    expect(canRewind(seat)).toBe(false);
    seat.records[0]!.choice = { kind: 'pass' };
    seat.mark!.record = 1;
    expect(canRewind(seat)).toBe(false);
  });
});
