/**
 * The footer: the hand-off bar while the device changes hands, the acting player's own footer, or
 * the game's end. Every one has the menu (☰).
 */
import type { Choice, GameState, PlayerId } from '../engine/types';
import { other } from '../engine/types';
import type { LoggedChoice } from '../host/controller';
import { passMeaning, playerName } from './model';
import { asking } from './Prompts';

/** The undo icon: an arrow curving back. */
const UndoIcon = () => (
  <svg class="icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
    <path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </svg>
);

/** The look icon: an eye. */
const EyeIcon = () => (
  <svg class="icon" viewBox="0 0 24 24" width="26" height="26" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />
  </svg>
);

/** Words for a decision Undo would take back: "Undo Claire's block". */
const UNDO_WORDS: Partial<Record<Choice['kind'], string>> = { cast: 'cast', play: 'land', activate: 'ability', attack: 'attack', block: 'block', pass: 'pass', keep: 'keep', mulligan: 'mulligan', targets: 'targets', order: 'order', discard: 'discard' };

export interface FooterProps {
  s: GameState;
  /** Whose decision the device is being handed to, during a hand-off. */
  handoffTo: PlayerId | null;
  /** Claude's seat deciding (principle 7: Claude's colour while it thinks). */
  thinking?: PlayerId | null;
  /** What stopped Claude's turn (no key, offline, out of funds), with a retry. */
  claudeFailure?: string | null;
  onRetry?: () => void;
  /** The retry button's words: "Retry", or "Allow $3.00 more" when the game's limit is reached. */
  retryLabel?: string;
  /** During a playback, what both players are watching: the footer is shared (principle 7). */
  watching?: string;
  /** A cast or activation is in progress: its prompt has the buttons. */
  casting: boolean;
  canUndo: boolean;
  /** The last decision a player made, which Undo takes back. */
  lastManual: LoggedChoice | undefined;
  onMenu: () => void;
  onUndo: () => void;
  onPassAhead: () => void;
  onPass: (fromBar: boolean) => void;
  onLook: () => void;
  onRematch: (chooser: PlayerId) => void;
  onExit: () => void;
  /** A finished game: watch it again from the start (PRD, "Watching a finished game again"). */
  onReplay?: () => void;
  /** A finished game against Claude: ask Claude for its review, once (PRD, "Claude's review"). */
  review?: { onReview: () => void; done: boolean };
}

export function Footer(f: FooterProps) {
  const { s } = f;
  const d = s.decision;
  const menu = <button class="btn" onClick={f.onMenu} aria-label="Menu" data-tip="The log, redo, help, hide your hand, resign, download the game record, or leave the game." data-testid="menu">☰</button>;
  // The game ended during a playback: the result shows once both have watched it.
  if (!d && f.watching) return <div class="foot shared" data-testid="shared-foot"><span class="say"><b>Both</b>: watch {f.watching}</span>{menu}</div>;
  if (!d) {
    const r = s.result;
    return (
      // One row while the result fits beside the buttons; otherwise the buttons wrap under it.
      <div class="foot ended" data-testid="ended-foot">
        <span class="say" data-testid="result"><b>{r?.winner ? `${playerName(s, r.winner)} wins` : 'A draw'}</b> · {r?.reason}</span>
        <span class="acts">
        {menu}
        {/* Icons, to leave room for the result; holding one says what it does. */}
        {f.onReplay && <button class="btn icon" onClick={f.onReplay} aria-label="Replay" data-tip="Replay: watch the game again, one step at a time." data-testid="replay-start">⏪</button>}
        {f.review && <button class="btn icon" onClick={f.review.onReview} aria-label={f.review.done ? 'Read the review' : 'Review'} data-tip={f.review.done ? "Read the review: Claude's review of this game, again." : 'Review: ask Claude to review the game, with both hands open. Once per game.'} data-testid="review-start" data-done={f.review.done ? '1' : undefined}>{f.review.done ? '📖' : '📝'}</button>}
        <button class="btn icon" onClick={() => f.onRematch(r?.winner ? other(r.winner) : 'p1')} aria-label="Rematch" data-tip="Rematch: play again with the same decks; the loser chooses to play or draw." data-testid="rematch">🔁</button>
        <button class="btn primary icon" onClick={f.onExit} aria-label="Home" data-tip="Home: back to the home screen." data-testid="home">🏠</button>
        </span>
      </div>
    );
  }
  // Undo that would take back the other player's decision says so, in their colour ("Claire's block").
  const undoOther = f.lastManual && f.lastManual.player !== d.player ? f.lastManual : null;
  const undoWords = undoOther ? `Undo ${playerName(s, undoOther.player)}'s ${UNDO_WORDS[undoOther.choice.kind] ?? 'move'}` : 'Undo';
  const undoLabel = <><UndoIcon />{undoOther && <span class="undo-who">{undoWords.replace(/^Undo /, '')}</span>}</>;
  const undoClass = `btn ${undoOther ? `undo-other ${undoOther.player}` : ''}`;
  const priority = d.kind === 'priority';
  const aheadTip = 'Pass until end of turn, out loud: both players see it. It ends if the other player plays something.';
  if (f.watching) {
    return (
      <div class="foot shared" data-testid="shared-foot">
        <span class="say"><b>Both</b>: watch {f.watching}</span>
        {menu}
        {f.canUndo && <button class={undoClass} onClick={f.onUndo} aria-label={undoWords} data-tip="Take back the last decision. Taking back the other player's asks first." data-testid="bar-undo">{undoLabel}</button>}
      </div>
    );
  }
  if (f.thinking && f.claudeFailure) {
    return (
      <div class={`foot ${f.thinking} handoff`} data-testid="claude-failure">
        <span class="say">{f.claudeFailure}</span>
        {menu}
        <button class="btn primary" onClick={f.onRetry} data-testid="claude-retry">{f.retryLabel ?? 'Retry'}</button>
      </div>
    );
  }
  if (f.thinking) {
    return (
      <div class={`foot ${f.thinking} thinking`} data-testid="thinking">
        <span class="say"><span class="spinner" aria-hidden="true" /> <b class={`who ${f.thinking}`}>{playerName(s, f.thinking)}</b> is thinking…</span>
        {menu}
      </div>
    );
  }
  if (f.handoffTo) {
    return (
      <div class={`foot handoff ${f.handoffTo}`} data-testid="handoff">
        <span class="say"><b class={`who ${f.handoffTo}`}>{playerName(s, f.handoffTo)} to act</b>: {asking(s)}</span>
        {menu}
        {f.canUndo && <button class={undoClass} onClick={f.onUndo} aria-label={undoWords} data-tip="Take back the last decision. Taking back the other player's asks first." data-testid="bar-undo">{undoLabel}</button>}
        {priority && <button class="btn" onClick={f.onPassAhead} data-tip={aheadTip} data-testid="bar-pass-ahead">»</button>}
        {priority && <button class="btn" onClick={() => f.onPass(true)} data-tip="Pass without showing your hand." aria-label="Pass" data-testid="bar-pass">›</button>}
        <button class="btn primary" onClick={f.onLook} aria-label="Look" data-tip="Look: take the phone and show your hand, to act." data-testid="look"><EyeIcon /></button>
      </div>
    );
  }
  const passing = priority && !f.casting;
  return (
    <div class={`foot ${d.player}`}>
      <span class="say">{passing ? <>Pass: <b>{passMeaning(s)}</b></> : <b>{playerName(s, d.player)}</b>}</span>
      {menu}
      <button class={undoClass} disabled={!f.canUndo} onClick={f.onUndo} aria-label={undoWords} data-tip="Take back the last decision, with the automatic passes after it." data-testid="undo">{undoLabel}</button>
      {passing && <button class="btn" onClick={f.onPassAhead} data-tip={aheadTip} data-testid="pass-ahead">»</button>}
      {passing && <button class="btn primary" onClick={() => f.onPass(false)} data-tip={`Pass priority: ${passMeaning(s)}.`} aria-label="Pass" data-testid="pass">›</button>}
    </div>
  );
}
