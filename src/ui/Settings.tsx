/**
 * Settings (v3.5 M4 task 5, M5): the API key Claude plays with. Entered once, kept on this device,
 * shown masked, with Replace and Remove, and the note to use a dedicated, capped key (D2). The
 * per-game dollar limit (D25): past it, Claude's turn pauses and asks. Personas of your own (D29),
 * the price table's date, and the export of Claude's refused answers.
 */
import { useState } from 'preact/hooks';
import { CACHE_ITEM, cacheTtl, DEFAULT_LIMIT, KEY_ITEM, LIMIT_ITEM, perGameLimit } from '../host/claude/brains';
import type { CacheTtl } from '../host/claude/prompt';
import { checkKey } from '../host/claude/failures';
import { MODEL } from '../host/claude/personas';
import { PRICES, PRICES_AS_OF } from '../host/claude/prices';
import { Personas } from './Personas';
import { refusals, shareFile } from './saved';

const read = () => { try { return localStorage.getItem(KEY_ITEM); } catch { return null; } };
const masked = (k: string) => `${k.slice(0, 10)}…${k.slice(-4)}`;

export function Settings({ onBack }: { onBack: () => void }) {
  const [key, setKey] = useState(read);
  const [editing, setEditing] = useState(!read());
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [page, setPage] = useState<'settings' | 'personas'>('settings');

  const saveKey = async () => {
    const k = draft.trim();
    if (!k) return;
    setChecking(true); setStatus(null);
    const problem = await checkKey(k);
    setChecking(false);
    if (problem) { setStatus({ ok: false, text: problem }); return; }
    try { localStorage.setItem(KEY_ITEM, k); } catch { setStatus({ ok: false, text: "This device wouldn't save the key." }); return; }
    setKey(k); setDraft(''); setEditing(false); setStatus({ ok: true, text: 'The key works. Claude is ready to play.' });
  };
  const [limit, setLimit] = useState(() => { try { return perGameLimit(localStorage); } catch { return DEFAULT_LIMIT; } });
  const changeLimit = (text: string) => {
    const n = Number(text);
    if (!(n > 0)) return;
    setLimit(n);
    try { localStorage.setItem(LIMIT_ITEM, String(n)); } catch { /* kept for this visit only */ }
  };
  const [ttl, setTtl] = useState<CacheTtl>(() => { try { return cacheTtl(localStorage); } catch { return '5m'; } });
  const changeTtl = (t: CacheTtl) => { setTtl(t); try { localStorage.setItem(CACHE_ITEM, t); } catch { /* kept for this visit only */ } };
  const remove = () => { try { localStorage.removeItem(KEY_ITEM); } catch { /* nothing saved */ } setKey(null); setEditing(true); setStatus(null); };

  if (page === 'personas') return <Personas onBack={() => setPage('settings')} />;
  return (
    <main class="settings">
      <header class="setup-head"><button class="btn" onClick={onBack} data-testid="settings-back">Back</button><h2>Settings</h2></header>
      <section>
        <h3>Claude's API key</h3>
        <p class="dim">Claude plays through the Anthropic API, with your key. Use a key made just for this app, in a Claude Console workspace with a low monthly spending limit: the key is kept on this device, where anyone with the phone could read it.</p>
        {key && !editing && (
          <div class="row">
            <code data-testid="key-masked">{masked(key)}</code>
            <button class="btn" onClick={() => { setEditing(true); setStatus(null); }} data-testid="key-replace">Replace</button>
            <button class="btn" onClick={remove} data-testid="key-remove">Remove</button>
          </div>
        )}
        {editing && (
          <div class="row">
            <input type="password" autocomplete="off" placeholder="sk-ant-…" value={draft} onInput={(e) => setDraft((e.target as HTMLInputElement).value)} data-testid="key-input" />
            <button class="btn primary" disabled={!draft.trim() || checking} onClick={saveKey} data-testid="key-save">{checking ? 'Checking…' : 'Save'}</button>
            {key && <button class="btn" onClick={() => { setEditing(false); setDraft(''); }}>Cancel</button>}
          </div>
        )}
        {status && <p class={status.ok ? 'ok' : 'warn'} data-testid="key-status">{status.text}</p>}
      </section>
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
        <p class="dim small" data-testid="prices">Costs are worked out from the prices of {PRICES_AS_OF}: ${PRICES[MODEL]!.input} per million tokens in, ${PRICES[MODEL]!.output} out, ${PRICES[MODEL]!.cacheRead} for cached input.</p>
      </section>
      <section>
        <h3>Claude's refused answers</h3>
        <p class="dim">Each time the app refused an answer of Claude's, in the games saved here: to share for improving how Claude is asked.</p>
        <button class="btn" onClick={() => void shareFile('claude-refused-answers.json', JSON.stringify(refusals(), null, 1))} data-testid="export-refusals">Export ({refusals().length})</button>
      </section>
    </main>
  );
}

