/** Claude's seat in the app (v3.5 M4 task 3): one call at a time, and the timing mask on every window. */
import { describe, expect, it } from 'vitest';
import { current, newGame } from '../../src/host/controller';
import { chooseFor, startSession } from '../../src/host/session';
import { driver, MASK_MS, spent } from '../../src/host/claude/driver';
import { standIn } from '../../src/host/claude/standin';
import type { Brain } from '../../src/host/claude/seat';
import { deck, setup } from '../engine-support';

describe("Claude's driver", () => {
  const vsClaude = () => startSession(newGame(setup(deck('mountain', ['goblin'], 40), deck('forest', ['bear'], 40)), 3), { p1: { kind: 'claude', persona: 'teacher' } });

  it('waits at least the mask for every window, however fast the answer', async () => {
    let clock = 0;
    const slept: number[] = [];
    const brain: Brain = async (body) => standIn({ seed: 1, ms: 0 })(body);
    const d = driver({ brain, personaOf: () => 'teacher', now: () => clock, sleep: async (ms) => { slept.push(ms); clock += ms; }, random: () => 0.99 });
    const x = vsClaude();
    expect(current(x.game).decision?.player).toBe('p1'); // Claude's mulligan
    const move = await d.answer(x, 'p1');
    expect('refused' in chooseFor(x, 'p1', move)).toBe(false);
    expect(slept).toEqual([MASK_MS.at(-1)]); // the answer took no time: the whole mask is waited
  });

  it('asks one question at a time: a second waits for the first', async () => {
    const order: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const inner = standIn({ seed: 2, ms: 0 });
    const brain: Brain = async (body) => { order.push('start'); await gate; order.push('end'); return inner(body); };
    const d = driver({ brain, personaOf: () => 'teacher', now: () => 0, sleep: async () => undefined });
    const x = vsClaude();
    const a = d.answer(x, 'p1'), b = d.answer(x, 'p1');
    await Promise.resolve(); await Promise.resolve();
    expect(order).toEqual(['start']);
    release();
    await Promise.all([a, b]);
    expect(order).toEqual(['start', 'end', 'start', 'end']);
  });

  it('goes on with saved seats, adds up their cost, and tells Claude when an undo overtook its answer', async () => {
    const brain: Brain = async (body) => standIn({ seed: 1, ms: 0 })(body);
    const fast = { personaOf: () => 'teacher', now: () => 0, sleep: async () => undefined };
    const first = driver({ brain, ...fast });
    const x = vsClaude();
    await first.answer(x, 'p1');
    const seat = first.seats.p1!;
    expect(seat.records).toHaveLength(1);
    expect(spent(first.seats)).toBeGreaterThan(0);
    // A reload: the seats come back from storage as plain data, and the driver goes on with them.
    const saved = JSON.parse(JSON.stringify(first.seats)) as typeof first.seats;
    const again = driver({ brain, seats: saved, ...fast });
    expect(again.seats.p1!.conversation.messages).toEqual(seat.conversation.messages);
    expect(spent(again.seats)).toBe(spent(first.seats));
    // The answer was never played: its tool call says so, and the record is marked.
    again.discard('p1', current(x.game), 'Lawrence');
    expect(again.seats.p1!.records.at(-1)!.undone).toBe(true);
    expect(again.seats.p1!.pending.filter((r) => r.result !== 'said').every((r) => r.result.startsWith('not played: Lawrence took back a move'))).toBe(true);
    expect(again.seats.p1!.eventsSeen).toBeLessThanOrEqual(current(x.game).events.length);
  });

  it('chat: the line is heard at once, Claude replies in a call of its own, and a long conversation is compacted', async () => {
    const bodies: Parameters<Brain>[0][] = [];
    let big = false;
    const inner = standIn({ seed: 4, ms: 0 });
    const brain: Brain = async (body) => {
      bodies.push(body);
      const r = await inner(body);
      return big ? { ...r, usage: { ...r.usage, cache_read_input_tokens: 150_000 } } : r;
    };
    const d = driver({ brain, personaOf: () => 'teacher', now: () => 0, sleep: async () => undefined });
    const x = vsClaude();
    const s = () => current(x.game);
    const said = await d.chat('p1', 'p2', 'good luck!', s);
    expect(said).toBe('(stand-in) heard: good luck!');
    const seat = d.seats.p1!;
    expect(seat.chat!.map((l) => [l.from, l.text])).toEqual([['p2', 'good luck!'], ['p1', '(stand-in) heard: good luck!']]);
    expect(seat.chatCost).toBeGreaterThan(0);
    // Its "say" gets its result at the start of the next message, as every tool call must.
    expect(seat.pending).toEqual([expect.objectContaining({ result: 'said' })]);
    // A line written before Claude's next decision rides that decision's message: no call of its own.
    seat.inbox!.push('Claire: still there?');
    big = true;
    await d.answer(x, 'p1');
    const last = bodies.at(-1)!.messages.at(-1)!.content.at(-1) as { text: string };
    expect(last.text).toContain('Chat:\nClaire: still there?');
    expect(seat.inbox).toEqual([]);
    // That call read past the limit: the next starts afresh, with the log from the start and the recent chat.
    expect(seat.compactDue).toBe(true);
    big = false;
    await d.chat('p1', 'p2', 'gg', s);
    const fresh = bodies.at(-1)!.messages;
    expect(fresh).toHaveLength(1);
    expect((fresh[0]!.content.at(-1) as { text: string }).text).toMatch(/compacted[\s\S]*The recent chat:\nClaire: good luck![\s\S]*Chat:\nClaire: gg/);
    expect(seat.compactDue).toBe(false);
  });
});

