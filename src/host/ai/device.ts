/**
 * Which brain plays an AI seat on this device: a provider's API, with its key saved on the device
 * (D2), or its stand-in, when the browser tests ask for it, so they play whole games without an API.
 */
import type { Brain } from './brain';
import { claudeBrain } from './claude/brain';
import { call } from './claude/client';
import { DEFAULT_CACHE, withCache, type CacheTtl } from './claude/prompt';
import { standIn } from './claude/standin';
import { geminiBrain } from './gemini/brain';
import { call as geminiCall } from './gemini/client';
import { geminiStandIn } from './gemini/standin';
import type { ProviderId } from './brain';

/** Where the device keeps Claude's key. */
export const KEY_ITEM = 'tt3.claude.key';
/** Where the device keeps each provider's key. */
export const KEY_ITEMS: Record<ProviderId, string> = { claude: KEY_ITEM, gemini: 'tt3.gemini.key' };

/** The providers this device has a key for (or the stand-in, in the browser tests: both). */
export function providersWithKey(storage: Pick<Storage, 'getItem'>): ProviderId[] {
  if (storage.getItem(STANDIN_ITEM)) return ['claude', 'gemini'];
  return (Object.keys(KEY_ITEMS) as ProviderId[]).filter((p) => storage.getItem(KEY_ITEMS[p]));
}
/** Where the device keeps the per-game dollar limit (D25), as text. */
export const LIMIT_ITEM = 'tt3.claude.limit';
/** The per-game limit until the person sets one: several games' worth at the measured cost. */
export const DEFAULT_LIMIT = 3;

/** The per-game dollar limit set on this device. */
export function perGameLimit(storage: Pick<Storage, 'getItem'>): number {
  const n = Number(storage.getItem(LIMIT_ITEM));
  return n > 0 ? n : DEFAULT_LIMIT;
}

/** Where the device keeps how long the cache holds a game between Claude's calls. */
export const CACHE_ITEM = 'tt3.claude.cache';

/** The cache lifetime set on this device. */
export function cacheTtl(storage: Pick<Storage, 'getItem'>): CacheTtl {
  return storage.getItem(CACHE_ITEM) === '1h' ? '1h' : DEFAULT_CACHE;
}

/** Set by the browser tests: Claude's seat plays the stand-in. */
export const STANDIN_ITEM = 'tt3.claude.standin';

/** The brain for a provider on this device, or null when there is no key for it yet. */
export function deviceBrain(storage: Pick<Storage, 'getItem'>, provider: ProviderId = 'claude'): Brain | null {
  if (provider === 'gemini') {
    if (storage.getItem(STANDIN_ITEM)) return geminiBrain({ call: geminiStandIn({ seed: 1, ms: 0 }) });
    const key = storage.getItem(KEY_ITEMS.gemini);
    return key ? geminiBrain({ call: (model, body) => geminiCall(model, body, { key }) }) : null;
  }
  if (storage.getItem(STANDIN_ITEM)) return claudeBrain({ call: standIn({ seed: 1, ms: 0 }) });
  const key = storage.getItem(KEY_ITEM);
  // The lifetime is read at each call, so a change in Settings takes effect at Claude's next call.
  return key ? claudeBrain({ call: (body) => call(withCache(body, cacheTtl(storage)), { key }) }) : null;
}
