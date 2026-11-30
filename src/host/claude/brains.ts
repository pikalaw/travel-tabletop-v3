/**
 * Which brain plays Claude's seat on this device: the API, with the key saved on the device (D2),
 * or the stand-in, when the browser tests ask for it, so they play whole games against "Claude"
 * without the API.
 */
import { call } from './client';
import type { Brain } from './seat';
import { standIn } from './standin';

/** Where the device keeps the key. */
export const KEY_ITEM = 'tt3.claude.key';
/** Set by the browser tests: Claude's seat plays the stand-in. */
export const STANDIN_ITEM = 'tt3.claude.standin';

/** The brain for this device, or null when there is no key yet. */
export function deviceBrain(storage: Pick<Storage, 'getItem'>): Brain | null {
  if (storage.getItem(STANDIN_ITEM)) return standIn({ seed: 1, ms: 0 });
  const key = storage.getItem(KEY_ITEM);
  return key ? (body) => call(body, { key }) : null;
}
