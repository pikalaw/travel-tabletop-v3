/** Claude's seat (v3.5 M1 task 5) playing whole games with the stand-in: no test calls the API. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Call } from '../../src/host/ai/claude/brain';
import { claudeBrain } from '../../src/host/ai/claude/brain';
import { asBrain, START, type Body } from './brains';
import { answer } from '../../src/engine/engine';
import type { GameState, PlayerId } from '../../src/engine/types';
import { current } from '../../src/host/controller';
import { playMatch } from '../../src/host/ai/match';
import { persona } from '../../src/host/ai/personas';
import { decide, newSeat, REMINDER_MAX, reminderOf, type Seat } from '../../src/host/ai/seat';
import { standIn } from '../../src/host/ai/claude/standin';
import { ask, safeDefault } from '../../src/host/ai/questions';
import { randomAnswer } from '../random-player';
import { randomGameStates } from './games';
import { board, lands } from '../cards/harness';
import { POSITIONS } from '../../scripts/positions';
import type { Block } from '../../src/host/ai/claude/prompt';

/** The random test player, with a plain answer when its random one is refused as a whole. */
const randomPlayer = (s: GameState) => { const c = randomAnswer(s); return 'refused' in answer(s, c) ? safeDefault(s) : c; };

async function claudeGame(seed: number, wrongRate = 0): Promise<{ seat: Seat; done: boolean; bodies: Body[] }> {
  const setup = randomGameStates(seed, 1)[0]!.setup;
  const seat = newSeat(randomGameStates(seed, 1)[0]!, 'p2', persona('teacher'), START);
  const inner = standIn({ seed, wrongRate });
  const bodies: Body[] = [];
  const brain = claudeBrain({ call: (body) => { bodies.push(body); return inner(body); } });
  const players: Record<PlayerId, (s: GameState) => unknown> = { p1: randomPlayer, p2: (s) => decide(seat, s, brain) };
  const g = await playMatch(setup, seed, players as never, 3000);
  return { seat, done: !!current(g).result, bodies };
}

describe("Claude's seat, with the stand-in", () => {
  const spy = vi.fn();
  beforeAll(() => { vi.stubGlobal('fetch', spy); });
  afterAll(() => { vi.unstubAllGlobals(); });

  it("learns its opponent's cards as they become public (prompt v13): none at first, more as the game goes", async () => {
    const { bodies } = await claudeGame(42);
    const seen = bodies.map((b) => JSON.stringify(b.messages.at(-1)!.content));
    const head = "Your opponent's cards seen so far:";
    expect(seen[0]).not.toContain(head);
    expect(seen.some((t) => t.includes(head))).toBe(true);
    const counts = seen.map((t) => (t.includes(head) ? t.split(head)[1]!.split('\\n\\n')[0]!.split('\\n').length : 0));
    expect(Math.max(...counts)).toBeGreaterThan(counts[0]!);
  });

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

  it('sends every request as the API requires: alternating roles, each tool call answered first thing; a decision starts afresh', async () => {
    const { bodies } = await claudeGame(45, 0.2);
    expect(bodies.some((b) => b.messages.length > 1)).toBe(true); // some refusals were retried
    for (const [r, { messages: m }] of bodies.entries()) {
      m.forEach((msg, i) => expect(msg.role, `request ${r}, message ${i}`).toBe(i % 2 ? 'assistant' : 'user'));
      for (let i = 1; i + 1 < m.length; i += 2) {
        const calls = m[i]!.content.filter((b) => b.type === 'tool_use') as { id: string }[];
        expect(m[i + 1]!.content.slice(0, calls.length), `request ${r}, message ${i + 1}: the results of message ${i}'s tool calls first`).toEqual(calls.map((c) => expect.objectContaining({ type: 'tool_result', tool_use_id: c.id })));
      }
    }
    // At most four breakpoints: the system text, the end of the log, the end of the newest message.
    for (const [r, b] of bodies.entries()) expect(JSON.stringify(b).split('"cache_control"').length - 1, `request ${r}'s cache breakpoints`).toBeLessThanOrEqual(4);
  }, 300_000);

  it('retries a reply with no choose call, and answers every tool call in a reply', async () => {
    const land = POSITIONS.find((p) => p.name === 'land drop')!;
    const { s, ids } = land.build();
    const seat = newSeat(s, land.claude, persona('teacher'), START);
    const playLand = (ask(s) as { options: { label: string }[] }).options.findIndex((o) => o.label.startsWith('Play ')) + 1;
    const replies: Block[][] = [
      [{ type: 'text', text: 'Let me think about my land.' }],
      [{ type: 'tool_use', id: 'toolu_say', name: 'say', input: { text: 'Good luck!' } },
        { type: 'tool_use', id: 'toolu_choose', name: 'choose', input: { reasoning: 'Land first.', option: playLand } }],
    ];
    const sent: Body[] = [];
    const brain = claudeBrain({ call: async (body) => { sent.push(body); return { content: replies.shift()!, usage: { input_tokens: 1, output_tokens: 1 }, stopReason: 'tool_use', ms: 1, cost: 0, attempts: 1 }; } });
    const choice = await decide(seat, s, brain);
    expect(choice).toEqual({ kind: 'play', object: ids.land });
    expect(seat.records[0]).toMatchObject({ how: 'retried', calls: 2, refusals: ['Answer with the choose tool'], say: 'Good luck!' });
    // The retry is plain text (there was no call to answer).
    const m = sent[1]!.messages;
    expect(m.map((x) => x.role)).toEqual(['user', 'assistant', 'user']);
    expect(m[2]!.content.map((b) => b.type)).toEqual(['text']);
  });

  it('asks with room to think; a reply cut off before its answer is retried, told why, and the decision is timed', async () => {
    const land = POSITIONS.find((p) => p.name === 'land drop')!;
    const { s, ids } = land.build();
    const seat = newSeat(s, land.claude, persona('teacher'), START);
    const playLand = (ask(s) as { options: { label: string }[] }).options.findIndex((o) => o.label.startsWith('Play ')) + 1;
    const replies: [Block[], string][] = [
      [[{ type: 'thinking', thinking: 'So many blocks to weigh…', signature: 'x' } as unknown as Block], 'max_tokens'],
      [[{ type: 'tool_use', id: 'toolu_choose', name: 'choose', input: { reasoning: 'Land first.', option: playLand } }], 'tool_use'],
    ];
    const limits: number[] = [];
    const brain = claudeBrain({ call: async (body) => { limits.push(body.max_tokens); const [content, stopReason] = replies.shift()!; return { content, usage: { input_tokens: 1, output_tokens: 1 }, stopReason, ms: 1, cost: 0, attempts: 1 }; } });
    const before = Date.now();
    expect(await decide(seat, s, brain)).toEqual({ kind: 'play', object: ids.land });
    expect(limits).toEqual([16_000, 16_000]);
    expect(seat.records[0]).toMatchObject({ how: 'retried', refusals: [expect.stringMatching(/ran out of room \(16000 tokens\)/)] });
    expect(seat.records[0]!.at).toBeGreaterThanOrEqual(before);
  });

  it('resigns through the controller: the game ends at once, the opponent winning', async () => {
    const setup = randomGameStates(46, 1)[0]!.setup;
    const seat = newSeat(randomGameStates(46, 1)[0]!, 'p2', persona('teacher'), START);
    // A brain that keeps every hand and resigns at its first priority.
    const call: Call = async (body) => {
      const q = ([...body.messages.at(-1)!.content].reverse().find((b) => b.type === 'text') as { text: string }).text;
      const resign = /^ {2}(\d+)\. Resign/m.exec(q)?.[1];
      const input = resign ? { reasoning: 'Test.', option: Number(resign) } : { reasoning: 'Test.', option: 1, attackers: [], blocks: [], cards: [] };
      return { content: [{ type: 'tool_use', id: `toolu_${seat.records.length}`, name: 'choose', input }], usage: { input_tokens: 1, output_tokens: 1 }, stopReason: 'tool_use', ms: 1, cost: 0, attempts: 1 };
    };
    const players: Record<PlayerId, (s: GameState) => unknown> = { p1: randomPlayer, p2: (s) => decide(seat, s, asBrain(call)) };
    const g = await playMatch(setup, 46, players as never, 3000);
    expect(current(g).result).toMatchObject({ winner: 'p1', reason: expect.stringMatching(/resigns/) });
    expect(seat.records.at(-1)!.choice).toEqual({ kind: 'concede', player: 'p2' });
  }, 120_000);

  it('falls back step by step after two refusals: the option, then X, then the target', async () => {
    const { s, ids } = board({ p1: lands(4, 'Mountain'), p2: ['Capital Guard'], hand1: ["Roku's Mastery"] });
    const seat = newSeat(s, 'p1', persona('teacher'), START);
    const roku = (ask(s) as { options: { label: string }[] }).options.findIndex((o) => o.label.includes("Roku's Mastery")) + 1;
    const inputs: Record<string, unknown>[] = [
      { reasoning: 'All in.', option: roku, x: 9, targets: [[ids.p2[0]!]] },
      { reasoning: 'All in again.', option: roku, x: 9, targets: [[ids.p2[0]!]] },
      { reasoning: 'Step 1.', option: roku },
      { reasoning: 'Step 2.', x: 2 },
      { reasoning: 'Step 3.', targets: [[ids.p2[0]!]] },
    ];
    const asked: string[] = [];
    let last: Body | undefined;
    const call: Call = async (body) => {
      last = body;
      asked.push(([...body.messages.at(-1)!.content].reverse().find((b) => b.type === 'text') as { text: string }).text);
      return { content: [{ type: 'tool_use', id: `toolu_${asked.length}`, name: 'choose', input: inputs.shift()! }], usage: { input_tokens: 1, output_tokens: 1 }, stopReason: 'tool_use', ms: 1, cost: 0, attempts: 1 };
    };
    const choice = await decide(seat, s, asBrain(call));
    expect(choice).toEqual({ kind: 'cast', object: ids.hand1[0], x: 2, targets: [[ids.p2[0]]] });
    expect(seat.records[0]).toMatchObject({ how: 'stepwise', calls: 5, refusals: [expect.stringMatching(/"x" from 0 to 2/), expect.stringMatching(/"x" from 0 to 2/)] });
    expect(asked[2]).toMatch(/one step at a time/);
    expect(asked[3]).toMatch(/only "x", a whole number from 0 to 2/);
    expect(asked[4]).toMatch(/target 1 \(target creature\)/);
    // Each step's tool call is answered before the next step.
    const m = last!.messages;
    for (let i = 1; i + 1 < m.length; i += 2) expect(m[i + 1]!.content[0]).toMatchObject({ type: 'tool_result', tool_use_id: (m[i]!.content[0] as { id: string }).id });
  });

  it("keeps Claude's reminder: set with remind, shown at its next decision with the turn it was set, cleared, and undone with its decision", async () => {
    const land = POSITIONS.find((p) => p.name === 'land drop')!;
    const { s } = land.build();
    const seat = newSeat(s, land.claude, persona('teacher'), START);
    const playLand = (ask(s) as { options: { label: string }[] }).options.findIndex((o) => o.label.startsWith('Play ')) + 1;
    const tails: string[] = [];
    let remind: string | undefined = 'Cast Reckless Blaze once he commits a third creature.' + ' x'.repeat(200);
    const call: Call = async (body) => {
      tails.push((body.messages[0]!.content.at(-1) as { text: string }).text);
      const content: Block[] = [{ type: 'tool_use', id: 'toolu_c', name: 'choose', input: { reasoning: 'Land.', option: playLand } }];
      if (remind !== undefined) content.push({ type: 'tool_use', id: 'toolu_r', name: 'remind', input: { text: remind } });
      return { content, usage: { input_tokens: 1, output_tokens: 1 }, stopReason: 'tool_use', ms: 1, cost: 0, attempts: 1 };
    };
    await decide(seat, s, asBrain(call));
    expect(seat.records[0]!.reminder).toEqual({ text: expect.stringMatching(/^Cast Reckless Blaze once he commits a third creature\./), turn: s.turn, at: s.events.length });
    expect(seat.records[0]!.reminder!.text.length).toBe(REMINDER_MAX);
    expect(tails[0]).not.toMatch(/Your reminder/);
    remind = undefined;
    await decide(seat, s, asBrain(call));
    expect(tails[1]).toMatch(new RegExp(`Your reminder \\(set on turn ${s.turn}\\): Cast Reckless Blaze`));
    expect(seat.records[1]!.reminder).toBeUndefined(); // unchanged
    remind = '';
    await decide(seat, s, asBrain(call));
    expect(reminderOf(seat)).toBeNull();
    seat.records.at(-1)!.undone = true; // that decision taken back: the reminder it cleared is back
    expect(reminderOf(seat)?.text).toMatch(/^Cast Reckless Blaze/);
  });

  it('notes refused answers and the fall to step by step as system lines, and says a retried line once', async () => {
    const land = POSITIONS.find((p) => p.name === 'land drop')!;
    const { s, ids } = land.build();
    const seat = newSeat(s, land.claude, persona('teacher'), START);
    const playLand = (ask(s) as { options: { label: string }[] }).options.findIndex((o) => o.label.startsWith('Play ')) + 1;
    const inputs = [{ reasoning: 'Oops.', option: 99, say: 'Your move soon!' }, { reasoning: 'Land.', option: playLand, say: 'Your move soon!' }];
    const call: Call = async () => ({ content: [{ type: 'tool_use', id: 'toolu_c', name: 'choose', input: inputs.shift()! }], usage: { input_tokens: 1, output_tokens: 1 }, stopReason: 'tool_use', ms: 1, cost: 0, attempts: 1 });
    expect(await decide(seat, s, asBrain(call))).toEqual({ kind: 'play', object: ids.land });
    expect(seat.records[0]!.say).toBe('Your move soon!');
    expect(seat.systemLines).toEqual([expect.objectContaining({ at: s.events.length, turn: s.turn, text: expect.stringMatching(/^The Teacher's answer to "priority" refused \(attempt 1\): \{"option":99\}: /) })]);
  });
});

