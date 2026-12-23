/**
 * Gemini's prices, for the cost shown and the dollar limits. The API reports token counts but no
 * prices, so they're bundled here, dated, each from the day it takes effect: update the table when
 * Google's pricing page changes. USD per million tokens. Thinking is billed as output. Cached input is
 * the implicit cache's price; Gemini 4 models have no explicit cache, and none is used here.
 *
 * From third-party copies of Google's pricing page (December 2026: morphllm.com, benchlm.ai,
 * vantacalc.com, maximem.ai; for Helium, Hydrogen and Neon also layer3labs.io, aiprices.app), which agree; Google's own page couldn't be read from here. Check against
 * the bill.
 */
export const PRICES_AS_OF = '2026-12-22';

export interface Price { from: string; input: number; output: number; cached: number }

export const PRICES: Record<string, Price[]> = {
  'gemini-3.8-flash': [
    { from: '2026-01-01', input: 0.75, output: 3.75, cached: 0.075 },
    { from: '2027-01-01', input: 1.5, output: 7.5, cached: 0.15 },
  ],
  'gemini-helium': [{ from: '2026-12-18', input: 1.5, output: 7.5, cached: 0.075 }],
  'gemini-4-hydrogen': [{ from: '2026-11-12', input: 1.5, output: 7.5, cached: 0.075 }],
  'gemini-4-neon': [{ from: '2026-11-18', input: 3, output: 15, cached: 0.15 }],
  'gemini-4-argon': [{ from: '2026-12-01', input: 4, output: 20, cached: 0.2 }],
};

/** The token counts one response reports (`usageMetadata`). Thinking is counted apart from the reply. */
export interface Usage { promptTokenCount?: number; cachedContentTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number; toolUsePromptTokenCount?: number; totalTokenCount?: number }

/** A model's price on a day (YYYY-MM-DD): the last entry in force. */
export function priceOn(model: string, day: string): Price {
  const list = PRICES[model];
  if (!list) throw new Error(`No price for ${model}: add it to gemini/prices.ts`);
  return [...list].reverse().find((p) => p.from <= day) ?? list[0]!;
}

/** What one response cost, in dollars, at today's prices; throws for a model with no price, so a cost is never silently zero. */
export function cost(model: string, u: Usage, day = new Date().toISOString().slice(0, 10)): number {
  const p = priceOn(model, day);
  const cached = u.cachedContentTokenCount ?? 0;
  const input = (u.promptTokenCount ?? 0) + (u.toolUsePromptTokenCount ?? 0) - cached;
  const output = (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0);
  return (input * p.input + cached * p.cached + output * p.output) / 1e6;
}
