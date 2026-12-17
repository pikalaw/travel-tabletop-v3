/** The prompt for Claude's seat (v3.5 M1 task 3): cache-friendly and deterministic. */
import { describe, expect, it } from 'vitest';
import type { GameState } from '../../src/engine/types';
import { persona } from '../../src/host/ai/personas';
import { request, system, withCache, withReply, withTurn } from '../../src/host/ai/claude/prompt';
import { CACHE_ITEM, cacheTtl } from '../../src/host/ai/device';
import { PROMPTS } from '../../src/host/ai/claude/prompts';
import { namedIn, seen } from '../../src/host/ai/seen';
import { randomGameStates } from './games';

describe("Claude's prompt", () => {
  const states = randomGameStates(31);
  const s = states[0]!;

  it("has a card reference with every card of the seat's own deck and every token once, sorted", () => {
    const ref = seen(s, 'p2').ownCards().split('\n');
    const own = new Set(s.setup.players.p2.deck);
    const names = [...new Set(Object.entries(s.setup.cards).filter(([id, c]) => own.has(id) || c.token).map(([, c]) => c.name))].sort();
    expect(ref.map((l) => l.split(' · ')[0])).toEqual(names);
  });

  it('builds the same system text every time, with one cache breakpoint', () => {
    const a = system(seen(s, 'p2'), 'p2', persona('teacher')), b = system(seen(structuredClone(s), 'p2'), 'p2', persona('teacher'));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.filter((x) => x.cache_control)).toHaveLength(1);
  });

  it("won't start a seat on a version that lists both decks (before v13)", () => {
    expect(() => system(seen(s, 'p2'), 'p2', persona('teacher'), PROMPTS.v11!)).toThrow(/only versions from v13/);
  });

  it('puts the results of the last tool calls first in the next message, as the API requires', () => {
    let c = withTurn({ messages: [] }, 'first');
    c = withReply(c, [{ type: 'tool_use', id: 'toolu_1', name: 'choose', input: { reasoning: 'x', option: 1 } }]);
    c = withTurn(c, 'again', [{ toolUseId: 'toolu_1', result: 'refused: no' }]);
    const last = c.messages.at(-1)!;
    expect(last.role).toBe('user');
    expect(last.content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'toolu_1' });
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

  it('v6 and v7 end every message with a line for the persona; v13 keeps the persona in the system text', () => {
    const teacher = persona('teacher');
    expect(PROMPTS.v6!.PERSONA!.reminder(teacher.short)).toBe(`As your <persona> says: ${teacher.short}`);
    expect(PROMPTS.v7!.PERSONA!.reminder(teacher.short)).toBe('Play as your <persona> says.');
    const v13 = (system(seen(s, 'p2'), 'p2', teacher)[0] as { text: string }).text;
    expect(v13).toContain(teacher.play);
    expect(v13).toContain(`Your name in this game is ${s.setup.players.p2.name} [p2]; your opponent is ${s.setup.players.p1.name} [p1].`);
  });

  it("knows only its own deck: its cards and the tokens in the reference, the opponent's once public", () => {
    const ref = (system(seen(s, 'p2'), 'p2', persona('toph'))[0] as { text: string }).text;
    const name = (p: 'p1' | 'p2') => new Set(s.setup.players[p].deck.map((id) => s.setup.cards[id]!.name));
    const mine = name('p2');
    const theirs = [...name('p1')].filter((n) => !mine.has(n) && !/^(Plains|Island|Swamp|Mountain|Forest)$/.test(n));
    expect(theirs.length).toBeGreaterThan(0);
    for (const n of theirs) expect(ref).not.toContain(`\n${n} ·`);
    expect(ref).toContain("Your opponent's deck is hidden from you");
    // Seen once its name is public: in a log line, or on the board.
    const one = theirs[0]!;
    const withLine = (text: string): GameState => ({ ...s, events: [...s.events, { turn: 3, text } as GameState['events'][number]] });
    expect(seen(withLine('Turn 3: Lawrence plays Island'), 'p2').opponentCards().some((l) => l.startsWith(`${one} ·`))).toBe(false);
    expect(seen(withLine(`Turn 3: Lawrence casts ${one}`), 'p2').opponentCards().join('\n')).toContain(`${one} ·`);
  });

  it("doesn't count a name seen inside a longer one", () => {
    expect(namedIn('Sokka', 'Turn 2: A casts Sokka, Lateral Strategist')).toBe(false);
    expect(namedIn('Sokka', 'Turn 2: A casts Sokka')).toBe(true);
  });

  it("names the seat's own packets (v13), and how they were picked, never the opponent's", () => {
    const text = (decks?: Parameters<typeof system>[4]) => (system(seen(s, 'p2'), 'p2', persona('toph'), PROMPTS.v13!, decks)[0] as { text: string }).text;
    const decks = { mine: ['Toph', 'Earthbending (2)', 'Earth Rumble (1)'], theirs: ['Gliding (1)', 'Gliding (2)', 'Aang'] };
    expect(text({ ...decks, pick: { by: 'random' } })).toContain('yours is three packets of 20 cards, Toph, Earthbending (2) and Earth Rumble (1). They were picked at random.');
    expect(text({ ...decks, pick: { by: 'person' } })).toContain('Your opponent picked them for you.');
    expect(text({ ...decks, pick: { by: 'claude', reasoning: 'Reach.', note: 'He rarely blocks early: race him.' } as never })).toContain('Your note to yourself from the pick: "He rarely blocks early: race him."');
    expect(text(decks)).not.toContain('Gliding');
    expect(text()).not.toContain('The decks:'); // a run with no packets (a test position)
  });
});
