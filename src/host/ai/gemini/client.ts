/**
 * The Gemini API client for an AI seat: `generateContent` with plain `fetch`, so the app (in a
 * browser) and the measurement script (in Node) share it. The key goes in the `x-goog-api-key`
 * header, never the URL. Retries what's worth retrying, reports every response's token usage and
 * cost, and stops before a call once a budget is spent. `fetch` and the clock can be swapped for
 * tests: no test calls the API.
 */
import { BrainError, Meter } from '../brain';
import { cost, type Usage } from './prices';
import type { Part, request } from './prompt';

export const API = 'https://generativelanguage.googleapis.com/v1beta/models';

export interface Reply { parts: Part[]; usage: Usage; finishReason: string; ms: number; cost: number; attempts: number }

export interface ClientOptions {
  key: string;
  meter?: Meter;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Retries after the first attempt, for network errors, 429 and 5xx. */
  retries?: number;
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Sends one request to `model`; retries with backoff (honouring retry-after), then throws a BrainError. */
export async function call(model: string, body: ReturnType<typeof request>, o: ClientOptions): Promise<Reply> {
  const meter = o.meter ?? new Meter();
  if (meter.spent >= meter.budget) throw new BrainError('budget', `The budget of $${meter.budget.toFixed(2)} is spent`);
  const doFetch = o.fetch ?? fetch, sleep = o.sleep ?? realSleep, now = o.now ?? Date.now;
  const retries = o.retries ?? 4;
  const start = now();
  let last = new BrainError('network', 'No attempt made');
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt) await sleep(last.retryAfter ? last.retryAfter * 1000 : Math.min(30_000, 1000 * 2 ** (attempt - 1)));
    let res: Response;
    try {
      res = await doFetch(`${API}/${model}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': o.key }, body: JSON.stringify(body) });
    } catch (e) {
      last = new BrainError('network', `Gemini can't be reached: ${(e as Error).message}`);
      continue;
    }
    if (res.ok) {
      const data = await res.json() as { candidates?: { content?: { parts?: Part[] }; finishReason?: string }[]; usageMetadata?: Usage; promptFeedback?: { blockReason?: string } };
      const c = data.candidates?.[0];
      const usage = data.usageMetadata ?? {};
      const dollars = cost(model, usage);
      meter.add(dollars);
      const finishReason = c?.finishReason ?? data.promptFeedback?.blockReason ?? 'NONE';
      return { parts: c?.content?.parts ?? [], usage, finishReason, ms: now() - start, cost: dollars, attempts: attempt + 1 };
    }
    const text = await res.text().catch(() => '');
    const message = errorMessage(text) ?? `HTTP ${res.status}`;
    if (res.status === 401 || res.status === 403 || /API key/i.test(message)) throw new BrainError('auth', `The API key was refused: ${message}`, res.status);
    if (res.status === 400 || res.status === 404 || res.status === 413) throw new BrainError('request', message, res.status);
    last = new BrainError(res.status === 429 ? 'rate' : res.status === 503 ? 'overloaded' : 'server', message, res.status);
    last.retryAfter = Number(res.headers.get('retry-after')) || undefined;
  }
  throw last;
}

function errorMessage(body: string): string | undefined {
  try { return (JSON.parse(body) as { error?: { message?: string } }).error?.message; } catch { return body || undefined; }
}

/** The key check: the model's description, which costs nothing. Null when the key works, else why not. */
export async function checkKey(key: string, model: string, o: Pick<ClientOptions, 'fetch'> = {}): Promise<BrainError | null> {
  try {
    const res = await (o.fetch ?? fetch)(`${API}/${model}`, { headers: { 'x-goog-api-key': key } });
    if (res.ok) return null;
    const message = errorMessage(await res.text().catch(() => '')) ?? `HTTP ${res.status}`;
    return new BrainError(res.status === 400 || res.status === 401 || res.status === 403 ? 'auth' : 'server', message, res.status);
  } catch (e) {
    return new BrainError('network', `Gemini can't be reached: ${(e as Error).message}`);
  }
}
