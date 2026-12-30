import { useEffect, useState } from 'preact/hooks';
import { pool } from '../cards/pool';
import type { PlayerId } from '../engine/types';
import { other } from '../engine/types';
import type { Session } from '../host/session';
import { isBot, seatsOf } from '../host/seats';
import { APP_VERSION, BUILD_ID } from '../version';
import { colorsOf, colorVars } from './colors';
import { GameScreen } from './Game';
import { Games } from './Games';
import { HelpSheet } from './Help';
import { begin, canStartGame, gameInUrl, listGames, load, ONGOING_MAX, rematchOf, save, setGameInUrl, type GameSpec } from './saved';
import { Settings } from './Settings';
import { RandomPackets, Setup } from './Setup';

type Screen =
  | { kind: 'home' }
  | { kind: 'setup' }
  | { kind: 'settings' }
  | { kind: 'choose'; spec: Omit<GameSpec, 'first'>; chooser: PlayerId }
  | { kind: 'game'; spec: GameSpec; session: Session };

const cardCount = new Set(pool.packets.flatMap((p) => p.cards)).size;

/** The screen an address opens: the saved game its #game=<id> names, else home (with a note if that game isn't here). */
function fromUrl(): { screen: Screen; missing: boolean } {
  const id = gameInUrl();
  if (!id) return { screen: { kind: 'home' }, missing: false };
  const saved = load(id);
  if (saved) return { screen: { kind: 'game', spec: saved.spec, session: saved.session }, missing: false };
  return { screen: { kind: 'home' }, missing: true };
}

export function App({ update, offlineReady }: { update: (() => void) | null; offlineReady: boolean }) {
  const [games, setGames] = useState(() => listGames());
  const [start] = useState(() => fromUrl());
  const [screen, setScreen] = useState<Screen>(start.screen);
  const [missing, setMissing] = useState(start.missing);
  const [help, setHelp] = useState(false);

  // The address names the game on screen, so a reload (or an accidental refresh) comes back to it,
  // blinded; Back goes home, and Forward returns to the game.
  useEffect(() => { if (screen.kind === 'game') setGameInUrl(screen.spec.id); }, [screen.kind === 'game' ? screen.spec.id : null]);
  useEffect(() => {
    const pop = () => {
      setGames(listGames());
      const next = fromUrl();
      setMissing(next.missing);
      setScreen(next.screen);
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, []);

  const play = (spec: GameSpec, session: Session) => { save(spec, session); setScreen({ kind: 'game', spec, session }); };

  if (screen.kind === 'settings') return <Settings onBack={() => setScreen({ kind: 'home' })} />;
  if (screen.kind === 'setup') return <Setup onBack={() => setScreen({ kind: 'home' })} onStart={(spec) => play(spec, begin(spec))} />;
  if (screen.kind === 'choose') {
    const start = (first: PlayerId) => { const spec = { ...screen.spec, first }; play(spec, begin(spec)); };
    const name = <span class={`who ${screen.chooser}`}>{screen.spec.names[screen.chooser]}</span>;
    // A bot that lost plays first: this screen then only shows the packets drawn for the rematch.
    const bot = isBot(seatsOf(screen.spec.seats), screen.chooser);
    return (
      <main class="setup flip" style={colorVars(colorsOf(screen.spec.colors))}>
        <h2>Rematch</h2>
        <RandomPackets spec={screen.spec} />
        <p class="dim">{name} lost the last game and {bot ? 'plays first.' : 'chooses:'}</p>
        <div class="choices">
          {bot ? <button class="btn primary" onClick={() => start(screen.chooser)} data-testid="start-game">Start</button> : (
            <>
              <button class="btn primary" onClick={() => start(screen.chooser)} data-testid="play-first">Play first</button>
              <button class="btn" onClick={() => start(other(screen.chooser))} data-testid="draw-first">Draw first</button>
            </>
          )}
        </div>
      </main>
    );
  }
  if (screen.kind === 'game') {
    return (
      <GameScreen
        key={screen.spec.id}
        spec={screen.spec}
        session={screen.session}
        colors={colorsOf(screen.spec.colors)}
        onChange={(session) => { save(screen.spec, session); setScreen({ ...screen, session }); }}
        onExit={() => { setGameInUrl(null); setGames(listGames()); setScreen({ kind: 'home' }); }}
        onRematch={(chooser) => {
          if (!canStartGame()) { setGameInUrl(null); setGames(listGames()); setScreen({ kind: 'home' }); return; }
          const next = rematchOf(screen.spec, crypto.getRandomValues(new Uint32Array(1))[0]! >>> 1);
          // A bot lost and chooses: it plays first, at once unless a person has a fresh draw to see.
          const seats = seatsOf(next.seats);
          if (isBot(seats, chooser) && !next.random?.some((p) => !isBot(seats, p))) { const spec = { ...next, first: chooser }; play(spec, begin(spec)); return; }
          setScreen({ kind: 'choose', spec: next, chooser });
        }}
      />
    );
  }
  const open = (id: string) => {
    const saved = load(id);
    setMissing(!saved);
    if (saved) setScreen({ kind: 'game', spec: saved.spec, session: saved.session });
  };
  const canStart = canStartGame();
  return (
    <main class="home">
      <h1>Travel Tabletop</h1>
      <p>A rules-enforcing Magic: The Gathering game for two players on one device, or one against Claude or Gemini, with the Avatar card pool.</p>
      {missing && <p class="note" data-testid="missing-game">That game isn't saved on this device.</p>}
      <div class="home-actions">
        <button class="btn primary" disabled={!canStart} onClick={() => setScreen({ kind: 'setup' })} data-testid="new-game">New game</button>
        <button class="btn" onClick={() => setHelp(true)} data-testid="help-button">Help</button>
        <button class="btn" onClick={() => setScreen({ kind: 'settings' })} data-testid="settings-button">Settings</button>
      </div>
      {help && <HelpSheet onClose={() => setHelp(false)} />}
      {!canStart && <p class="note" data-testid="too-many">{ONGOING_MAX} games are in progress: finish or delete one to start another.</p>}
      <Games games={games} onOpen={open} onChange={() => setGames(listGames())} />
      {update && <button class="btn primary" onClick={update} data-testid="update-now">Update now: a new version is ready</button>}
      {offlineReady && <p class="dim small" data-testid="offline-ready">Ready to play offline: the app and every card are stored on this device.</p>}
      <p class="pool">Card pool: {pool.packets.length} packets, {cardCount} cards, {pool.tokens.length} tokens.</p>
      <p class="version">v{APP_VERSION} · {BUILD_ID}</p>
    </main>
  );
}
