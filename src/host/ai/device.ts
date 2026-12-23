/**
 * Which brain plays an AI seat on this device: a provider's API, with its key saved on the device
 * (D2), or its stand-in, when the browser tests ask for it, so they play whole games without an API.
 */
import type { Brain } from './brain';
import { claudeBrain, CLAUDE_MODELS } from './claude/brain';
import { call } from './claude/client';
import { DEFAULT_CACHE, withCache, type CacheTtl } from './claude/prompt';
import { standIn } from './claude/standin';
import { geminiBrain, GEMINI_MODELS } from './gemini/brain';
import { call as geminiCall } from './gemini/client';
import { geminiStandIn } from './gemini/standin';
import { THINKING_LEVELS, type ProviderId, type ThinkingLevel } from './brain';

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

/** Where the device keeps each provider's thinking level. */
export const THINKING_ITEMS: Record<ProviderId, string> = { claude: 'tt3.claude.thinking', gemini: 'tt3.gemini.thinking' };

/**
 * Each provider's level until Settings changes it (measured on the test positions, docs/gemini-positions.md
 * and docs/claude-positions.md, 17 December 2026): Claude at medium, as right as high there and faster, short
 * of low for the long boards the positions don't test; Gemini at low, the fastest and as right.
 */
export const THINKING_DEFAULTS: Record<ProviderId, ThinkingLevel> = { claude: 'medium', gemini: 'low' };

/** The thinking level Settings holds for a provider, for the next game. */
export function thinkingSetting(storage: Pick<Storage, 'getItem'>, provider: ProviderId): ThinkingLevel {
  const v = (() => { try { return storage.getItem(THINKING_ITEMS[provider]); } catch { return null; } })();
  return THINKING_LEVELS.includes(v as ThinkingLevel) ? (v as ThinkingLevel) : THINKING_DEFAULTS[provider];
}

/** Where the device keeps the model each provider's new seats play on. */
export const MODEL_ITEMS: Record<ProviderId, string> = { claude: 'tt3.claude.model', gemini: 'tt3.gemini.model' };

/** The models Settings offers for each provider, the default first. */
export const MODEL_CHOICES: Record<ProviderId, { id: string; name: string }[]> = { claude: CLAUDE_MODELS, gemini: GEMINI_MODELS };

/** The model Settings holds for a provider, for the next game: one it offers, else the default (the first). */
export function modelSetting(storage: Pick<Storage, 'getItem'>, provider: ProviderId): string {
  const v = (() => { try { return storage.getItem(MODEL_ITEMS[provider]); } catch { return null; } })();
  const choices = MODEL_CHOICES[provider];
  return choices.some((m) => m.id === v) ? v! : choices[0]!.id;
}

/**
 * The brain for a provider on this device, or null when there is no key for it yet. `thinking` is the
 * game's level, from its seat; a seat saved before levels has none, and plays at the model's default.
 */
export function deviceBrain(storage: Pick<Storage, 'getItem'>, provider: ProviderId = 'claude', thinking?: ThinkingLevel): Brain | null {
  const level = thinking ? (provider === 'gemini' ? { thinking } : { effort: thinking }) : {};
  // Settings' model is for a seat starting now; a saved seat keeps the model in its persona.
  const model = modelSetting(storage, provider);
  if (provider === 'gemini') {
    if (storage.getItem(STANDIN_ITEM)) return geminiBrain({ call: geminiStandIn({ seed: 1, ms: 0 }), model, ...level });
    const key = storage.getItem(KEY_ITEMS.gemini);
    return key ? geminiBrain({ call: (m, body) => geminiCall(m, body, { key }), model, ...level }) : null;
  }
  if (storage.getItem(STANDIN_ITEM)) return claudeBrain({ call: standIn({ seed: 1, ms: 0 }), model, ...level });
  const key = storage.getItem(KEY_ITEM);
  // The lifetime is read at each call, so a change in Settings takes effect at Claude's next call.
  return key ? claudeBrain({ call: (body) => call(withCache(body, cacheTtl(storage)), { key }), model, ...level }) : null;
}
