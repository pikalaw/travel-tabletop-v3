/** Claude's provider over the stand-in or a scripted reply, recording every request it sends: no test calls the API. */
import { claudeBrain, type Call } from '../../src/host/ai/claude/brain';
import { standIn } from '../../src/host/ai/claude/standin';
import type { Prompt } from '../../src/host/ai/claude/prompts';

export type Body = Parameters<Call>[0];

/** A brain sending through `call`, with each request kept in `bodies`. */
export function recording(call: Call, prompt?: Prompt) {
  const bodies: Body[] = [];
  const brain = claudeBrain({ call: (body) => { bodies.push(body); return call(body); }, ...(prompt ? { prompt } : {}) });
  return { brain, bodies };
}

/** Claude over the stand-in, recording its requests. */
export const standInBrain = (opts: Parameters<typeof standIn>[0] = {}, prompt?: Prompt) => recording(standIn(opts), prompt);

/** Claude over a request function. */
export const asBrain = (call: Call) => claudeBrain({ call });

/** A brain for starting a seat whose calls a test makes through another: starting makes no call. */
export const START = claudeBrain({ call: () => { throw new Error('starting a seat makes no call'); } });
