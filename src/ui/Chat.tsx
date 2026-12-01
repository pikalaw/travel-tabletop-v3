/** The box to write to Claude (M6): in the chat sheet, and under the docked log in landscape. */
import { useState } from 'preact/hooks';

export function ChatBox({ onSend, note, busy, name }: { onSend: (text: string) => void; note: string | null; busy: boolean; name: string }) {
  const [draft, setDraft] = useState('');
  const send = () => { if (!draft.trim()) return; onSend(draft); setDraft(''); };
  return (
    <div class="chat-box">
      <form class="row" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <input type="text" enterkeyhint="send" maxLength={300} placeholder={`Say something to ${name}…`} value={draft} onInput={(e) => setDraft((e.target as HTMLInputElement).value)} data-testid="chat-input" />
        <button class="btn primary" type="submit" disabled={!draft.trim()} data-testid="chat-send">{busy ? '…' : 'Send'}</button>
      </form>
      {note && <p class="warn small" data-testid="chat-note">{note}</p>}
    </div>
  );
}
