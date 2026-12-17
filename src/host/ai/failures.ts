/**
 * What went wrong with Claude, in plain words for the screen (v3.5 M4 task 4; scratchpad, "Failures
 * outside the game"): never a silent default. Each says what to do; the screen offers a retry.
 */
import { BrainError } from './brain';
import { call } from './claude/client';

export function failureText(e: unknown): string {
  if (!(e instanceof BrainError)) return `Claude couldn't answer: ${e instanceof Error ? e.message : String(e)}`;
  switch (e.kind) {
    case 'network': return "Claude can't be reached: check the connection, then retry.";
    case 'auth': return 'The API key was refused: check it in Settings.';
    case 'rate': case 'overloaded': case 'server': return 'Claude is busy right now: retry in a moment.';
    case 'budget': return "This game's spending limit is reached.";
    case 'request': return /credit|balance|billing/i.test(e.message) ? "The key's account is out of funds: add funds in the Claude Console, then retry." : `Claude's request was refused: ${e.message}`;
  }
}

/** The key check (D24): one tiny call, a fraction of a cent. Null when the key works, else what's wrong. */
export async function checkKey(key: string, model = 'claude-sonnet-5-5'): Promise<string | null> {
  try {
    const body = { model, max_tokens: 1, messages: [{ role: 'user', content: [{ type: 'text', text: 'Hi' }] }] };
    await call(body, { key, retries: 1 });
    return null;
  } catch (e) {
    return failureText(e);
  }
}
