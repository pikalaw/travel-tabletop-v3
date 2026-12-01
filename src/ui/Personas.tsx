/**
 * The Personas page (M5, from Settings): Claude's voices. The built-in three are shown read-only;
 * the person's own can be added, edited, deleted, and exported one at a time or all together, and
 * imported from a file of one or several (a name already taken comes in with a number).
 */
import { useRef, useState } from 'preact/hooks';
import { importPersonas, MODEL, ownPersonas, personasFile, PERSONAS, saveOwnPersonas, type Persona } from '../host/claude/personas';
import { shareFile } from './saved';

const newId = () => `own-${crypto.getRandomValues(new Uint32Array(2)).reduce((a, n) => a + n.toString(36), '')}`;
const fileName = (name: string) => `persona-${name.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '') || 'unnamed'}.json`;

export function Personas({ onBack }: { onBack: () => void }) {
  const read = () => { try { return ownPersonas(localStorage); } catch { return []; } };
  const [own, setOwn] = useState(read);
  const [editing, setEditing] = useState<Persona | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const store = (next: Persona[]) => { try { saveOwnPersonas(localStorage, next); } catch { setNote({ ok: false, text: "This device wouldn't save that." }); } setOwn(next); };

  const save = () => {
    if (!editing?.name.trim() || !editing.text.trim()) return;
    const p = { ...editing, name: editing.name.trim(), text: editing.text.trim() };
    store(own.some((x) => x.id === p.id) ? own.map((x) => (x.id === p.id ? p : x)) : [...own, p]);
    setEditing(null);
  };
  const importFile = async (file: File | undefined) => {
    if (!file) return;
    const r = importPersonas(own, await file.text(), newId);
    if ('error' in r) { setNote({ ok: false, text: r.error }); return; }
    store(r.list);
    setNote({ ok: true, text: `Imported ${r.added.map((p) => p.name).join(', ')}.` });
  };

  return (
    <main class="settings personas">
      <header class="setup-head"><button class="btn" onClick={onBack} data-testid="personas-back">Back</button><h2>Personas</h2></header>
      <section>
        <p class="dim">A persona is Claude's voice in a game: who it is and how it talks. All play on the same model, so a voice changes what Claude says, not how well it plays.</p>
        <h3>Built in</h3>
        {PERSONAS.map((p) => (
          <div class="persona" key={p.id} data-testid={`builtin-${p.id}`}>
            <div class="row"><b>{p.name}</b><button class="btn" onClick={() => setOpen(open === p.id ? null : p.id)}>{open === p.id ? 'Hide' : 'Show'}</button></div>
            {open === p.id && <p class="dim persona-text">{p.text}</p>}
          </div>
        ))}
        <h3>Yours</h3>
        {!own.length && <p class="dim">None yet.</p>}
        {own.map((p) => (
          <div class="persona" key={p.id} data-testid={`own-${p.name}`}>
            <div class="row">
              <b>{p.name}</b>
              {deleting === p.id ? (
                <>
                  <span class="dim">Delete it?</span>
                  <button class="btn" onClick={() => { store(own.filter((x) => x.id !== p.id)); setDeleting(null); }} data-testid="persona-delete-yes">Delete</button>
                  <button class="btn" onClick={() => setDeleting(null)}>Keep</button>
                </>
              ) : (
                <>
                  <button class="btn" onClick={() => { setEditing(p); setNote(null); }} data-testid="persona-edit">Edit</button>
                  <button class="btn" onClick={() => void shareFile(fileName(p.name), JSON.stringify(personasFile([p]), null, 1))} data-testid="persona-export">Export</button>
                  <button class="btn" onClick={() => setDeleting(p.id)} data-testid="persona-delete">Delete</button>
                </>
              )}
            </div>
            <p class="dim persona-text">{p.text}</p>
          </div>
        ))}
        {editing ? (
          <div class="persona-form">
            <input placeholder="Name, e.g. The Grumpy Uncle" value={editing.name} onInput={(e) => setEditing({ ...editing, name: (e.target as HTMLInputElement).value })} data-testid="persona-name" />
            <textarea rows={5} placeholder="You are a grumpy uncle who hates losing. You play to win and grumble about every good draw your opponent makes." value={editing.text} onInput={(e) => setEditing({ ...editing, text: (e.target as HTMLTextAreaElement).value })} data-testid="persona-text" />
            <div class="row">
              <button class="btn primary" disabled={!editing.name.trim() || !editing.text.trim()} onClick={save} data-testid="persona-save">Save</button>
              <button class="btn" onClick={() => setEditing(null)}>Cancel</button>
            </div>
          </div>
        ) : (
          <div class="row">
            <button class="btn" onClick={() => { setEditing({ id: newId(), name: '', text: '', model: MODEL }); setNote(null); }} data-testid="persona-add">Add</button>
            <button class="btn" onClick={() => picker.current?.click()} data-testid="persona-import">Import</button>
            <button class="btn" disabled={!own.length} onClick={() => void shareFile('personas.json', JSON.stringify(personasFile(own), null, 1))} data-testid="persona-export-all">Export all</button>
            <input ref={picker} type="file" accept=".json,application/json" hidden onChange={(e) => { const f = (e.target as HTMLInputElement).files?.[0]; (e.target as HTMLInputElement).value = ''; void importFile(f); }} data-testid="persona-file" />
          </div>
        )}
        {note && <p class={note.ok ? 'ok' : 'warn'} data-testid="persona-note">{note.text}</p>}
      </section>
    </main>
  );
}
