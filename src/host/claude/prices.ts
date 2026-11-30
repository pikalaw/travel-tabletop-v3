/**
 * Model prices, for the cost shown and the dollar limits (scratchpad D25). The API reports token
 * counts but no prices, so they're bundled here, dated: update the table when Anthropic's pricing
 * page changes. USD per million tokens.
 */
export const PRICES_AS_OF = '2026-11-29';

export interface Price { input: number; output: number; cacheWrite: number; cacheRead: number }

/** 5-minute cache writes. Haiku 5.5's prices are for prompts up to 100k tokens, which ours stay under. */
export const PRICES: Record<string, Price> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 },
};

/** The token counts one response reports. */
export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number;
  cache_read_input_tokens?: number;
}

/** What one response cost, in dollars; throws for a model with no price, so a cost is never silently zero. */
export function cost(model: string, u: Usage): number {
  const p = PRICES[model];
  if (!p) throw new Error(`No price for ${model}: add it to prices.ts`);
  return (u.input_tokens * p.input + u.output_tokens * p.output + (u.cache_creation_input_tokens ?? 0) * p.cacheWrite + (u.cache_read_input_tokens ?? 0) * p.cacheRead) / 1e6;
}
