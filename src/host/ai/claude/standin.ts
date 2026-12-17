/**
 * A stand-in for Claude (v3.5 implementation plan, M1 task 5): answers requests the way the API
 * would, from the request alone, so every test and a dry run of the measurement script exercise the
 * whole path without calling the API. It reads the question at the end of the last message, picks an
 * option at random from a seeded source, and reports plausible token usage: input split into cache
 * reads and writes the way prompt caching would, so cost and cache-share figures are meaningful in
 * shape (not in value). With `wrongRate`, some answers are wrong on purpose, to exercise retries.
 */
import type { Reply } from './client';
import { cost } from './prices';
import type { Block, request } from './prompt';
import { answerFor, lastChat } from '../standin';

type Body = ReturnType<typeof request>;

export function standIn(opts: { seed?: number; wrongRate?: number; ms?: number } = {}) {
  let r = (opts.seed ?? 1) >>> 0 || 1;
  const rand = (n: number) => { r = (r * 1103515245 + 12345) % 2147483648; return r % n; };
  let cachedChars = 0; // what a previous call would have cached: the prompt up to its breakpoint
  let n = 0;
  return async (body: Body): Promise<Reply> => {
    n++;
    const lastText = [...body.messages.at(-1)!.content].reverse().find((b) => b.type === 'text') as { text: string } | undefined;
    const q = lastText?.text ?? '';
    // Chat with no question gets a short reply with "say", echoing the person's last line.
    // The advisor's follow-ups (the person's "Tell me more" or question) get a line with "say".
    const content: Block[] = q.includes('Answer the player with the say tool')
      ? [{ type: 'tool_use', id: `toolu_standin_${n}`, name: 'say', input: { text: `(stand-in) more: ${q.slice(0, 40)}` } }]
      : q.includes('No question for you now')
      ? [{ type: 'tool_use', id: `toolu_standin_${n}`, name: 'say', input: { text: `(stand-in) heard: ${lastChat(body.messages.at(-1)!.content.map((b) => (b.type === 'text' ? b.text : '')).join('\n'))}` } }]
      : [{ type: 'tool_use', id: `toolu_standin_${n}`, name: 'choose', input: answerFor(q, rand, (opts.wrongRate ?? 0) > 0 && rand(1000) < (opts.wrongRate ?? 0) * 1000) }];
    const total = JSON.stringify(body.system).length + JSON.stringify(body.messages).length;
    const read = Math.min(cachedChars, total);
    cachedChars = total;
    // Like the real cache: what an earlier call cached is read; the rest is new, mostly written to the cache.
    const fresh = Math.ceil((total - read) / 4);
    const written = Math.max(0, fresh - 100);
    const usage = { input_tokens: Math.min(100, fresh), output_tokens: 60, cache_read_input_tokens: Math.ceil(read / 4), cache_creation_input_tokens: written, cache_creation: { ephemeral_1h_input_tokens: written } };
    return { content, usage, stopReason: 'tool_use', ms: opts.ms ?? 2500, cost: cost(body.model, usage), attempts: 1 };
  };
}
