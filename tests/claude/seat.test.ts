/** Claude's seat (v3.5 M1 task 5) playing whole games with the stand-in: no test calls the API. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { answer } from '../../src/engine/engine';
import type { GameState, PlayerId } from '../../src/engine/types';
import { current } from '../../src/host/controller';
import { playMatch } from '../../src/host/claude/match';
import { persona } from '../../src/host/claude/personas';
import { decide, newSeat, type Seat } from '../../src/host/claude/seat';
import { standIn } from '../../src/host/claude/standin';
import { ask, safeDefault } from '../../src/host/claude/questions';
import { randomAnswer } from '../random-player';
import { randomGameStates } from './games';
import { board, lands } from '../cards/harness';
import { POSITIONS } from '../../scripts/positions';
import type { Brain } from '../../src/host/claude/seat';
import type { Block } from '../../src/host/claude/prompt';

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

  it('plays whole games: it asks every decision, and passes ahead through the controller', async () => {
    let finished = 0, ahead = 0;
    for (const seed of [41, 42, 43]) {
      const { seat, done } = await claudeGame(seed);
      if (done) finished++;
      const how = new Set(seat.records.map((r) => r.how));
      expect(how.has('asked')).toBe(true);
      expect(how.has('default')).toBe(false);
      ahead += seat.records.filter((r) => r.choice.kind === 'passAhead').length;
      for (const r of seat.records.filter((x) => x.how === 'asked')) {
        expect(r.calls).toBe(1);
        expect(r.question).toMatch(/Question \(/);
        expect(r.cost).toBeGreaterThan(0);
      }
    }
    expect(finished).toBeGreaterThan(0);
    expect(ahead).toBeGreaterThan(0);
    expect(spy).not.toHaveBeenCalled();
  }, 300_000);

  it('retries a refused answer once with the reason, then falls back to the safe default', async () => {
    const { seat } = await claudeGame(44, 0.4);
    const retried = seat.records.filter((r) => r.how === 'retried' || r.how === 'fallback');
    expect(retried.length).toBeGreaterThan(0);
    for (const r of retried) {
      expect(r.refusals!.length).toBeGreaterThan(0);
      expect(r.calls).toBeGreaterThanOrEqual(2);
      if (r.how === 'retried') expect(r.calls).toBe(2);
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

  it('retries a reply with no choose call, and answers every tool call in a reply', async () => {
    const land = POSITIONS.find((p) => p.name === 'land drop')!;
    const { s, ids } = land.build();
    const seat = newSeat(s, land.claude, persona('teacher'));
    const playLand = (ask(s) as { options: { label: string }[] }).options.findIndex((o) => o.label.startsWith('Play ')) + 1;
    const replies: Block[][] = [
      [{ type: 'text', text: 'Let me think about my land.' }],
      [{ type: 'tool_use', id: 'toolu_say', name: 'say', input: { text: 'Good luck!' } },
        { type: 'tool_use', id: 'toolu_choose', name: 'choose', input: { reasoning: 'Land first.', option: playLand } }],
    ];
    const brain: Brain = async () => ({ content: replies.shift()!, usage: { input_tokens: 1, output_tokens: 1 }, stopReason: 'tool_use', ms: 1, cost: 0, attempts: 1 });
    const choice = await decide(seat, s, brain);
    expect(choice).toEqual({ kind: 'play', object: ids.land });
    expect(seat.records[0]).toMatchObject({ how: 'retried', calls: 2, refusals: ['Answer with the choose tool'], say: 'Good luck!' });
    // The retry is plain text (there was no call to answer); both later calls get results.
    const m = seat.conversation.messages;
    expect(m.map((x) => x.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(m[2]!.content.map((b) => b.type)).toEqual(['text']);
    expect(seat.pending).toEqual([{ toolUseId: 'toolu_say', result: 'said' }, { toolUseId: 'toolu_choose', result: 'accepted' }]);
  });

  it('asks with room to think; a reply cut off before its answer is retried, told why, and the decision is timed', async () => {
    const land = POSITIONS.find((p) => p.name === 'land drop')!;
    const { s, ids } = land.build();
    const seat = newSeat(s, land.claude, persona('teacher'));
    const playLand = (ask(s) as { options: { label: string }[] }).options.findIndex((o) => o.label.startsWith('Play ')) + 1;
    const replies: [Block[], string][] = [
      [[{ type: 'thinking', thinking: 'So many blocks to weigh…', signature: 'x' } as unknown as Block], 'max_tokens'],
      [[{ type: 'tool_use', id: 'toolu_choose', name: 'choose', input: { reasoning: 'Land first.', option: playLand } }], 'tool_use'],
    ];
    const limits: number[] = [];
    const brain: Brain = async (body) => { limits.push(body.max_tokens); const [content, stopReason] = replies.shift()!; return { content, usage: { input_tokens: 1, output_tokens: 1 }, stopReason, ms: 1, cost: 0, attempts: 1 }; };
    const before = Date.now();
    expect(await decide(seat, s, brain)).toEqual({ kind: 'play', object: ids.land });
    expect(limits).toEqual([16_000, 16_000]);
    expect(seat.records[0]).toMatchObject({ how: 'retried', refusals: [expect.stringMatching(/ran out of room \(16000 tokens\)/)] });
    expect(seat.records[0]!.at).toBeGreaterThanOrEqual(before);
  });

  it('resigns through the controller: the game ends at once, the opponent winning', async () => {
    const setup = randomGameStates(46, 1)[0]!.setup;
    const seat = newSeat(randomGameStates(46, 1)[0]!, 'p2', persona('teacher'));
    // A brain that keeps every hand and resigns at its first priority.
    const brain: Brain = async (body) => {
      const q = ([...body.messages.at(-1)!.content].reverse().find((b) => b.type === 'text') as { text: string }).text;
      const resign = /^ {2}(\d+)\. Resign/m.exec(q)?.[1];
      const input = resign ? { reasoning: 'Test.', option: Number(resign) } : { reasoning: 'Test.', option: 1, attackers: [], blocks: [], cards: [] };
      return { content: [{ type: 'tool_use', id: `toolu_${seat.records.length}`, name: 'choose', input }], usage: { input_tokens: 1, output_tokens: 1 }, stopReason: 'tool_use', ms: 1, cost: 0, attempts: 1 };
    };
    const players: Record<PlayerId, (s: GameState) => unknown> = { p1: randomPlayer, p2: (s) => decide(seat, s, brain) };
    const g = await playMatch(setup, 46, players as never, 3000);
    expect(current(g).result).toMatchObject({ winner: 'p1', reason: expect.stringMatching(/resigns/) });
    expect(seat.records.at(-1)!.choice).toEqual({ kind: 'concede', player: 'p2' });
  }, 120_000);

  it('falls back step by step after two refusals: the option, then X, then the target', async () => {
    const { s, ids } = board({ p1: lands(4, 'Mountain'), p2: ['Capital Guard'], hand1: ["Roku's Mastery"] });
    const seat = newSeat(s, 'p1', persona('teacher'));
    const roku = (ask(s) as { options: { label: string }[] }).options.findIndex((o) => o.label.includes("Roku's Mastery")) + 1;
    const inputs: Record<string, unknown>[] = [
      { reasoning: 'All in.', option: roku, x: 9, targets: [[ids.p2[0]!]] },
      { reasoning: 'All in again.', option: roku, x: 9, targets: [[ids.p2[0]!]] },
      { reasoning: 'Step 1.', option: roku },
      { reasoning: 'Step 2.', x: 2 },
      { reasoning: 'Step 3.', targets: [[ids.p2[0]!]] },
    ];
    const asked: string[] = [];
    const brain: Brain = async (body) => {
      asked.push(([...body.messages.at(-1)!.content].reverse().find((b) => b.type === 'text') as { text: string }).text);
      return { content: [{ type: 'tool_use', id: `toolu_${asked.length}`, name: 'choose', input: inputs.shift()! }], usage: { input_tokens: 1, output_tokens: 1 }, stopReason: 'tool_use', ms: 1, cost: 0, attempts: 1 };
    };
    const choice = await decide(seat, s, brain);
    expect(choice).toEqual({ kind: 'cast', object: ids.hand1[0], x: 2, targets: [[ids.p2[0]]] });
    expect(seat.records[0]).toMatchObject({ how: 'stepwise', calls: 5, refusals: [expect.stringMatching(/"x" from 0 to 2/), expect.stringMatching(/"x" from 0 to 2/)] });
    expect(asked[2]).toMatch(/one step at a time/);
    expect(asked[3]).toMatch(/only "x", a whole number from 0 to 2/);
    expect(asked[4]).toMatch(/target 1 \(target creature\)/);
    // Each step's tool call is answered before the next step; the last one is answered with the next question.
    const m = seat.conversation.messages;
    for (let i = 1; i + 1 < m.length; i += 2) expect(m[i + 1]!.content[0]).toMatchObject({ type: 'tool_result', tool_use_id: (m[i]!.content[0] as { id: string }).id });
    expect(seat.pending).toEqual([{ toolUseId: 'toolu_5', result: 'accepted' }]);
  });
});
