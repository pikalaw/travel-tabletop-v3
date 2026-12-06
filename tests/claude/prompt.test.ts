/** The prompt for Claude's seat (v3.5 M1 task 3): cache-friendly and deterministic. */
import { describe, expect, it } from 'vitest';
import type { GameState } from '../../src/engine/types';
import { ask, questionText } from '../../src/host/claude/questions';
import { persona } from '../../src/host/claude/personas';
import { cardReference, request, seenCards, system, turnText, withCache, withReply, withTurn, type Block, type Conversation } from '../../src/host/claude/prompt';
import { CACHE_ITEM, cacheTtl } from '../../src/host/claude/brains';
import { PROMPTS } from '../../src/host/claude/prompts';
import { newSeat } from '../../src/host/claude/seat';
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
  it('keeps every breakpoint five minutes by default, system text saved with an hour included', () => {
    const c = withTurn({ messages: [] }, 'hello');
    const body = request('claude-sonnet-5-5', [{ type: 'text', text: 'system', cache_control: { type: 'ephemeral', ttl: '1h' } }], c);
    expect(body.system[0]!.cache_control).toEqual({ type: 'ephemeral', ttl: '5m' });
    expect(body.messages.at(-1)!.content.at(-1)!.cache_control).toEqual({ type: 'ephemeral', ttl: '5m' });
  });

  it("sets every breakpoint to the device's lifetime, read at each call", async () => {
    const c = withTurn({ messages: [] }, 'hello');
    const body = request('claude-sonnet-5-5', [{ type: 'text', text: 'system', cache_control: { type: 'ephemeral' } }], c);
    const hour = withCache(body, '1h');
    expect([hour.system[0]!.cache_control, hour.messages.at(-1)!.content.at(-1)!.cache_control]).toEqual([{ type: 'ephemeral', ttl: '1h' }, { type: 'ephemeral', ttl: '1h' }]);
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null };
    expect(cacheTtl(storage)).toBe('5m');
    store.set(CACHE_ITEM, '1h');
    expect(cacheTtl(storage)).toBe('1h');
  });
});

describe('where the persona goes', () => {
  const s = randomGameStates(5, 1)[0]!;
  it('opens the system text up to v5; from v6 it closes it, in <persona> tags, and every message ends with its line', () => {
    const teacher = persona('teacher');
    const v5 = system(s.setup, 'p2', teacher, PROMPTS.v5!)[0]!;
    expect('text' in v5 && v5.text.startsWith(teacher.play)).toBe(true);
    const v6 = system(s.setup, 'p2', teacher, PROMPTS.v6!)[0]!;
    expect('text' in v6 && v6.text.trimEnd().endsWith(`${teacher.play}\nYour name in this game is ${s.setup.players.p2.name} [p2]; your opponent is ${s.setup.players.p1.name} [p1].\n</persona>`)).toBe(true);
    expect(PROMPTS.v6!.PERSONA!.reminder(teacher.short)).toBe(`As your <persona> says: ${teacher.short}`);
    expect(PROMPTS.v7!.PERSONA!.reminder(teacher.short)).toBe('Play as your <persona> says.');
    expect(turnText({ events: [], board: 'B', question: 'Q', reminder: 'R' }).endsWith('Q\n\nR')).toBe(true);
    expect(turnText({ events: [], board: 'B', question: 'Q' }).endsWith('Q')).toBe(true);
    // A seat keeps the line with its system text: one begun under v5 has none.
    expect(newSeat(s, 'p2', teacher, PROMPTS.v6!).personaLine).toBe(`As your <persona> says: ${teacher.short}`);
    expect(newSeat(s, 'p2', teacher, PROMPTS.v5!).personaLine).toBeUndefined();
  });

  it("knows only its own deck from v13: its cards and the tokens in the reference, the opponent's once public", () => {
    const ref = (prompt: string) => (system(s.setup, 'p2', persona('toph'), PROMPTS[prompt]!)[0] as { text: string }).text;
    const name = (p: 'p1' | 'p2') => new Set(s.setup.players[p].deck.map((id) => s.setup.cards[id]!.name));
    const mine = name('p2');
    const theirs = [...name('p1')].filter((n) => !mine.has(n) && !/^(Plains|Island|Swamp|Mountain|Forest)$/.test(n));
    expect(theirs.length).toBeGreaterThan(0);
    for (const n of theirs) {
      expect(ref('v11')).toContain(`\n${n} ·`);
      expect(ref('v13')).not.toContain(`\n${n} ·`);
    }
    expect(ref('v13')).toContain("Your opponent's deck is hidden from you");
    // Seen once its name is public: in a log line, or on the board.
    const one = theirs[0]!;
    expect(seenCards(s.setup, 'p2', 'p1', 'Turn 3: Lawrence plays Island')).toEqual([]);
    expect(seenCards(s.setup, 'p2', 'p1', `Turn 3: Lawrence casts ${one}`).join('\n')).toContain(`${one} ·`);
  });

  it("doesn't count a name seen inside a longer one", () => {
    const setup = { ...s.setup, players: { p1: { name: 'A', deck: ['x'] }, p2: { name: 'B', deck: ['y'] } }, cards: { x: { ...Object.values(s.setup.cards)[0]!, name: 'Sokka' }, y: { ...Object.values(s.setup.cards)[0]!, name: 'Gran-Gran' } } };
    expect(seenCards(setup, 'p2', 'p1', 'Turn 2: A casts Sokka, Lateral Strategist')).toEqual([]);
    expect(seenCards(setup, 'p2', 'p1', 'Turn 2: A casts Sokka')).toHaveLength(1);
  });

  it('names the decks from v11: each player\'s packets, and how Claude\'s were picked', () => {
    const text = (prompt: string, decks?: Parameters<typeof system>[4]) => (system(s.setup, 'p2', persona('toph'), PROMPTS[prompt]!, decks)[0] as { text: string }).text;
    const decks = { mine: ['Toph', 'Earthbending (2)', 'Earth Rumble (1)'], theirs: ['Gliding (1)', 'Gliding (2)', 'Aang'] };
    const picked = text('v11', { ...decks, pick: { by: 'claude', reasoning: 'Earth packets, solid green mana.' } as never });
    expect(picked).toContain('The decks: yours is three packets of 20 cards, Toph, Earthbending (2) and Earth Rumble (1). You picked them before the game, for this reason: "Earth packets, solid green mana". Your opponent\'s is Gliding (1), Gliding (2) and Aang.');
    expect(text('v11', { ...decks, pick: { by: 'random' } })).toContain('Earth Rumble (1). They were picked at random. Your opponent');
    expect(text('v11', { ...decks, pick: { by: 'person' } })).toContain('Your opponent picked them for you.');
    expect(text('v11', decks)).toContain('Earth Rumble (1). Your opponent\'s is');
    expect(text('v11', { ...decks, pick: { by: 'claude', reasoning: 'Reach.', note: 'He rarely blocks early: race him.' } as never }))
      .toContain('Your opponent\'s is Gliding (1), Gliding (2) and Aang. Your note to yourself from the pick: "He rarely blocks early: race him."');
    expect(text('v10', decks)).not.toContain('The decks:'); // a version a run has used stays as it was
    expect(text('v11')).not.toContain('The decks:'); // a run with no packets (a test position)
  });
});

