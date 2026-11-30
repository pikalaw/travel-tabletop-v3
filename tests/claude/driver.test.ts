/** Claude's seat in the app (v3.5 M4 task 3): one call at a time, and the timing mask on every window. */
import { describe, expect, it } from 'vitest';
import { current, newGame } from '../../src/host/controller';
import { chooseFor, startSession } from '../../src/host/session';
import { driver, MASK_MS } from '../../src/host/claude/driver';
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
});
