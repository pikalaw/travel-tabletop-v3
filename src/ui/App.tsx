import { useEffect, useState } from 'preact/hooks';
import { pool } from '../cards/pool';
import type { PlayerId } from '../engine/types';
import type { Session } from '../host/session';
import { APP_VERSION, BUILD_ID } from '../version';
import { colorsOf } from './colors';
import { GameScreen } from './Game';
import { Games } from './Games';
import { HelpSheet } from './Help';
import { begin, canStartGame, gameInUrl, listGames, load, ONGOING_MAX, save, setGameInUrl, type GameSpec } from './saved';
import { Rematch } from './Rematch';
import { Settings } from './Settings';
import { Setup } from './Setup';

type Screen =
  | { kind: 'home' }
  | { kind: 'setup' }
  | { kind: 'settings' }
  | { kind: 'rematch'; spec: GameSpec; session: Session; chooser: PlayerId }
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
  if (screen.kind === 'rematch') {
    const { spec, session, chooser } = screen;
    return <Rematch spec={spec} chooser={chooser} onStart={(next) => play(next, begin(next))} onBack={() => setScreen({ kind: 'game', spec, session })} />;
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
        onRematch={(chooser) => setScreen({ ...screen, kind: 'rematch', chooser })}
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
