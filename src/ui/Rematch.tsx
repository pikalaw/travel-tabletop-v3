import { useState } from 'preact/hooks';
import { other, type PlayerId } from '../engine/types';
import { packetName } from '../host/ai/packets';
import { isBot, seatsOf } from '../host/seats';
import { colorsOf, colorVars } from './colors';
import { canStartGame, ONGOING_MAX, rematchOf, type GameSpec } from './saved';

/**
 * A finished game's rematch (PRD, "Rematch"): both players' packets, the same decks or switched, and
 * the loser's choice to play or draw first. It also shows, after a game, which decks were in play.
 */
export function Rematch({ spec, chooser, onStart, onBack }: { spec: GameSpec; chooser: PlayerId; onStart: (spec: GameSpec) => void; onBack: () => void }) {
  const [switched, setSwitched] = useState(false);
  const next = rematchOf(spec, switched);
  const start = (first: PlayerId) => onStart({ ...next, first });
  const canStart = canStartGame();
  // A bot that lost plays first.
  const bot = isBot(seatsOf(spec.seats), chooser);
  return (
    <main class="setup flip" style={colorVars(colorsOf(spec.colors))} data-testid="rematch-screen">
      <h2>Rematch</h2>
      <div class="segmented" role="radiogroup" aria-label="Decks">
        {([[false, 'Same decks'], [true, 'Switch decks']] as const).map(([way, label]) => (
          <button key={label} role="radio" aria-checked={switched === way} class={`btn ${switched === way ? 'on' : ''}`} onClick={() => setSwitched(way)} data-testid={way ? 'switch-decks' : 'same-decks'}>{label}</button>
        ))}
      </div>
      {(['p1', 'p2'] as const).map((p) => (
        <p key={p} class="rematch-deck" data-testid={`rematch-deck-${p}`}><b class={`who ${p}`}>{spec.names[p]}</b><br />{next.packets[p].map(packetName).join(' · ')}</p>
      ))}
      <p class="dim"><span class={`who ${chooser}`}>{spec.names[chooser]}</span> lost the last game and {bot ? 'plays first.' : 'chooses:'}</p>
      <div class="choices">
        {bot ? <button class="btn primary" disabled={!canStart} onClick={() => start(chooser)} data-testid="start-game">Start</button> : (
          <>
            <button class="btn primary" disabled={!canStart} onClick={() => start(chooser)} data-testid="play-first">Play first</button>
            <button class="btn" disabled={!canStart} onClick={() => start(other(chooser))} data-testid="draw-first">Draw first</button>
          </>
        )}
      </div>
      {!canStart && <p class="warn">{ONGOING_MAX} games are in progress: finish or delete one to start another.</p>}
      <button class="btn" onClick={onBack} data-testid="rematch-back">Back to the finished game</button>
    </main>
  );
}
