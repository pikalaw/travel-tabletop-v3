/** Gemini as a provider of AI seats: whole games against its stand-in, its exchange on a retry, the client and prices. No test calls the API. */
import { describe, expect, it } from 'vitest';
import { answer } from '../../src/engine/engine';
import type { GameState, PlayerId } from '../../src/engine/types';
import { current } from '../../src/host/controller';
import { askAdvisor, newAdvisorSave } from '../../src/host/ai/advisor';
import { BrainError } from '../../src/host/ai/brain';
import { geminiBrain, GEMINI_MODEL, GEMINI_MODELS, type GeminiCall } from '../../src/host/ai/gemini/brain';
import { call, checkKey } from '../../src/host/ai/gemini/client';
import { cost, priceOn } from '../../src/host/ai/gemini/prices';
import type { Part, request } from '../../src/host/ai/gemini/prompt';
import { geminiStandIn } from '../../src/host/ai/gemini/standin';
import { playMatch } from '../../src/host/ai/match';
import { pickPackets } from '../../src/host/ai/packets';
import { persona } from '../../src/host/ai/personas';
import { ask, safeDefault } from '../../src/host/ai/questions';
import { decide, newSeat } from '../../src/host/ai/seat';
import { POSITIONS } from '../../scripts/positions';
import { claudeBrain, CLAUDE_MODELS } from '../../src/host/ai/claude/brain';
import { cost as claudeCost } from '../../src/host/ai/claude/prices';
import { standIn } from '../../src/host/ai/claude/standin';
import { deviceBrain, modelSetting, thinkingSetting } from '../../src/host/ai/device';
import { randomAnswer } from '../random-player';
import { randomGameStates } from './games';

type Body = ReturnType<typeof request>;
const randomPlayer = (s: GameState) => { const c = randomAnswer(s); return 'refused' in answer(s, c) ? safeDefault(s) : c; };

/** Gemini over a request function, with each request kept. */
function recording(send: GeminiCall) {
  const bodies: { model: string; body: Body }[] = [];
  return { bodies, brain: geminiBrain({ call: (model, body) => { bodies.push({ model, body: structuredClone(body) }); return send(model, body); } }) };
}
const reply = (parts: Part[], finishReason = 'STOP') => ({ parts, usage: { promptTokenCount: 10, candidatesTokenCount: 5 }, finishReason, ms: 1, cost: 0, attempts: 1 });

describe('Gemini as a provider', () => {
  it('plays whole games through the shared seat, wrong answers and all, knowing only its own deck', async () => {
    for (const seed of [42, 7]) {
      const { brain, bodies } = recording(geminiStandIn({ seed, wrongRate: 0.3, ms: 0 }));
      const s0 = randomGameStates(seed, 1)[0]!;
      const seat = newSeat(s0, 'p2', persona('toph'), brain);
      const players: Record<PlayerId, (s: GameState) => unknown> = { p1: randomPlayer, p2: (s) => decide(seat, s, brain) };
      const g = await playMatch(s0.setup, seed, players as never, 3000);
      expect(current(g).result).toBeTruthy();
      expect(seat.brain).toMatchObject({ provider: 'gemini', model: GEMINI_MODEL, version: 'v1' });
      // The seat's persona copy says Gemini plays it, though Toph was written with Claude's model.
      expect(seat.persona.brain).toEqual({ provider: 'gemini', model: GEMINI_MODEL });
      expect(bodies.every((b) => b.model === GEMINI_MODEL)).toBe(true);
      expect(seat.records.some((r) => r.how === 'retried')).toBe(true);
      expect(seat.records.reduce((n, r) => n + r.cost, 0)).toBeGreaterThan(0);
      // Its own cards in the system instruction, the opponent's nowhere there.
      const sys = bodies[0]!.body.systemInstruction.parts[0]!.text;
      const theirs = s0.setup.players.p1.deck.map((id) => s0.setup.cards[id]!.name).filter((n) => !s0.setup.players.p2.deck.some((id) => s0.setup.cards[id]!.name === n) && !/^(Plains|Island|Swamp|Mountain|Forest)$/.test(n));
      for (const n of theirs) expect(sys).not.toContain(`\n${n} ·`);
    }
  }, 120_000);

  it('on a retry sends its reply back as it came, thought signature and all, then the result of each call', async () => {
    const land = POSITIONS.find((p) => p.name === 'land drop')!;
    const { s, ids } = land.build();
    const playLand = (ask(s) as { options: { label: string }[] }).options.findIndex((o) => o.label.startsWith('Play ')) + 1;
    const replies = [
      reply([{ text: 'Thinking…', thought: true, thoughtSignature: 'sig-a' }, { functionCall: { name: 'say', args: { text: 'Hi!' } }, thoughtSignature: 'sig-b' }, { functionCall: { name: 'choose', args: { reasoning: 'Oops.', option: 99 } } }]),
      reply([{ functionCall: { name: 'choose', args: { reasoning: 'Land.', option: playLand } }, thoughtSignature: 'sig-c' }]),
    ];
    const { brain, bodies } = recording(async () => replies.shift()!);
    const seat = newSeat(s, land.claude, persona('teacher'), brain);
    expect(await decide(seat, s, brain)).toEqual({ kind: 'play', object: ids.land });
    expect(seat.records[0]).toMatchObject({ how: 'retried', calls: 2, say: 'Hi!' });
    const c = bodies[1]!.body.contents;
    expect(c.map((x) => x.role)).toEqual(['user', 'model', 'user']);
    expect(c[1]!.parts).toEqual(bodies[0] && [{ text: 'Thinking…', thought: true, thoughtSignature: 'sig-a' }, { functionCall: { name: 'say', args: { text: 'Hi!' } }, thoughtSignature: 'sig-b' }, { functionCall: { name: 'choose', args: { reasoning: 'Oops.', option: 99 } } }]);
    expect(c[2]!.parts.slice(0, 2)).toEqual([{ functionResponse: { name: 'say', response: { result: 'said' } } }, { functionResponse: { name: 'choose', response: { result: expect.stringMatching(/^refused: /) } } }]);
    expect(c[2]!.parts[2]).toMatchObject({ text: expect.stringMatching(/^Your answer was refused: .*Answer the same question again\.$/) });
  });

  it('retries a reply cut off before its answer, told why', async () => {
    const land = POSITIONS.find((p) => p.name === 'land drop')!;
    const { s, ids } = land.build();
    const playLand = (ask(s) as { options: { label: string }[] }).options.findIndex((o) => o.label.startsWith('Play ')) + 1;
    const replies = [reply([], 'MAX_TOKENS'), reply([{ functionCall: { name: 'choose', args: { reasoning: 'Land.', option: playLand } } }])];
    const { brain, bodies } = recording(async () => replies.shift()!);
    const seat = newSeat(s, land.claude, persona('teacher'), brain);
    expect(await decide(seat, s, brain)).toEqual({ kind: 'play', object: ids.land });
    expect(seat.records[0]!.refusals).toEqual([expect.stringMatching(/ran out of room \(16000 tokens\)/)]);
    expect(bodies[0]!.body.generationConfig.maxOutputTokens).toBe(16_000);
  });

  it('picks packets, and advises with a follow-up that goes on from its advice', async () => {
    const { brain } = recording(geminiStandIn({ seed: 3, ms: 0 }));
    const pick = await pickPackets(persona('expert'), brain, 3);
    expect(pick.how).toBe('asked');
    expect(new Set(pick.packets).size).toBe(3);
    const s = randomGameStates(9, 1)[0]!;
    const me = s.decision!.player;
    const rec = recording(geminiStandIn({ seed: 4, ms: 0 }));
    const a = newAdvisorSave(s, me, rec.brain);
    expect(await askAdvisor(a, s, rec.brain)).toBeTruthy();
    expect(await askAdvisor(a, s, rec.brain, 'why?')).toMatch(/^\(stand-in\) more: The player asks: "why\?"/);
    const sys = rec.bodies[0]!.body.systemInstruction.parts[0]!.text;
    expect(sys.startsWith('You are not playing this game. You are a coach')).toBe(true);
    expect(rec.bodies[1]!.body.contents).toHaveLength(3); // the first ask, the advice, the follow-up
  });
});

describe("Gemini's client and prices", () => {
  const ok = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
  const body = { systemInstruction: { parts: [{ text: 's' }] }, contents: [], tools: [], toolConfig: { functionCallingConfig: { mode: 'AUTO' as const } }, generationConfig: { maxOutputTokens: 1 } } as unknown as Body;

  it('sends the key in a header, never the URL, and reads the reply, its usage and cost', async () => {
    let url = '', key = '';
    const f = (async (u: string, init: RequestInit) => { url = u; key = (init.headers as Record<string, string>)['x-goog-api-key']!; return ok({ candidates: [{ content: { parts: [{ text: 'hi' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 1000, cachedContentTokenCount: 600, candidatesTokenCount: 100, thoughtsTokenCount: 200 } }); }) as typeof fetch;
    const r = await call('gemini-3.8-flash', body, { key: 'AIza-test', fetch: f });
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent');
    expect(url).not.toContain('AIza');
    expect(key).toBe('AIza-test');
    expect(r).toMatchObject({ parts: [{ text: 'hi' }], finishReason: 'STOP' });
    expect(r.cost).toBeCloseTo(cost('gemini-3.8-flash', r.usage), 12);
  });

  it('refuses a bad key at once, and retries what is worth retrying', async () => {
    const bad = (async () => new Response(JSON.stringify({ error: { message: 'API key not valid. Please pass a valid API key.' } }), { status: 400 })) as unknown as typeof fetch;
    await expect(call('gemini-3.8-flash', body, { key: 'x', fetch: bad })).rejects.toMatchObject({ kind: 'auth' });
    let n = 0;
    const flaky = (async () => (++n < 3 ? new Response('busy', { status: 503 }) : ok({ candidates: [{ content: { parts: [] }, finishReason: 'STOP' }], usageMetadata: {} }))) as unknown as typeof fetch;
    const r = await call('gemini-3.8-flash', body, { key: 'x', fetch: flaky, sleep: async () => undefined });
    expect(r.attempts).toBe(3);
    expect(await checkKey('x', 'gemini-3.8-flash', { fetch: bad })).toBeInstanceOf(BrainError);
  });

  it('prices input, the cached part, and output with thinking, at the price in force that day', () => {
    expect(priceOn('gemini-3.8-flash', '2026-12-31')).toMatchObject({ input: 0.75, output: 3.75, cached: 0.075 });
    expect(priceOn('gemini-3.8-flash', '2027-01-01')).toMatchObject({ input: 1.5, output: 7.5, cached: 0.15 });
    const u = { promptTokenCount: 1_000_000, cachedContentTokenCount: 400_000, candidatesTokenCount: 100_000, thoughtsTokenCount: 100_000 };
    expect(cost('gemini-3.8-flash', u, '2026-12-17')).toBeCloseTo(0.6 * 0.75 + 0.4 * 0.075 + 0.2 * 3.75, 9);
    expect(() => cost('gemini-nothing', u)).toThrow(/No price/);
  });
});

describe('thinking levels', () => {
  const land = () => { const p = POSITIONS.find((x) => x.name === 'land drop')!; return { p, ...p.build() }; };

  it("Gemini sends its level with every request; with none, the model's default", async () => {
    const { p, s } = land();
    for (const thinking of ['low', undefined] as const) {
      const bodies: Body[] = [];
      const brain = geminiBrain({ call: (m, b) => { bodies.push(b); return geminiStandIn({ seed: 1, ms: 0 })(m, b); }, ...(thinking ? { thinking } : {}) });
      expect(brain.thinking).toBe(thinking);
      await decide(newSeat(s, p.claude, persona('teacher'), brain), s, brain);
      expect(bodies.length).toBeGreaterThan(0);
      for (const b of bodies) expect(b.generationConfig.thinkingConfig).toEqual(thinking ? { thinkingLevel: 'low' } : undefined);
    }
  });

  it("Claude sends its effort below high; at high, none, so its requests are as before", async () => {
    const { p, s } = land();
    for (const effort of ['medium', 'high', undefined] as const) {
      const bodies: Record<string, unknown>[] = [];
      const brain = claudeBrain({ call: (b) => { bodies.push(b as never); return standIn({ seed: 1, ms: 0 })(b); }, ...(effort ? { effort } : {}) });
      await decide(newSeat(s, p.claude, persona('teacher'), brain), s, brain);
      for (const b of bodies) expect(b.output_config).toEqual(effort === 'medium' ? { effort: 'medium' } : undefined);
    }
  });

  it('a level comes from Settings, with each provider\'s default, and reaches the device\'s brain', () => {
    const store = new Map<string, string>([['tt3.gemini.key', 'k'], ['tt3.claude.key', 'k']]);
    const storage = { getItem: (k: string) => store.get(k) ?? null };
    expect(thinkingSetting(storage, 'gemini')).toBe('low');
    expect(thinkingSetting(storage, 'claude')).toBe('medium');
    store.set('tt3.gemini.thinking', 'high'); store.set('tt3.claude.thinking', 'nonsense');
    expect(thinkingSetting(storage, 'gemini')).toBe('high');
    expect(thinkingSetting(storage, 'claude')).toBe('medium');
    expect(deviceBrain(storage, 'gemini', 'medium')!.thinking).toBe('medium');
    expect(deviceBrain(storage, 'claude')!.thinking).toBeUndefined(); // a seat saved before levels
  });

  it("a model comes from Settings, 3.8 Flash by default; a new seat plays on it, a saved seat keeps its own", async () => {
    const store = new Map<string, string>([['tt3.gemini.key', 'k']]);
    const storage = { getItem: (k: string) => store.get(k) ?? null };
    expect(modelSetting(storage, 'gemini')).toBe(GEMINI_MODEL);
    store.set('tt3.gemini.model', 'gemini-unknown');
    expect(modelSetting(storage, 'gemini')).toBe(GEMINI_MODEL);
    for (const m of GEMINI_MODELS) {
      store.set('tt3.gemini.model', m.id);
      expect(modelSetting(storage, 'gemini'), m.id).toBe(m.id);
      expect(deviceBrain(storage, 'gemini')!.modelFor(persona('teacher')), m.id).toBe(m.id);
      expect(cost(m.id, { promptTokenCount: 1e6 }), `${m.id} has a price`).toBeGreaterThan(0);
    }
    const { p, s } = land();
    const bodies: { model: string }[] = [];
    const call: GeminiCall = (model, body) => { bodies.push({ model }); return geminiStandIn({ seed: 1, ms: 0 })(model, body); };
    const brain = geminiBrain({ call, model: 'gemini-helium' });
    await decide(newSeat(s, p.claude, persona('teacher'), brain), s, brain);
    expect(bodies.length).toBeGreaterThan(0);
    expect(bodies.every((b) => b.model === 'gemini-helium')).toBe(true);
    // A saved seat's persona names its model: it keeps it whatever Settings holds now.
    const saved = { ...persona('teacher'), brain: { provider: 'gemini' as const, model: 'gemini-4-neon' } };
    expect(brain.modelFor(saved)).toBe('gemini-4-neon');
  });

  it("Claude's model comes from Settings, Sonnet 5.5 by default; a new seat and the deck pick play on it", async () => {
    const store = new Map<string, string>([['tt3.claude.key', 'k']]);
    const storage = { getItem: (k: string) => store.get(k) ?? null };
    expect(modelSetting(storage, 'claude')).toBe('claude-sonnet-5-5');
    for (const m of CLAUDE_MODELS) {
      store.set('tt3.claude.model', m.id);
      expect(modelSetting(storage, 'claude'), m.id).toBe(m.id);
      expect(deviceBrain(storage, 'claude')!.modelFor(persona('teacher')), m.id).toBe(m.id);
      expect(claudeCost(m.id, { input_tokens: 1e6, output_tokens: 0 }), `${m.id} has a price`).toBeGreaterThan(0);
    }
    const bodies: { model: string }[] = [];
    const brain = claudeBrain({ call: (b) => { bodies.push(b as never); return standIn({ seed: 1, ms: 0 })(b); }, model: 'claude-haiku-5-5' });
    await pickPackets(persona('teacher'), brain, 1);
    const { p, s } = land();
    await decide(newSeat(s, p.claude, { ...persona('teacher'), brain: { provider: 'claude', model: brain.modelFor(persona('teacher')) } }, brain), s, brain);
    expect(bodies.length).toBeGreaterThan(1);
    expect(bodies.every((b) => b.model === 'claude-haiku-5-5')).toBe(true);
  });

  it("Claude sends effort unless it is the model's own: none at high on Sonnet, none at medium on Haiku and Opus", async () => {
    const { p, s } = land();
    const cases = [
      ['claude-sonnet-5-5', 'high', undefined], ['claude-sonnet-5-5', 'medium', 'medium'],
      ['claude-haiku-5-5', 'medium', undefined], ['claude-haiku-5-5', 'high', 'high'], ['claude-haiku-5-5', 'low', 'low'],
      ['claude-opus-5-5', 'medium', undefined], ['claude-opus-5-5', 'high', 'high'],
    ] as const;
    for (const [model, effort, sent] of cases) {
      const bodies: Record<string, unknown>[] = [];
      const brain = claudeBrain({ call: (b) => { bodies.push(b as never); return standIn({ seed: 1, ms: 0 })(b); }, effort, model });
      await decide(newSeat(s, p.claude, { ...persona('teacher'), brain: { provider: 'claude', model } }, brain), s, brain);
      for (const b of bodies) expect(b.output_config, `${model} at ${effort}`).toEqual(sent ? { effort: sent } : undefined);
    }
  });
});
