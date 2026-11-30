/** Claude's seat (v3.5 M1 task 5) playing whole games with the stand-in: no test calls the API. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { answer } from '../../src/engine/engine';
import type { GameState, PlayerId } from '../../src/engine/types';
import { current } from '../../src/host/controller';
import { playMatch } from '../../src/host/claude/match';
import { persona } from '../../src/host/claude/personas';
import { decide, newSeat, type Seat } from '../../src/host/claude/seat';
import { standIn } from '../../src/host/claude/standin';
import { safeDefault } from '../../src/host/claude/questions';
import { randomAnswer } from '../random-player';
import { randomGameStates } from './games';

/** The random test player, with a plain answer when its random one is refused as a whole. */
const randomPlayer = (s: GameState) => { const c = randomAnswer(s); return 'refused' in answer(s, c) ? safeDefault(s) : c; };

async function claudeGame(seed: number, wrongRate = 0): Promise<{ seat: Seat; done: boolean }> {
  const setup = randomGameStates(seed, 1)[0]!.setup;
  const seat = newSeat(randomGameStates(seed, 1)[0]!, 'p2', persona('teacher'));
  const brain = standIn({ seed, wrongRate });
  const players: Record<PlayerId, (s: GameState) => unknown> = { p1: randomPlayer, p2: (s) => decide(seat, s, brain) };
  const g = await playMatch(setup, seed, players as never, 3000);
  return { seat, done: !!current(g).result };
}

describe("Claude's seat, with the stand-in", () => {
  const spy = vi.fn();
  beforeAll(() => { vi.stubGlobal('fetch', spy); });
  afterAll(() => { vi.unstubAllGlobals(); });

  it('plays whole games: it asks, skips single answers, defaults the kinds M1 leaves out', async () => {
    let finished = 0;
    for (const seed of [41, 42, 43]) {
      const { seat, done } = await claudeGame(seed);
      if (done) finished++;
      const how = new Set(seat.records.map((r) => r.how));
      expect(how.has('asked')).toBe(true);
      expect(how.has('skipped')).toBe(true);
      for (const r of seat.records.filter((x) => x.how === 'asked')) {
        expect(r.calls).toBe(1);
        expect(r.question).toMatch(/Question \(/);
        expect(r.cost).toBeGreaterThan(0);
      }
    }
    expect(finished).toBeGreaterThan(0);
    expect(spy).not.toHaveBeenCalled();
  }, 300_000);

  it('retries a refused answer once with the reason, then falls back to the safe default', async () => {
    const { seat } = await claudeGame(44, 0.4);
    const retried = seat.records.filter((r) => r.how === 'retried' || r.how === 'fallback');
    expect(retried.length).toBeGreaterThan(0);
    for (const r of retried) {
      expect(r.refusals!.length).toBeGreaterThan(0);
      expect(r.calls).toBe(r.how === 'retried' ? 2 : r.refusals!.length);
    }
  }, 300_000);

  it('keeps the conversation as the API requires: alternating roles, each tool call answered first thing', async () => {
    const { seat } = await claudeGame(45, 0.2);
    const m = seat.conversation.messages;
    m.forEach((msg, i) => expect(msg.role).toBe(i % 2 ? 'assistant' : 'user'));
    for (let i = 1; i + 1 < m.length; i += 2) {
      const call = m[i]!.content.find((b) => b.type === 'tool_use') as { id: string };
      expect(m[i + 1]!.content[0]).toMatchObject({ type: 'tool_result', tool_use_id: call.id });
    }
  }, 300_000);
});
