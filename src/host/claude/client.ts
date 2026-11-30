/**
 * The Anthropic API client for Claude's seat (v3.5 implementation plan, M1 task 4). Plain `fetch`,
 * so the app (in a browser, with the opt-in header for direct calls) and the measurement script (in
 * Node) share it. Retries what's worth retrying, reports every response's token usage and cost, and
 * stops before a call once a budget is spent. `fetch` and the clock can be swapped for tests: no test
 * calls the API.
 */
import { cost, type Usage } from './prices';
import type { Block } from './prompt';

export const API_URL = 'https://api.anthropic.com/v1/messages';

export interface Reply { content: Block[]; usage: Usage; stopReason: string; ms: number; cost: number; attempts: number }

/** Why a call failed, in the terms the app shows ("Claude can't be reached", "the key was refused", ...). */
export class ClaudeError extends Error {
  /** Seconds the server asked us to wait before retrying. */
  retryAfter: number | undefined;
  constructor(readonly kind: 'network' | 'auth' | 'rate' | 'overloaded' | 'server' | 'request' | 'budget', message: string, readonly status?: number) { super(message); }
}

/** A running total against a dollar limit (scratchpad D25). */
export class Meter {
  spent = 0;
  calls = 0;
  constructor(readonly budget = Infinity) {}
  add(dollars: number) { this.spent += dollars; this.calls++; }
  get left() { return this.budget - this.spent; }
}

export interface ClientOptions {
  key: string;
  meter?: Meter;
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Retries after the first attempt, for network errors, 429, 529 and 5xx. */
  retries?: number;
}

const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Sends one request body; retries with backoff (honouring retry-after), then throws a ClaudeError. */
export async function call(body: { model: string }, o: ClientOptions): Promise<Reply> {
  const meter = o.meter ?? new Meter();
  if (meter.spent >= meter.budget) throw new ClaudeError('budget', `The budget of $${meter.budget.toFixed(2)} is spent`);
  const doFetch = o.fetch ?? fetch, sleep = o.sleep ?? realSleep, now = o.now ?? Date.now;
  const retries = o.retries ?? 4;
  const start = now();
  let last: ClaudeError = new ClaudeError('network', 'No attempt made');
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt) await sleep(backoff(attempt, last));
    let res: Response;
    try {
      res = await doFetch(API_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': o.key,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
        },
        body: JSON.stringify(body),
      });
    } catch (e) {
      last = new ClaudeError('network', `Claude can't be reached: ${(e as Error).message}`);
      continue;
    }
    if (res.ok) {
      const data = await res.json() as { content: Block[]; usage: Usage; stop_reason: string };
      const dollars = cost(body.model, data.usage);
      meter.add(dollars);
      return { content: data.content, usage: data.usage, stopReason: data.stop_reason, ms: now() - start, cost: dollars, attempts: attempt + 1 };
    }
    const text = await res.text().catch(() => '');
    const message = errorMessage(text) ?? `HTTP ${res.status}`;
    if (res.status === 401 || res.status === 403) throw new ClaudeError('auth', `The API key was refused: ${message}`, res.status);
    if (res.status === 400 || res.status === 404 || res.status === 413) throw new ClaudeError('request', message, res.status);
    last = new ClaudeError(res.status === 429 ? 'rate' : res.status === 529 ? 'overloaded' : 'server', message, res.status);
    last.retryAfter = Number(res.headers.get('retry-after')) || undefined;
  }
  throw last;
}

/** Exponential backoff from 1 s, capped at 30 s; a retry-after header wins. */
function backoff(attempt: number, e: ClaudeError): number {
  return e.retryAfter ? e.retryAfter * 1000 : Math.min(30_000, 1000 * 2 ** (attempt - 1));
}

function errorMessage(body: string): string | undefined {
  try { return (JSON.parse(body) as { error?: { message?: string } }).error?.message; } catch { return body || undefined; }
}
