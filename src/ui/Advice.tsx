/**
 * The advisor's box (PRD, "The advisor"): at the top of the prompt panel, above the choices, while
 * the decision it's about is in front of the person. New advice opens in full; a tap folds it to
 * one line and back. One field asks more: empty, "Tell me more"; typed, the person's question.
 */
import { useState } from 'preact/hooks';

export function AdviceBox({ text, busy, note, folded, onToggle, onAsk }: {
  text: string; busy: boolean; note: string | null; folded: boolean; onToggle: () => void; onAsk: (question: string) => void;
}) {
  const [q, setQ] = useState('');
  return (
    <div class={`advice ${folded ? 'folded' : ''}`} data-testid="advice">
      <button class="advice-text" onClick={onToggle} aria-expanded={!folded} data-testid="advice-toggle">
        <span class="advice-mark" aria-hidden="true">💡</span>
        <span class="advice-words" data-testid="advice-text">{busy ? 'Thinking…' : text}</span>
        <span class="advice-fold" aria-hidden="true">{folded ? '▸' : '▾'}</span>
      </button>
      {note && <p class="dim" data-testid="advice-note">{note}</p>}
      {!folded && !busy && text && (
        <form class="advice-ask" onSubmit={(e) => { e.preventDefault(); onAsk(q); setQ(''); }}>
          <input value={q} placeholder="Tell me more" maxLength={200} onInput={(e) => setQ((e.target as HTMLInputElement).value)} data-testid="advice-input" />
          <button class="btn" type="submit" data-testid="advice-send">Ask</button>
        </form>
      )}
    </div>
  );
}
