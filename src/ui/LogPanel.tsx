/**
 * The log (v2's log): every public event, numbered by turn, newest last and in view. Lines since
 * the player last acted are marked, which is what "while you were away" used to show.
 */
import { useEffect, useRef } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { GameState, PlayerId } from '../engine/types';
import type { ChatLine } from '../host/claude/seat';
import { other } from '../engine/types';
import { playerName } from './model';

/** Whose turn a turn number is (turns alternate from the first player); none for the mulligans. */
export const turnPlayer = (s: GameState, turn: number): PlayerId | null => (turn < 1 ? null : turn % 2 === 1 ? s.setup.first : other(s.setup.first));

/**
 * The log, over the board (portrait, from the menu), or `docked` in the landscape side column, where
 * it's always open. Against Claude, the chat is in it too, each line where it was said, as speech
 * (M6, D13); docked, `chatBox` sits under it, to write to Claude.
 */
export function LogPanel({ s, since, onClose, docked = false, chat = [], chatBox }: {
  s: GameState; since: number | null; onClose?: () => void; docked?: boolean; chat?: ChatLine[]; chatBox?: ComponentChildren;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => { if (panel.current) panel.current.scrollTop = panel.current.scrollHeight; }, [s.events.length, chat.length]);
  const events = s.events.slice(-400);
  const offset = s.events.length - events.length;
  const said = (from: number, to: number) => chat.filter((l) => l.at >= from && l.at < to).map((l, k) => (
    <li key={`c${l.at}-${from}-${k}`} class={`chat-line ${l.from}`} data-testid="log-chat"><b>{playerName(s, l.from)}</b> “{l.text}”</li>
  ));
  const log = (
    <div class={`log-panel ${docked ? 'docked' : ''}`} data-testid={docked ? 'log-docked' : 'log'} ref={panel}>
      {onClose && <button class="log-close" onClick={onClose} aria-label="Close the log" data-testid="close-log">✕</button>}
      <ol class="log">
        {events.map((e, i) => {
          // A banner in the turn player's colour opens each turn, as in v2.
          const head = i === 0 || events[i - 1]!.turn !== e.turn;
          const who = turnPlayer(s, e.turn);
          return [
            head && <li key={`t${e.turn}`} class={`turn-head ${who ?? ''}`}>{who ? `Turn ${e.turn} · ${playerName(s, who)}` : 'Mulligans'}</li>,
            ...said(offset + i, offset + i + 1), // said just before this event
            <li key={offset + i} class={since !== null && offset + i >= since ? 'since-look' : ''}>{e.text}</li>,
          ];
        })}
        {said(s.events.length, Infinity)}
      </ol>
    </div>
  );
  return chatBox ? <div class="log-with-chat">{log}{chatBox}</div> : log;
}
