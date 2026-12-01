/**
 * Model prices, for the cost shown and the dollar limits (scratchpad D25). The API reports token
 * counts but no prices, so they're bundled here, dated: update the table when Anthropic's pricing
 * page changes. USD per million tokens.
 */
export const PRICES_AS_OF = '2026-12-01';

/** Cache writes: `cacheWrite` for a five-minute entry (1.25x input), `cacheWrite1h` for an hour's (2x input). */
export interface Price { input: number; output: number; cacheWrite: number; cacheWrite1h: number; cacheRead: number }

/** Haiku 5.5's prices are for prompts up to 100k tokens, which ours stay under. Cache reads on Opus and Sonnet 5.5 are 0.05x input. */
export const PRICES: Record<string, Price> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheWrite: 5, cacheWrite1h: 8, cacheRead: 0.2 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite: 2.5, cacheWrite1h: 4, cacheRead: 0.1 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheWrite1h: 0.2, cacheRead: 0.01 },
};

/** The token counts one response reports. */
export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
  /** The cache writes by how long they last; without it, every write counts as five-minute. */
  cache_creation?: { ephemeral_5m_input_tokens?: number; ephemeral_1h_input_tokens?: number };
}

/** What one response cost, in dollars; throws for a model with no price, so a cost is never silently zero. */
export function cost(model: string, u: Usage): number {
  const p = PRICES[model];
  if (!p) throw new Error(`No price for ${model}: add it to prices.ts`);
  const hour = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const fiveMinutes = (u.cache_creation_input_tokens ?? 0) - hour;
  return (u.input_tokens * p.input + u.output_tokens * p.output + fiveMinutes * p.cacheWrite + hour * p.cacheWrite1h + (u.cache_read_input_tokens ?? 0) * p.cacheRead) / 1e6;
}
