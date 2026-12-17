/** The API client (v3.5 M1 task 4), against a fake fetch: retries, errors, cost and the budget stop. */
import { describe, expect, it } from 'vitest';
import { BrainError } from '../../src/host/ai/brain';
import { call, Meter } from '../../src/host/ai/claude/client';
import { cost } from '../../src/host/ai/claude/prices';

const ok = (usage = { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 5000, cache_creation_input_tokens: 0 }) =>
  new Response(JSON.stringify({ content: [{ type: 'tool_use', id: 't1', name: 'choose', input: { option: 1 } }], usage, stop_reason: 'tool_use' }), { status: 200 });
const fail = (status: number, headers: Record<string, string> = {}) => new Response(JSON.stringify({ error: { message: `nope ${status}` } }), { status, headers });

/** A fetch that answers with the given responses in turn, and records what was sent. */
function fakeFetch(...answers: (Response | Error)[]) {
  const sent: RequestInit[] = [];
  const f = (async (_url: string, init: RequestInit) => {
    sent.push(init);
    const a = answers.shift()!;
    if (a instanceof Error) throw a;
    return a;
  }) as unknown as typeof fetch;
  return { f, sent };
}
const noSleep = async () => {};
const body = { model: 'claude-sonnet-5-5', messages: [] };

describe('the API client', () => {
  it('sends the key and the direct-browser header, and reports usage and cost', async () => {
    const { f, sent } = fakeFetch(ok());
    const r = await call(body, { key: 'k', fetch: f, sleep: noSleep });
    const h = sent[0]!.headers as Record<string, string>;
    expect(h['x-api-key']).toBe('k');
    expect(h['anthropic-dangerous-direct-browser-access']).toBe('true');
    expect(h['anthropic-version']).toBe('2023-06-01');
    expect(r.content[0]).toMatchObject({ type: 'tool_use' });
    // Sonnet 5.5: 1000 × $2 + 200 × $10 + 5000 × $0.10, per million.
    expect(r.cost).toBeCloseTo((2000 + 2000 + 500) / 1e6, 10);
  });

  it('retries network errors, rate limits and overloads, honouring retry-after', async () => {
    const waits: number[] = [];
    const { f, sent } = fakeFetch(new Error('offline'), fail(429, { 'retry-after': '7' }), fail(529), ok());
    const r = await call(body, { key: 'k', fetch: f, sleep: async (ms) => { waits.push(ms); } });
    expect(sent).toHaveLength(4);
    expect(r.attempts).toBe(4);
    expect(waits).toEqual([1000, 7000, 4000]);
  });

  it("doesn't retry a refused key or a bad request, and says which", async () => {
    await expect(call(body, { key: 'k', fetch: fakeFetch(fail(401)).f, sleep: noSleep })).rejects.toMatchObject({ kind: 'auth' });
    await expect(call(body, { key: 'k', fetch: fakeFetch(fail(400)).f, sleep: noSleep })).rejects.toMatchObject({ kind: 'request' });
  });

  it('gives up after its retries with the last error', async () => {
    const { f } = fakeFetch(fail(503), fail(503), fail(503));
    await expect(call(body, { key: 'k', fetch: f, sleep: noSleep, retries: 2 })).rejects.toBeInstanceOf(BrainError);
  });

  it('stops before a call once the budget is spent', async () => {
    const meter = new Meter(0.004);
    await call(body, { key: 'k', fetch: fakeFetch(ok()).f, sleep: noSleep, meter });
    expect(meter.spent).toBeGreaterThan(0.004);
    const { f, sent } = fakeFetch(ok());
    await expect(call(body, { key: 'k', fetch: f, sleep: noSleep, meter })).rejects.toMatchObject({ kind: 'budget' });
    expect(sent).toHaveLength(0);
  });

  it("prices an hour's cache writes at 2x input and five minutes' at 1.25x, from the usage breakdown", () => {
    const m = 'claude-sonnet-5-5'; // $2 in, $10 out, $2.50 and $4 a million written, $0.10 read
    expect(cost(m, { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 1e6, cache_creation: { ephemeral_1h_input_tokens: 1e6 } })).toBeCloseTo(4);
    expect(cost(m, { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 1e6 })).toBeCloseTo(2.5); // no breakdown: five minutes
    expect(cost(m, { input_tokens: 1e6, output_tokens: 1e6, cache_read_input_tokens: 1e6, cache_creation_input_tokens: 3e6, cache_creation: { ephemeral_5m_input_tokens: 1e6, ephemeral_1h_input_tokens: 2e6 } })).toBeCloseTo(2 + 10 + 0.1 + 2.5 + 8);
  });

  it('refuses to price a model it has no price for', () => {
    expect(() => cost('claude-unknown', { input_tokens: 1, output_tokens: 1 })).toThrow(/No price/);
  });
});
