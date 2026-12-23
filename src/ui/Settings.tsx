/**
 * Settings (v3.5 M4 task 5, M5): the API key of each provider that plays AI seats, Claude and
 * Gemini. Entered once, kept on this device, shown masked, with Replace and Remove, and the note to
 * use a dedicated, capped key (D2). The
 * per-game dollar limit (D25): past it, Claude's turn pauses and asks. Personas of your own (D29),
 * the price table's date, and the export of the bots' refused answers.
 */
import { useState } from 'preact/hooks';
import { THINKING_LEVELS, type ProviderId, type ThinkingLevel } from '../host/ai/brain';
import { CACHE_ITEM, cacheTtl, DEFAULT_LIMIT, KEY_ITEMS, MODEL_CHOICES, MODEL_ITEMS, modelSetting, LIMIT_ITEM, perGameLimit, THINKING_DEFAULTS, THINKING_ITEMS, thinkingSetting } from '../host/ai/device';
import type { CacheTtl } from '../host/ai/claude/prompt';
import { checkKey, PROVIDER_NAMES } from '../host/ai/failures';
import { PRICES, PRICES_AS_OF } from '../host/ai/claude/prices';
import { PRICES_AS_OF as GEMINI_PRICES_AS_OF, priceOn } from '../host/ai/gemini/prices';
import { Personas } from './Personas';
import { refusals, shareFile } from './saved';

const read = (item: string) => { try { return localStorage.getItem(item); } catch { return null; } };
const masked = (k: string) => `${k.slice(0, 10)}…${k.slice(-4)}`;

/** What each provider's key section says: where the key comes from, and what it looks like. */
const KEY_TEXT: Record<ProviderId, { about: string; placeholder: string }> = {
  claude: { about: 'Claude plays through the Anthropic API, with your key. Use a key made just for this app, in a Claude Console workspace with a low monthly spending limit: the key is kept on this device, where anyone with the phone could read it.', placeholder: 'sk-ant-…' },
  gemini: { about: 'Gemini plays through the Gemini API, with your key from Google AI Studio. Use a key made just for this app, in a project with a low spending cap: the key is kept on this device, where anyone with the phone could read it. Setup offers a bot for each key.', placeholder: 'AIza… or AQ.…' },
};

/** A provider's API key: entered once, checked, kept on this device, shown masked, with Replace and Remove. */
function KeySection({ provider }: { provider: ProviderId }) {
  const item = KEY_ITEMS[provider], who = PROVIDER_NAMES[provider];
  const [key, setKey] = useState(() => read(item));
  const [editing, setEditing] = useState(() => !read(item));
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const saveKey = async () => {
    const k = draft.trim();
    if (!k) return;
    setChecking(true); setStatus(null);
    const problem = await checkKey(k, provider);
    setChecking(false);
    if (problem) { setStatus({ ok: false, text: problem }); return; }
    try { localStorage.setItem(item, k); } catch { setStatus({ ok: false, text: "This device wouldn't save the key." }); return; }
    setKey(k); setDraft(''); setEditing(false); setStatus({ ok: true, text: `The key works. ${who} is ready to play.` });
  };
  const remove = () => { try { localStorage.removeItem(item); } catch { /* nothing saved */ } setKey(null); setEditing(true); setStatus(null); };
  const id = provider === 'claude' ? 'key' : `${provider}-key`;
  return (
    <section>
      <h3>{who}'s API key</h3>
      <p class="dim">{KEY_TEXT[provider].about}</p>
      {key && !editing && (
        <div class="row">
          <code data-testid={`${id}-masked`}>{masked(key)}</code>
          <button class="btn" onClick={() => { setEditing(true); setStatus(null); }} data-testid={`${id}-replace`}>Replace</button>
          <button class="btn" onClick={remove} data-testid={`${id}-remove`}>Remove</button>
        </div>
      )}
      {editing && (
        <div class="row">
          <input type="password" autocomplete="off" placeholder={KEY_TEXT[provider].placeholder} value={draft} onInput={(e) => setDraft((e.target as HTMLInputElement).value)} data-testid={`${id}-input`} />
          <button class="btn primary" disabled={!draft.trim() || checking} onClick={saveKey} data-testid={`${id}-save`}>{checking ? 'Checking…' : 'Save'}</button>
          {key && <button class="btn" onClick={() => { setEditing(false); setDraft(''); }}>Cancel</button>}
        </div>
      )}
      {status && <p class={status.ok ? 'ok' : 'warn'} data-testid={`${id}-status`}>{status.text}</p>}
      <ModelChoice provider={provider} />
      <ThinkingChoice provider={provider} />
    </section>
  );
}

/** A provider's price for a model, per million tokens, from its own table. */
const priceText = (provider: ProviderId, id: string) => {
  const p = provider === 'claude' ? PRICES[id]! : priceOn(id, GEMINI_PRICES_AS_OF);
  return `$${p.input} in, $${p.output} out`;
};

/** The model a provider's seats play on, for the next game: a game keeps the model it started with. */
function ModelChoice({ provider }: { provider: ProviderId }) {
  const [model, setModel] = useState(() => modelSetting(localStorage, provider));
  const change = (m: string) => { setModel(m); try { localStorage.setItem(MODEL_ITEMS[provider], m); } catch { /* kept for this visit only */ } };
  const choices = MODEL_CHOICES[provider];
  return (
    <>
      <h4>Model</h4>
      <p class="dim small" data-testid={`${provider}-model-prices`}>Per million tokens: {choices.map((m) => `${m.name} ${priceText(provider, m.id)}`).join('; ')}. Only {choices[0]!.name}, the default, has been measured on the test positions. A change applies from the next game.</p>
      <div class="segmented" role="radiogroup" aria-label={`${PROVIDER_NAMES[provider]}'s model`}>
        {choices.map((m, i) => (
          <button key={m.id} role="radio" aria-checked={model === m.id} class={`btn ${model === m.id ? 'on' : ''}`} onClick={() => change(m.id)} data-testid={`${provider}-model-${m.id}`}>
            {m.name}{i === 0 ? ' (default)' : ''}
          </button>
        ))}
      </div>
    </>
  );
}

/** What each provider's thinking choice says. */
const THINKING_TEXT: Record<ProviderId, string> = {
  claude: "Claude's effort. On the test positions every level was right at least 46 times in 48, at a median of 1.4 seconds a move at low, 1.8 at medium and 2.2 at high. Medium, the default, keeps some thought for long, tangled boards the tests don't cover.",
  gemini: "Gemini's thinking level. Low, the default, was the fastest on the test positions (a median of 4.4 seconds a move, 11.5 at its own default) and as right as the others. Gemini's wait varies a lot from move to move at every level.",
};

/** How hard a provider's bot thinks, for the next game: a game keeps the level it started with. */
function ThinkingChoice({ provider }: { provider: ProviderId }) {
  const [level, setLevel] = useState<ThinkingLevel>(() => thinkingSetting(localStorage, provider));
  const change = (t: ThinkingLevel) => { setLevel(t); try { localStorage.setItem(THINKING_ITEMS[provider], t); } catch { /* kept for this visit only */ } };
  return (
    <>
      <h4>Thinking</h4>
      <p class="dim small">{THINKING_TEXT[provider]} A change applies from the next game.</p>
      <div class="segmented" role="radiogroup" aria-label={`${PROVIDER_NAMES[provider]}'s thinking`}>
        {THINKING_LEVELS.map((t) => (
          <button key={t} role="radio" aria-checked={level === t} class={`btn ${level === t ? 'on' : ''}`} onClick={() => change(t)} data-testid={`${provider}-thinking-${t}`}>
            {t[0]!.toUpperCase() + t.slice(1)}{t === THINKING_DEFAULTS[provider] ? ' (default)' : ''}
          </button>
        ))}
      </div>
    </>
  );
}

export function Settings({ onBack }: { onBack: () => void }) {
  const [page, setPage] = useState<'settings' | 'personas'>('settings');
  const [limit, setLimit] = useState(() => { try { return perGameLimit(localStorage); } catch { return DEFAULT_LIMIT; } });
  const changeLimit = (text: string) => {
    const n = Number(text);
    if (!(n > 0)) return;
    setLimit(n);
    try { localStorage.setItem(LIMIT_ITEM, String(n)); } catch { /* kept for this visit only */ }
  };
  const [ttl, setTtl] = useState<CacheTtl>(() => { try { return cacheTtl(localStorage); } catch { return '5m'; } });
  const changeTtl = (t: CacheTtl) => { setTtl(t); try { localStorage.setItem(CACHE_ITEM, t); } catch { /* kept for this visit only */ } };

  if (page === 'personas') return <Personas onBack={() => setPage('settings')} />;
  return (
    <main class="settings">
      <header class="setup-head"><button class="btn" onClick={onBack} data-testid="settings-back">Back</button><h2>Settings</h2></header>
      <KeySection provider="claude" />
      <KeySection provider="gemini" />
      <section>
        <h3>Personas</h3>
        <p class="dim">Claude's voice in a game. Add your own, or import and export them.</p>
        <button class="btn" onClick={() => setPage('personas')} data-testid="open-personas">Personas</button>
      </section>
      <section>
        <h3>Spending limit per game</h3>
        <p class="dim">What Claude may cost in one game before its turn pauses to ask you. Each pause offers this much more. The menu in a game shows the cost so far.</p>
        <div class="row">
          <span>$</span>
          <input type="number" inputmode="decimal" min="0.5" step="0.5" value={limit} onChange={(e) => changeLimit((e.target as HTMLInputElement).value)} data-testid="limit-input" />
        </div>
        <h3>Claude's memory between moves</h3>
        <p class="dim">Claude's side of the game is kept ready between its moves, so each move reads it cheaply instead of paying for it again. Five minutes costs less when you play steadily; an hour costs more to keep but survives putting the phone down mid-game. A change takes effect at Claude's next move.</p>
        <div class="segmented" role="radiogroup" aria-label="Claude's memory between moves">
          {([['5m', '5 minutes'], ['1h', '1 hour']] as const).map(([t, label]) => (
            <button key={t} role="radio" aria-checked={ttl === t} class={`btn ${ttl === t ? 'on' : ''}`} onClick={() => changeTtl(t)} data-testid={`cache-${t}`}>{label}</button>
          ))}
        </div>
        <p class="dim small" data-testid="prices">Costs are worked out from Claude's prices of {PRICES_AS_OF} and Gemini's of {GEMINI_PRICES_AS_OF}, shown per million tokens under each provider's model.</p>
      </section>
      <section>
        <h3>Bots' refused answers</h3>
        <p class="dim">Each time the app refused an answer of a bot's, in the games saved here, with which bot, model and prompt gave it: to share for improving how the bots are asked.</p>
        <button class="btn" onClick={() => void shareFile('refused-answers.json', JSON.stringify(refusals(), null, 1))} data-testid="export-refusals">Export ({refusals().length})</button>
      </section>
    </main>
  );
}

