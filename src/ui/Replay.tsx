/**
 * Watching a finished game again (PRD, "Watching a finished game again"): the board steps through
 * the game's states one stop at a time. A stop is a state where something happened (a new line in
 * the log), so the passes between are skipped. « and » jump between turns.
 */
import type { GameState } from '../engine/types';

/** One stop: the state's place in the game, its turn, and what happened there, private lines included. */
export interface Stop { at: number; turn: number; lines: string[] }

/** The stops of a finished game: its start, then each state that added a line to the log. */
export function stops(states: GameState[]): Stop[] {
  const out: Stop[] = [{ at: 0, turn: 0, lines: [] }];
  for (let i = 1; i < states.length; i++) {
    const added = states[i]!.events.slice(states[i - 1]!.events.length);
    // After the game nothing is hidden (principle 2): a line one player alone saw shows its private words.
    const shown = added.filter((e) => e.seen?.text || e.text);
    // The turn its lines say: the state after the last keep already counts as turn 1.
    if (shown.length) out.push({ at: i, turn: shown[0]!.turn, lines: shown.map((e) => e.seen?.text || e.text) });
  }
  return out;
}

/** « and »: the first stop of the previous turn (of this one, from inside it), or of the next turn. */
export function turnJump(list: Stop[], k: number, dir: -1 | 1): number {
  const turn = list[k]!.turn;
  if (dir === 1) { const j = list.findIndex((x) => x.turn > turn); return j < 0 ? list.length - 1 : j; }
  const start = list.findIndex((x) => x.turn === turn);
  if (start < k) return start;
  const before = list[k - 1]?.turn;
  return before === undefined ? 0 : list.findIndex((x) => x.turn === before);
}

export function ReplayBar({ list, k, onGo, onFlip, onClose }: {
  list: Stop[]; k: number;
  onGo: (k: number) => void; onFlip?: (() => void) | undefined; onClose: () => void;
}) {
  const stop = list[k]!;
  const where = stop.turn ? `Turn ${stop.turn}` : 'Before the game';
  return (
    <div class="prompt replay" data-testid="replay">
      <p><b>{where}</b>{stop.lines[0] ? ` · ${stop.lines[0]}` : ' · the opening hands'} <span class="dim">({k + 1} of {list.length})</span></p>
      {stop.lines.length > 1 && <ul class="replay-lines dim">{stop.lines.slice(1).map((l, i) => <li key={i}>{l}</li>)}</ul>}
      <div class="row">
        <button class="btn" disabled={k === 0} onClick={() => onGo(turnJump(list, k, -1))} aria-label="Previous turn" data-tip="To the start of the turn, or of the turn before." data-testid="replay-turn-back">«</button>
        <button class="btn" disabled={k === 0} onClick={() => onGo(k - 1)} aria-label="Back one step" data-testid="replay-back">‹</button>
        <button class="btn" disabled={k === list.length - 1} onClick={() => onGo(k + 1)} aria-label="Forward one step" data-testid="replay-next">›</button>
        <button class="btn" disabled={k === list.length - 1} onClick={() => onGo(turnJump(list, k, 1))} aria-label="Next turn" data-tip="To the start of the next turn." data-testid="replay-turn-next">»</button>
        {onFlip && <button class="btn" onClick={onFlip} aria-label="Turn the board over" data-tip="Turn the board over, for the other player." data-testid="replay-flip">⇅</button>}
        <button class="btn" onClick={onClose} aria-label="Back to the end" data-tip="Back to the game's end." data-testid="replay-end">✕</button>
      </div>
    </div>
  );
}
