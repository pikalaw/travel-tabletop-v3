/**
 * Settings (v3.5 M4 task 5, M5): the API key Claude plays with. Entered once, kept on this device,
 * shown masked, with Replace and Remove, and the note to use a dedicated, capped key (D2). The
 * per-game dollar limit (D25): past it, Claude's turn pauses and asks. Personas of your own (D29),
 * the price table's date, and the export of Claude's refused answers.
 */
import { useState } from 'preact/hooks';
import { DEFAULT_LIMIT, KEY_ITEM, LIMIT_ITEM, perGameLimit } from '../host/claude/brains';
import { checkKey } from '../host/claude/failures';
import { ownPersonas, saveOwnPersonas, MODEL, type Persona } from '../host/claude/personas';
import { PRICES, PRICES_AS_OF } from '../host/claude/prices';
import { refusals, shareFile } from './saved';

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
  const [limit, setLimit] = useState(() => { try { return perGameLimit(localStorage); } catch { return DEFAULT_LIMIT; } });
  const changeLimit = (text: string) => {
    const n = Number(text);
    if (!(n > 0)) return;
    setLimit(n);
    try { localStorage.setItem(LIMIT_ITEM, String(n)); } catch { /* kept for this visit only */ }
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
      <OwnPersonas />
      <section>
        <h3>Spending limit per game</h3>
        <p class="dim">What Claude may cost in one game before its turn pauses to ask you. Each pause offers this much more. The menu in a game shows the cost so far.</p>
        <div class="row">
          <span>$</span>
          <input type="number" inputmode="decimal" min="0.5" step="0.5" value={limit} onChange={(e) => changeLimit((e.target as HTMLInputElement).value)} data-testid="limit-input" />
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

const newId = () => `own-${crypto.getRandomValues(new Uint32Array(1))[0]!.toString(36)}`;

/** Personas of your own (D29): a name and a voice, on the same model as the built-in three. */
function OwnPersonas() {
  const read = () => { try { return ownPersonas(localStorage); } catch { return []; } };
  const [list, setList] = useState(read);
  const [editing, setEditing] = useState<Persona | null>(null);
  const store = (next: Persona[]) => { try { saveOwnPersonas(localStorage, next); } catch { /* kept for this visit only */ } setList(next); };
  const save = () => {
    if (!editing?.name.trim() || !editing.text.trim()) return;
    const p = { ...editing, name: editing.name.trim(), text: editing.text.trim() };
    store(list.some((x) => x.id === p.id) ? list.map((x) => (x.id === p.id ? p : x)) : [...list, p]);
    setEditing(null);
  };
  return (
    <section data-testid="own-personas">
      <h3>Your personas</h3>
      <p class="dim">Claude's voice in a game, written your way: who it is and how it talks. Picked in setup beside the built-in three. It plays the same either way; the voice changes what it says.</p>
      {list.map((p) => (
        <div class="row" key={p.id}>
          <b>{p.name}</b>
          <button class="btn" onClick={() => setEditing(p)} data-testid={`persona-edit-${p.name}`}>Edit</button>
          <button class="btn" onClick={() => store(list.filter((x) => x.id !== p.id))}>Delete</button>
        </div>
      ))}
      {editing ? (
        <div class="persona-form">
          <input placeholder="Name, e.g. The Grumpy Uncle" value={editing.name} onInput={(e) => setEditing({ ...editing, name: (e.target as HTMLInputElement).value })} data-testid="persona-name" />
          <textarea rows={4} placeholder="You are a grumpy uncle who hates losing. You play to win and grumble about every good draw your opponent makes." value={editing.text} onInput={(e) => setEditing({ ...editing, text: (e.target as HTMLTextAreaElement).value })} data-testid="persona-text" />
          <div class="row">
            <button class="btn primary" disabled={!editing.name.trim() || !editing.text.trim()} onClick={save} data-testid="persona-save">Save</button>
            <button class="btn" onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </div>
      ) : (
        <button class="btn" onClick={() => setEditing({ id: newId(), name: '', text: '', model: MODEL })} data-testid="persona-add">Add a persona</button>
      )}
    </section>
  );
}
