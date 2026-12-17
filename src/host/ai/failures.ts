/**
 * What went wrong with an AI seat's provider, in plain words for the screen (v3.5 M4 task 4;
 * scratchpad, "Failures outside the game"): never a silent default. Each says what to do; the screen
 * offers a retry.
 */
import { BrainError, type ProviderId } from './brain';
import { call } from './claude/client';
import { checkKey as checkGeminiKey } from './gemini/client';
import { GEMINI_MODEL } from './gemini/brain';

/** Each provider's name on screen, and where its account's funds are added. */
export const PROVIDER_NAMES: Record<ProviderId, string> = { claude: 'Claude', gemini: 'Gemini' };
const CONSOLES: Record<ProviderId, string> = { claude: 'the Claude Console', gemini: 'Google AI Studio' };

export function failureText(e: unknown, provider: ProviderId = 'claude'): string {
  const who = PROVIDER_NAMES[provider];
  if (!(e instanceof BrainError)) return `${who} couldn't answer: ${e instanceof Error ? e.message : String(e)}`;
  switch (e.kind) {
    case 'network': return `${who} can't be reached: check the connection, then retry.`;
    case 'auth': return `The ${who} API key was refused: check it in Settings.`;
    case 'rate': case 'overloaded': case 'server': return `${who} is busy right now: retry in a moment.`;
    case 'budget': return "This game's spending limit is reached.";
    case 'request': return /credit|balance|billing|quota/i.test(e.message) ? `The key's account is out of funds: add funds in ${CONSOLES[provider]}, then retry.` : `${who}'s request was refused: ${e.message}`;
  }
}

/** The key check (D24): Claude's, one tiny call, a fraction of a cent; Gemini's, its model's description, free. Null when the key works, else what's wrong. */
export async function checkKey(key: string, provider: ProviderId = 'claude'): Promise<string | null> {
  if (provider === 'gemini') { const e = await checkGeminiKey(key, GEMINI_MODEL); return e ? failureText(e, 'gemini') : null; }
  try {
    const body = { model: 'claude-sonnet-5-5', max_tokens: 1, messages: [{ role: 'user', content: [{ type: 'text', text: 'Hi' }] }] };
    await call(body, { key, retries: 1 });
    return null;
  } catch (e) {
    return failureText(e);
  }
}
