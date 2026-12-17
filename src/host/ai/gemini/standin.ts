/**
 * A stand-in for Gemini: answers Gemini-shaped requests the way the API would, from the request
 * alone, so tests play whole games through Gemini's provider without the API. The answer itself is
 * the shared stand-in's (`../standin.ts`); this wraps it as a function call with a thought signature,
 * and reports plausible usage, the repeated start of the request counted as cached.
 */
import { answerFor, lastChat } from '../standin';
import type { Reply } from './client';
import { cost } from './prices';
import type { Part, request } from './prompt';

type Body = ReturnType<typeof request>;

export function geminiStandIn(opts: { seed?: number; wrongRate?: number; ms?: number } = {}) {
  let r = (opts.seed ?? 1) >>> 0 || 1;
  const rand = (n: number) => { r = (r * 1103515245 + 12345) % 2147483648; return r % n; };
  let before = '';
  let n = 0;
  return async (model: string, body: Body): Promise<Reply> => {
    n++;
    const last = body.contents.at(-1)!;
    const texts = last.parts.flatMap((p) => ('text' in p ? [p.text] : []));
    const q = texts.at(-1) ?? '';
    const call = (name: string, args: Record<string, unknown>): Part => ({ functionCall: { name, args }, thoughtSignature: `standin-${n}` });
    const parts: Part[] = q.includes('Answer the player with the say tool')
      ? [call('say', { text: `(stand-in) more: ${q.slice(0, 40)}` })]
      : q.includes('No question for you now')
        ? [call('say', { text: `(stand-in) heard: ${lastChat(texts.join('\n'))}` })]
        : [call('choose', answerFor(q, rand, (opts.wrongRate ?? 0) > 0 && rand(1000) < (opts.wrongRate ?? 0) * 1000))];
    const text = JSON.stringify(body);
    let same = 0;
    while (same < before.length && same < text.length && before[same] === text[same]) same++;
    before = text;
    const usage = { promptTokenCount: Math.ceil(text.length / 4), cachedContentTokenCount: Math.floor(same / 4), candidatesTokenCount: 40, thoughtsTokenCount: 80 };
    return { parts, usage, finishReason: 'STOP', ms: opts.ms ?? 2500, cost: cost(model, usage), attempts: 1 };
  };
}
