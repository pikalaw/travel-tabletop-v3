/**
 * Settings (v3.5 M4 task 5, from M5): the API key Claude plays with. Entered once, kept on this
 * device, shown masked, with Replace and Remove, and the note to use a dedicated, capped key (D2).
 */
import { useState } from 'preact/hooks';
import { KEY_ITEM } from '../host/claude/brains';
import { checkKey } from '../host/claude/failures';

const read = () => { try { return localStorage.getItem(KEY_ITEM); } catch { return null; } };
const masked = (k: string) => `${k.slice(0, 10)}…${k.slice(-4)}`;

export function Settings({ onBack }: { onBack: () => void }) {
  const [key, setKey] = useState(read);
  const [editing, setEditing] = useState(!read());
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [checking, setChecking] = useState(false);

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
  const remove = () => { try { localStorage.removeItem(KEY_ITEM); } catch { /* nothing saved */ } setKey(null); setEditing(true); setStatus(null); };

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
    </main>
  );
}
