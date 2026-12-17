/**
 * Which brain plays Claude's seat on this device: the API, with the key saved on the device (D2),
 * or the stand-in, when the browser tests ask for it, so they play whole games against "Claude"
 * without the API.
 */
import type { Brain } from './brain';
import { claudeBrain } from './claude/brain';
import { call } from './claude/client';
import { DEFAULT_CACHE, withCache, type CacheTtl } from './claude/prompt';
import { standIn } from './claude/standin';

/** Where the device keeps the key. */
export const KEY_ITEM = 'tt3.claude.key';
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

/** The brain for this device, or null when there is no key yet. */
export function deviceBrain(storage: Pick<Storage, 'getItem'>): Brain | null {
  if (storage.getItem(STANDIN_ITEM)) return claudeBrain({ call: standIn({ seed: 1, ms: 0 }) });
  const key = storage.getItem(KEY_ITEM);
  // The lifetime is read at each call, so a change in Settings takes effect at Claude's next call.
  return key ? claudeBrain({ call: (body) => call(withCache(body, cacheTtl(storage)), { key }) }) : null;
}
