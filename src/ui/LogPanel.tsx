/**
 * The log (v2's log): every event the device may show (`visibleLog` in session.ts decides), numbered
 * by turn, newest last and in view; a private line shown to its owner is marked as theirs. Lines
 * since the player last acted are marked, which is what "while you were away" used to show.
 */
import { useEffect, useRef } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { GameState, PlayerId } from '../engine/types';
import type { ChatLine } from '../host/claude/seat';
import type { LogLine } from '../host/session';
import { other } from '../engine/types';
import { playerName } from './model';

/** Whose turn a turn number is (turns alternate from the first player); none for the mulligans. */
export const turnPlayer = (s: GameState, turn: number): PlayerId | null => (turn < 1 ? null : turn % 2 === 1 ? s.setup.first : other(s.setup.first));

/**
 * The log, over the board (portrait, from the menu), or `docked` in the landscape side column, where
 * it's always open. Against Claude, the chat is in it too, each line where it was said, as speech
 * (M6, D13); docked, `chatBox` sits under it, to write to Claude.
 */
export function LogPanel({ s, lines, since, onClose, docked = false, chat = [], reminders = [], advice = [], chatBox }: {
  s: GameState; lines: LogLine[]; since: number | null; onClose?: () => void; docked?: boolean; chat?: ChatLine[];
  /** Claude's reminders, where each was set (empty text: cleared); only what may show is passed. */
  reminders?: { at: number; turn: number; text: string }[];
  /** The advisor's answers to the person (PRD, "The advisor"): their private lines; only what may show is passed. */
  advice?: { at: number; turn: number; ask: string; text: string }[];
  chatBox?: ComponentChildren;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => { if (panel.current) panel.current.scrollTop = panel.current.scrollHeight; }, [lines.length, chat.length, advice.length]);
  const events = lines.slice(-400);
  const said = (from: number, to: number) => [
    ...chat.filter((l) => l.at >= from && l.at < to).map((l, k) => (
      <li key={`c${l.at}-${from}-${k}`} class={`chat-line ${l.from}`} data-testid="log-chat"><b>{playerName(s, l.from)}</b> “{l.text}”</li>
    )),
    ...reminders.filter((r) => r.at >= from && r.at < to).map((r, k) => (
      <li key={`r${r.at}-${from}-${k}`} class="own reminder" data-testid="log-reminder"><span class="own-mark">◉ </span>{r.text ? `Reminder set: ${r.text}` : 'Reminder cleared'}</li>
    )),
    ...advice.filter((a) => a.at >= from && a.at < to && a.text).map((a, k) => (
      <li key={`a${a.at}-${from}-${k}`} class="own advice-line" data-testid="log-advice"><span class="own-mark">💡 </span>{a.ask ? <i>You asked: “{a.ask}” </i> : null}{a.text}</li>
    )),
  ];
  const log = (
    <div class={`log-panel ${docked ? 'docked' : ''}`} data-testid={docked ? 'log-docked' : 'log'} ref={panel}>
      {onClose && <button class="log-close" onClick={onClose} aria-label="Close the log" data-testid="close-log">✕</button>}
      <ol class="log">
        {events.map((e, i) => {
          // A banner in the turn player's colour opens each turn, as in v2.
          const head = i === 0 || events[i - 1]!.turn !== e.turn;
          const who = turnPlayer(s, e.turn);
          const from = i === 0 ? 0 : events[i - 1]!.i + 1;
          return [
            head && <li key={`t${e.turn}`} class={`turn-head ${who ?? ''}`}>{who ? `Turn ${e.turn} · ${playerName(s, who)}` : 'Mulligans'}</li>,
            ...said(from, e.i + 1), // said just before this line
            <li key={e.i} class={`${since !== null && e.i >= since ? 'since-look' : ''} ${e.own ? `own ${e.own}` : ''}`} data-testid={e.own ? 'log-own' : undefined}>{e.own && <span class="own-mark" title={`Only ${playerName(s, e.own)} saw this`}>◉ </span>}{e.text}</li>,
          ];
        })}
        {said(s.events.length, Infinity)}
      </ol>
    </div>
  );
  return chatBox ? <div class="log-with-chat">{log}{chatBox}</div> : log;
}
