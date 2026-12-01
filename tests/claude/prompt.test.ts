/** The prompt for Claude's seat (v3.5 M1 task 3): cache-friendly and deterministic. */
import { describe, expect, it } from 'vitest';
import type { GameState } from '../../src/engine/types';
import { ask, questionText } from '../../src/host/claude/questions';
import { persona } from '../../src/host/claude/personas';
import { cardReference, request, system, turnText, withReply, withTurn, type Block, type Conversation } from '../../src/host/claude/prompt';
import { eventsSince, seatView } from '../../src/host/claude/view';
import { randomGameStates } from './games';

/** The conversation Claude's seat (p2) would have after each of its decisions in a game, with a dummy reply each time. */
function conversations(states: GameState[]): Conversation[] {
  const out: Conversation[] = [];
  let c: Conversation = { messages: [] };
  let seen = 0, n = 0;
  for (const s of states) {
    if (s.decision?.player !== 'p2') continue;
    const q = ask(s);
    if (!q) continue;
    const text = turnText({ events: eventsSince(s, seen), board: seatView(s, 'p2'), question: questionText(s, q) });
    seen = s.events.length;
    c = withTurn(c, text, n ? [{ toolUseId: `toolu_${n}`, result: 'accepted' }] : []);
    out.push(c);
    n++;
    c = withReply(c, [{ type: 'tool_use', id: `toolu_${n}`, name: 'choose', input: { reasoning: 'x', option: 1 } }]);
  }
  return out;
}

const strip = (b: Block): Block => { const { cache_control: _, ...rest } = b as Block & { cache_control?: unknown }; return rest as Block; };

describe("Claude's prompt", () => {
  const states = randomGameStates(31);
  const setup = states[0]!.setup;

  it('has a card reference with every card of both decks once, sorted', () => {
    const ref = cardReference(setup).split('\n');
    const names = [...new Set(Object.values(setup.cards).map((c) => c.name))].sort();
    expect(ref.map((l) => l.split(' · ')[0])).toEqual(names);
  });

  it('builds the same system text every time, with one cache breakpoint', () => {
    const a = system(setup, 'p2', persona('teacher')), b = system(structuredClone(setup), 'p2', persona('teacher'));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.filter((x) => x.cache_control)).toHaveLength(1);
  }, 120_000);

  it('keeps every earlier message byte-identical as the conversation grows; only the newest block carries a breakpoint', () => {
    const convs = conversations(states);
    expect(convs.length).toBeGreaterThan(10);
    const sys = system(setup, 'p2', persona('teacher'));
    for (let i = 0; i + 1 < convs.length; i++) {
      const now = request('m', sys, convs[i]!), next = request('m', sys, convs[i + 1]!);
      const marked = next.messages.flatMap((m) => m.content).filter((b) => (b as { cache_control?: unknown }).cache_control);
      expect(marked).toHaveLength(1);
      expect(next.messages.at(-1)!.content.at(-1)!).toHaveProperty('cache_control');
      // The earlier request's messages, breakpoint aside, are a prefix of the later one's.
      const earlier = now.messages.map((m) => ({ ...m, content: m.content.map(strip) }));
      const prefix = next.messages.slice(0, earlier.length).map((m) => ({ ...m, content: m.content.map(strip) }));
      expect(JSON.stringify(prefix)).toBe(JSON.stringify(earlier));
      expect(JSON.stringify(next.tools)).toBe(JSON.stringify(now.tools));
      expect(next.tool_choice).toEqual(now.tool_choice);
    }
  }, 120_000);

  it('puts the result of the last tool call first in the next message, as the API requires', () => {
    const c = conversations(states)[3]!;
    const last = c.messages.at(-1)!;
    expect(last.role).toBe('user');
    expect(last.content[0]).toMatchObject({ type: 'tool_result' });
  });
});

describe("the game's cache", () => {
  it('keeps every breakpoint an hour, system text saved with five minutes included', () => {
    const c = withTurn({ messages: [] }, 'hello');
    const body = request('claude-sonnet-5-5', [{ type: 'text', text: 'system', cache_control: { type: 'ephemeral' } }], c);
    expect(body.system[0]!.cache_control).toEqual({ type: 'ephemeral', ttl: '1h' });
    expect(body.messages.at(-1)!.content.at(-1)!.cache_control).toEqual({ type: 'ephemeral', ttl: '1h' });
  });
});
