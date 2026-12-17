/**
 * The home screen's saved games, as in v2: games in progress to resume, and the last finished ones
 * to look at again. Deleting asks once more on the same button.
 */
import { useRef, useState } from 'preact/hooks';
import { deleteGames, downloadSaved, GAMES_KEEP, type GameEntry } from './saved';
import { pool } from '../cards/pool';
import { cardImage } from './model';

/** Momo, from his card's art, between the games in progress and the finished ones (PRD, "Home screen"). */
const MOMO = cardImage(Object.keys(pool.cards).find((id) => pool.cards[id]!.name === 'Momo, Friendly Flier') ?? '');

const when = (ms: number) => new Date(ms).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' });

function result(g: GameEntry): string {
  const r = g.result!;
  return r.winner ? `${g.names[r.winner]} won` : 'A draw';
}

const HOLD_MS = 450;
const MOVE_PX = 10;

/**
 * A long press on a game's row: the press, held without moving, calls `onHold` and the tap that ends
 * it doesn't open the game. A tap opens it as before.
 */
function useHold(onHold: (g: GameEntry) => void) {
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number; held: boolean } | null>(null);
  const cancel = () => { if (press.current && !press.current.held) { clearTimeout(press.current.timer); press.current = null; } };
  return (g: GameEntry) => ({
    onPointerDown: (e: PointerEvent) => {
      cancel();
      const p = { x: e.clientX, y: e.clientY, held: false, timer: setTimeout(() => { p.held = true; navigator.vibrate?.(15); onHold(g); }, HOLD_MS) };
      press.current = p;
    },
    onPointerMove: (e: PointerEvent) => { const p = press.current; if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > MOVE_PX) cancel(); },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onContextMenu: (e: Event) => e.preventDefault(),
    // The tap that ends a long press is not a tap.
    swallow: () => { const held = press.current?.held ?? false; press.current = null; return held; },
  });
}

export function Games({ games, onOpen, onChange }: { games: GameEntry[]; onOpen: (id: string) => void; onChange: () => void }) {
  const [asking, setAsking] = useState<string | null>(null);
  const hold = useHold((g) => void downloadSaved(g));
  const playing = games.filter((g) => !g.result), finished = games.filter((g) => g.result);
  const remove = (key: string, ids: string[]) => {
    if (asking !== key) { setAsking(key); return; }
    deleteGames(ids);
    setAsking(null);
    onChange();
  };
  const row = (g: GameEntry, open: string, detail: string) => {
    const players = `${g.names.p1} vs ${g.names.p2}`;
    const { swallow, ...press } = hold(g);
    return (
      <li key={g.id} class="game-row">
        <button class="row-open" {...press} onClick={() => { if (!swallow()) onOpen(g.id); }} aria-label={`${open} ${g.title}`} data-testid={`open-${g.id}`}>
          <span class="game-title">{g.title}</span>
          <span class="game-detail dim">{g.title !== players ? `${players} · ` : ''}{detail} · {when(g.updatedAt)}</span>
        </button>
        <button class={`btn ${asking === g.id ? 'danger' : 'plain'}`} onClick={() => remove(g.id, [g.id])} data-testid={`delete-${g.id}`}>
          {asking === g.id ? 'Delete?' : '🗑'}
        </button>
      </li>
    );
  };
  return (
    <div class="games" onClick={(e) => { if (!(e.target as Element).closest('button')) setAsking(null); }}>
      {playing.length > 0 && (
        <section>
          <h2>Games in progress</h2>
          <ul class="game-list" data-testid="ongoing">{playing.map((g) => row(g, 'Resume', `turn ${g.turn}`))}</ul>
        </section>
      )}
      <div class="momo" role="img" aria-label="Momo" style={{ backgroundImage: `url(${MOMO})` }} data-testid="momo" />
      {finished.length > 0 && (
        <section>
          <div class="section-head">
            <h2>Finished games</h2>
            <button class={`btn ${asking === 'all' ? 'danger' : 'plain'}`} onClick={() => remove('all', finished.map((g) => g.id))} data-testid="delete-finished">
              {asking === 'all' ? `Delete all ${finished.length}?` : 'Delete all'}
            </button>
          </div>
          <ul class="game-list" data-testid="finished">{finished.map((g) => row(g, 'Open', `${result(g)} · ${g.turn} ${g.turn === 1 ? 'turn' : 'turns'}`))}</ul>
          <p class="dim small">The last {GAMES_KEEP} games are kept, the ones in progress included; older finished ones go first.</p>
        </section>
      )}
    </div>
  );
}
