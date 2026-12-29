/**
 * The portrait board (PRD, "Board layout"): from the top, the opponent's stats bar, lands strip and
 * battlefield; the centre band (turn line, or the stack row); then the same for the player the board
 * faces, and their hand. Components only lay out the view model; taps go to the game screen.
 */
import { libraryTopSeen } from '../engine/engine';
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { GameState, ObjectId, PlayerId, Target } from '../engine/types';
import { other } from '../engine/types';
import { stillPassing, type PassAhead } from '../host/controller';
import { pressIsLong } from './longpress';
import { Pip } from './Mana';
import { battlefieldRow, blockPairs, castableNow, heaps, imageOf, landsStrip, stackItems, stats, targetRings, turnLine, type Heap, type Permanent, type Pulse } from './model';

/** What the board highlights, and where taps go. */
export interface Marks {
  /** Legal choices for the current question: outlined, and a tap picks them. */
  selectable: Set<Target>;
  selected: Set<Target>;
  /** Legal moves for the player holding the device: castable cards, abilities, attackers. */
  glow: Set<ObjectId>;
  /** Sources the payment will tap, during the confirm step. */
  paying: Set<ObjectId>;
  /** Blocks being declared: blocker → attacker. */
  blocks: Map<ObjectId, ObjectId>;
  /** Cards new in the shown hand since the device last left its player. */
  fresh: Set<ObjectId>;
  /** What the step being played back changed: these pulse, with a label. */
  pulse: Map<Target, Pulse>;
}

export interface BoardHandlers {
  onCard: (id: ObjectId) => void;
  onPlayer: (p: PlayerId) => void;
  onPile: (p: PlayerId, pile: 'graveyard' | 'exile') => void;
  onHandChip: () => void;
  /** In a replay of a finished game: the other player's Hand chip opens their hand as it was (PRD, "Watching a finished game again"). */
  onTheirHand?: (p: PlayerId) => void;
  /** A card dragged out of the hand was dropped: on a target, or elsewhere; on Choose lands, `choosing`. */
  onDrop: (id: ObjectId, at: Target | null, choosing?: boolean) => void;
  /** The sources that would pay for this card from the hand, lit while it is dragged. */
  payingFor: (id: ObjectId) => ObjectId[];
}

/** Claude's side of the chat on the board (M6): its speech bubble, and its name as the way into the chat. */
export interface Speech {
  /** Claude's seat: its name opens the chat, with a dot when a line was missed. */
  p: PlayerId;
  /** The line shown in the bubble, or null for none. */
  text: string | null;
  /** Claude is writing a reply: "…" in the bubble. */
  composing: boolean;
  unread: boolean;
  onChat: () => void;
  /** A tap on the bubble dismisses it. */
  onDismiss: () => void;
}

const COLOR_CLASS = (c: string) => (c === 'C' ? 'C' : c);
/** A player counter's symbol on the stats bar, like life's heart: "★ 3" for experience. */
const COUNTER_SYMBOLS: Record<string, string> = { experience: '★' };

function Rings({ list }: { list: { n: number; controller: PlayerId }[] | undefined }) {
  if (!list?.length) return null;
  return <span class="rings">{list.map((r) => <span key={r.n} class={`ring ${r.controller}`}>◎{r.n}</span>)}</span>;
}

function StatsBar({ s, p, mine, handHidden, marks, rings, h, ahead, speech }: {
  s: GameState; p: PlayerId; mine: boolean; handHidden: boolean; marks: Marks; ahead: PassAhead | undefined;
  rings: ReturnType<typeof targetRings>; h: BoardHandlers; speech?: Speech | undefined;
}) {
  const chat = speech?.p === p ? speech : undefined;
  const st = stats(s, p);
  // What the player the board faces may cast from this pile now (theirs, or the other player's: Hama).
  const by = mine ? p : other(p);
  const graveCast = castableNow(s, p, 'graveyard', by) > 0, exileCast = castableNow(s, p, 'exile', by) > 0;
  const pick = marks.selectable.has(p);
  const pulse = marks.pulse.get(p);
  return (
    <div class={`stats ${pick ? 'pickable' : ''} ${marks.selected.has(p) ? 'picked' : ''}`} data-target={p} data-testid={`stats-${p}`} onClick={() => pick && h.onPlayer(p)}>
      {chat ? (
        <button class={`name chatname ${p}`} onClick={(e) => { e.stopPropagation(); chat.onChat(); }} data-tip={`Chat with ${st.name}.`} data-testid={`chat-${p}`}>
          {st.name} <span class="chat-icon" aria-hidden="true">💬</span>{chat.unread && <span class="unread" data-testid="chat-unread" />}
        </button>
      ) : <span class={`name ${p}`}>{st.name}</span>}
      <span class={`life ${pulse ? `pulse ${pulse.kind}` : ''}`} data-testid={`life-${p}`}>♥ {st.life}{pulse && <span class={`float ${pulse.kind}`} data-testid={`life-pulse-${p}`}>{pulse.label}</span>}</span>
      <button class={`handchip ${mine ? 'mine' : ''}`} data-tip={mine ? 'Hide or show your hand.' : h.onTheirHand ? 'Open this hand as it was then.' : 'Cards in hand. Only its owner sees them.'} onClick={(e) => { if (mine) { e.stopPropagation(); h.onHandChip(); } else if (h.onTheirHand) { e.stopPropagation(); h.onTheirHand(p); } }} data-testid={`hand-${p}`}>
        Hand <b>{st.hand}</b>{mine && handHidden ? ' · hidden' : ''}
      </button>
      {st.counters.map((c) => (
        <span key={c.kind} class="playercounter" data-tip={`${c.kind[0]!.toUpperCase()}${c.kind.slice(1)} counters on this player.`} data-testid={`counters-${p}-${c.kind}`}>
          {COUNTER_SYMBOLS[c.kind] ?? c.kind} {c.n}
        </span>
      ))}
      <Rings list={rings.get(p)} />
      {stillPassing(s, ahead) && <span class="passing" data-testid={`passing-${p}`}>passes {ahead!.until === 'combat' ? 'this combat' : 'this turn'}</span>}
      <span class="icons">
        <span class="ic" data-tip="Cards left in the library.">Lib <b>{st.library}</b></span>
        <button class={`ic ${graveCast ? 'glow' : ''}`} data-tip="Open the graveyard. L counts Lesson cards; it glows, and says cast, when you can cast or play a card from it." onClick={(e) => { e.stopPropagation(); h.onPile(p, 'graveyard'); }} data-testid={`grave-${p}`}>Grave <b>{st.graveyard}</b>{st.lessons ? ` L${st.lessons}` : ''}{graveCast ? <span class="ic-cast"> · cast</span> : null}</button>
        <button class={`ic ${exileCast ? 'glow' : ''}`} data-tip="Open exile. It glows, and says cast, when you can cast or play a card from it." onClick={(e) => { e.stopPropagation(); h.onPile(p, 'exile'); }} data-testid={`exile-${p}`}>Exile <b>{st.exile}</b>{exileCast ? <span class="ic-cast"> · cast</span> : null}</button>
      </span>
    </div>
  );
}

function LandsStrip({ s, p, marks, h, dragging }: { s: GameState; p: PlayerId; marks: Marks; h: BoardHandlers; dragging?: ObjectId[] | null }) {
  const { chips, open, floating } = landsStrip(s, p);
  // While a card is dragged: the lands that would pay it lit, and the open pips a drop zone (PRD, "Choosing lands").
  if (dragging) marks = { ...marks, paying: new Set([...marks.paying, ...dragging]) };
  return (
    <div class={`lands ${dragging ? 'dragging' : ''}`} data-testid={`lands-${p}`}>
      <div class="chips">
        {chips.map((c) => {
          const pick = c.ids.find((id) => marks.selectable.has(id));
          const paying = c.ids.some((id) => marks.paying.has(id));
          return (
            <button key={c.name} class={`chip ${pick ? 'pickable' : ''} ${paying ? 'paying' : ''}`} data-target={pick} data-card={pick ?? c.ids[0]} onClick={() => h.onCard(pick ?? c.ids[0]!)}>
              {c.pips.map((x, i) => <Pip key={i} kinds={x.kinds} off={x.tapped} />)}
              <span>{c.name}{c.ids.length > 1 ? ` ×${c.ids.length}` : ''}</span>
            </button>
          );
        })}
      </div>
      <span class="avail" {...(dragging ? { 'data-target': 'choose-lands', 'data-testid': 'choose-lands' } : {})}>
        {dragging ? 'Choose lands' : open.length ? 'open' : ''}{open.map((kinds, i) => <Pip key={i} kinds={kinds} />)}
        {floating.map((f, i) => <span key={`f${i}`} class={`pip unspent ${f.combat ? 'combat' : ''} ${COLOR_CLASS(f.color)}`} title={f.combat ? 'until end of combat' : 'until the end of this step'} data-testid={f.combat ? 'combat-mana' : 'floating-mana'} />)}
      </span>
    </div>
  );
}

function CardTile({ s, perm, marks, rings, onCard, attackerOf, count = 1, tid = 'perm' }: {
  s: GameState; perm: Permanent; marks: Marks; rings: ReturnType<typeof targetRings>; onCard: (id: ObjectId) => void; attackerOf?: string;
  /** A heap: this many identical cards, drawn as this one with "×N"; a tap acts on this one. */
  count?: number;
  /** The test id's prefix: `perm` on the battlefield, `pile` in a pile sheet, `list` in a prompt. */
  tid?: string;
}) {
  const pick = marks.selectable.has(perm.id);
  const pulse = marks.pulse.get(perm.id);
  const cls = ['card', pulse ? `pulse ${pulse.kind}` : '', perm.tapped ? 'tapped' : '', pick ? 'pickable' : '', marks.selected.has(perm.id) ? 'picked' : '',
    marks.glow.has(perm.id) ? 'glow' : '', marks.paying.has(perm.id) ? 'paying' : '', count > 1 ? 'heap' : ''].filter(Boolean).join(' ');
  return (
    <div class={cls} data-target={perm.id} data-card={perm.id} data-testid={`${tid}-${perm.name}`} onClick={() => onCard(perm.id)}>
      <img src={perm.image} alt={perm.name} draggable={false} />
      {count > 1 && <span class="heap-count" key={count} data-testid="heap-count">×{count}</span>}
      {perm.sick && !perm.attacking && <span class="sick" title="Summoning sick: it can't attack or tap yet">zZ</span>}
      {perm.attacking && <span class="atk">ATK</span>}
      {perm.blocking && <span class="atk blk">BLK</span>}
      {attackerOf && <span class="atk blk">→ {attackerOf}</span>}
      {perm.counters.length > 0 && <span class="counters">{perm.counters.map(([k, n]) => <span key={k}>{k === '+1/+1' ? `+${n}` : `${n} ${k}`}</span>)}</span>}
      {perm.pt && (
        <span class={`pt ${perm.pt.up ? 'up' : ''} ${perm.pt.down ? 'down' : ''}`}>
          {perm.pt.power}/{perm.pt.toughness}{perm.damage > 0 && <span class="dmg"> −{perm.damage}</span>}
        </span>
      )}
      <Rings list={rings.get(perm.id)} />
      {pulse && <span class={`float ${pulse.kind}`} data-testid="pulse">{pulse.label}</span>}
      <span class="sr">{s.setup.players[s.objects[perm.id]!.controller].name}</span>
    </div>
  );
}

/** No marks: a board, sheet or list with nothing picked, glowing or pulsing. */
export const NO_MARKS: Marks = { selectable: new Set(), selected: new Set(), glow: new Set(), paying: new Set(), blocks: new Map(), fresh: new Set(), pulse: new Map() };

/**
 * Cards off the battlefield drawn as the battlefield draws them (PRD, "The pile sheets", "Cards in a
 * prompt"): the same tiles, in heaps; wrapping in a sheet, which has the height, or in a prompt a
 * sideways row with a count at each edge, as a battlefield row. `choosing` dims what can't be picked.
 */
export function CardRow({ s, heaps: tiles, marks, onCard, wrap = false, choosing = false, tid, testid }: {
  s: GameState; heaps: Heap[]; marks: Marks; onCard: (id: ObjectId) => void; wrap?: boolean; choosing?: boolean; tid: string; testid: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const edges = useEdges(ref);
  const scroll = (dir: number) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.8, behavior: 'smooth' });
  const drawn = tiles.map(({ perm, ids }) => <CardTile key={perm.id} s={s} perm={perm} marks={marks} rings={NO_RINGS} onCard={onCard} count={ids.length} tid={tid} />);
  if (wrap) return <div class={`tiles ${choosing ? 'choosing' : ''}`} ref={ref} data-testid={testid}>{drawn}</div>;
  return (
    <div class="fieldbox tilerow">
      <div class={`field cardlist ${choosing ? 'choosing' : ''}`} ref={ref} data-testid={testid}>{drawn}</div>
      {edges.left > 0 && <button class={`edge left ${edges.leftPick ? 'pickable' : ''}`} onClick={() => scroll(-1)}>‹ +{edges.left}</button>}
      {edges.right > 0 && <button class={`edge right ${edges.rightPick ? 'pickable' : ''}`} onClick={() => scroll(1)}>+{edges.right} ›</button>}
    </div>
  );
}

const NO_RINGS: ReturnType<typeof targetRings> = new Map();

/** Cards past the edges of a scrolled row: how many on each side, and whether one of them can be picked. */
interface Edges { left: number; right: number; leftPick: boolean; rightPick: boolean }
const NO_EDGES: Edges = { left: 0, right: 0, leftPick: false, rightPick: false };

/**
 * Counts the cards (or groups) of a row that are mostly out of view, measured after every render,
 * on a scroll, and on a resize.
 */
function useEdges(ref: { current: HTMLDivElement | null }): Edges {
  const [edges, setEdges] = useState(NO_EDGES);
  const measure = useRef<() => void>(() => undefined);
  measure.current = () => {
    const el = ref.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const next = { ...NO_EDGES };
    for (const unit of Array.from(el.children) as HTMLElement[]) {
      const r = unit.getBoundingClientRect();
      const pick = !!unit.querySelector('.pickable') || unit.classList.contains('pickable');
      if (r.left + r.width / 2 < box.left) { next.left++; next.leftPick ||= pick; }
      else if (r.right - r.width / 2 > box.right) { next.right++; next.rightPick ||= pick; }
    }
    setEdges((e) => (e.left === next.left && e.right === next.right && e.leftPick === next.leftPick && e.rightPick === next.rightPick ? e : next));
  };
  useLayoutEffect(() => measure.current());
  useLayoutEffect(() => {
    const el = ref.current;
    const again = () => measure.current();
    el?.addEventListener('scroll', again);
    el?.addEventListener('load', again, true);
    window.addEventListener('resize', again);
    return () => { el?.removeEventListener('scroll', again); el?.removeEventListener('load', again, true); window.removeEventListener('resize', again); };
  }, []);
  return edges;
}

/**
 * A battlefield row (PRD, "Board layout"): cards keep their size, and a crowded row scrolls
 * sideways, with a count at each edge of the cards past it, lit when one of them can be picked.
 */
function Field({ s, p, marks, rings, h }: { s: GameState; p: PlayerId; marks: Marks; rings: ReturnType<typeof targetRings>; h: BoardHandlers }) {
  const row = battlefieldRow(s, p);
  const names = new Map(row.map((x) => [x.id, x.name]));
  // A card the board marks on its own (picked, paid with, pulsing, targeted, blocking or blocked) stays out of heaps.
  const blocked = new Set(marks.blocks.values());
  const apart = (id: ObjectId) => marks.selected.has(id) || marks.paying.has(id) || marks.pulse.has(id) || rings.has(id) || marks.blocks.has(id) || blocked.has(id);
  const look = (id: ObjectId) => `${marks.glow.has(id)} ${marks.selectable.has(id)}`;
  const ref = useRef<HTMLDivElement>(null);
  const edges = useEdges(ref);
  const scroll = (dir: number) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.8, behavior: 'smooth' });
  return (
    <div class="fieldbox">
      <div class="field" ref={ref} data-testid={`field-${p}`}>
        {heaps(s, row, apart, look).map(({ perm, ids }) => {
          const a = marks.blocks.get(perm.id);
          const attackerName = a ? (names.get(a) ?? battlefieldRow(s, other(p)).find((x) => x.id === a)?.name) : undefined;
          const tile = <CardTile key={perm.id} s={s} perm={perm} marks={marks} rings={rings} onCard={h.onCard} count={ids.length} {...(attackerName ? { attackerOf: attackerName } : {})} />;
          if (!perm.attached.length) return tile;
          // Its Auras and Equipment sit to its left, a third of each showing, linked to it.
          return (
            <div key={perm.id} class="group" data-testid={`group-${perm.name}`}>
              {perm.attached.map((x) => (
                <div key={x.id} class={`att-slot ${x.controller}`}>
                  <CardTile s={s} perm={x} marks={marks} rings={rings} onCard={h.onCard} />
                  <span class="link" aria-label={`attached to ${perm.name}`}>🔗</span>
                </div>
              ))}
              {tile}
            </div>
          );
        })}
      </div>
      {edges.left > 0 && <button class={`edge left ${edges.leftPick ? 'pickable' : ''}`} data-testid={`edge-left-${p}`} onClick={() => scroll(-1)}>‹ +{edges.left}</button>}
      {edges.right > 0 && <button class={`edge right ${edges.rightPick ? 'pickable' : ''}`} data-testid={`edge-right-${p}`} onClick={() => scroll(1)}>+{edges.right} ›</button>}
    </div>
  );
}

/** The centre band: a thin turn line, or the stack row with the item that resolves first at the left. */
function Band({ s, lit, marks, h, children }: { s: GameState; lit: boolean; marks: Marks; h: BoardHandlers; children?: ComponentChildren }) {
  const items = stackItems(s);
  if (children) return <div class="band tall">{children}</div>;
  if (!items.length) {
    return (
      <div class={`band thin ${lit ? 'lit' : ''}`} data-target="cast" data-testid="band">
        <span class={`emptyturn ${s.active}`}>{turnLine(s)}</span>
        {lit && <span class="castzone">Cast</span>}
      </div>
    );
  }
  return (
    <div class={`band tall ${lit ? 'lit' : ''}`} data-target="cast" data-testid="band">
      <div class="bandhead"><span class={`turn ${s.active}`}>{turnLine(s, true)}</span>{lit && <span class="castzone">Cast</span>}<span class="stackn">Stack {items.length}</span></div>
      <div class="srow">
        {items.map((it) => {
          const pick = marks.selectable.has(it.id);
          return (
            <div key={it.id} data-card={it.id} class={`sitem ${it.n === 1 ? 'top' : ''} ${pick ? 'pickable' : ''} ${marks.selected.has(it.id) ? 'picked' : ''}`} data-target={it.id} data-testid={`stack-${it.n}`} onClick={() => h.onCard(it.id)}>
              <img src={it.image} alt="" />
              <span class="st">
                {it.n === 1 && <span class="first">resolves first</span>}
                <b>{it.name}</b>
                {it.text && <span class="abil">ability: {it.text.length > 48 ? `${it.text.slice(0, 46)}…` : it.text}</span>}
                <span class={`by ${it.controller}`}>{s.setup.players[it.controller].name}</span>
                {it.targetsGone ? <span class="gone">target gone: does nothing</span> : it.targets && <span>target {it.targets}</span>}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** The hand: a sideways drag scrolls; a drag up or down lifts a card to cast it; a tap opens it. */
function Hand({ s, p, marks, h, onLift }: { s: GameState; p: PlayerId; marks: Marks; h: BoardHandlers; onLift: (lifted: ObjectId | null) => void }) {
  // The pointer's last press in the hand: `down` while pressed, `lifted` once it became a drag.
  const drag = useRef<{ id: ObjectId; x: number; y: number; lifted: boolean; down: boolean } | null>(null);
  const [ghost, setGhost] = useState<{ id: ObjectId; x: number; y: number } | null>(null);
  const down = (id: ObjectId) => (e: PointerEvent) => { drag.current = { id, x: e.clientX, y: e.clientY, lifted: false, down: true }; };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d?.down || pressIsLong()) return; // a long press shows the card instead
    if (!d.lifted && Math.abs(e.clientY - d.y) > 14 && Math.abs(e.clientY - d.y) > Math.abs(e.clientX - d.x)) {
      d.lifted = true;
      (e.target as Element).setPointerCapture?.(e.pointerId);
      onLift(d.id);
    }
    if (d.lifted) setGhost({ id: d.id, x: e.clientX, y: e.clientY });
  };
  const up = (e: PointerEvent) => {
    const d = drag.current;
    if (!d?.down) return;
    d.down = false;
    if (pressIsLong()) { if (d.lifted) { setGhost(null); onLift(null); } d.lifted = true; return; } // not a tap, not a drop
    if (!d.lifted) return; // a tap: handled on its click (below)
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-target]');
    const t = el?.getAttribute('data-target');
    setGhost(null);
    onLift(null);
    h.onDrop(d.id, t && t !== 'cast' && t !== 'choose-lands' ? t : null, t === 'choose-lands');
  };
  // A tap opens the card on its click, not on pointerup: opened earlier, the full view would be under
  // the finger when the browser delivers the tap's click, which would then close it or press Cast.
  const tap = (id: ObjectId) => (e: MouseEvent) => {
    const d = drag.current;
    if (d && d.id === id && !d.lifted && Math.abs(e.clientX - d.x) < 8) h.onCard(id);
  };
  const cancel = () => { if (drag.current?.lifted) { setGhost(null); onLift(null); } drag.current = null; };
  // "You may look at the top card of your library any time" (Hakoda): it sits at the end of the hand, marked, only while the hand shows.
  const top = libraryTopSeen(s, p);
  const ids = [...s.zones[`${p}.hand`], ...(top ? [top] : [])];
  // Cards overlap just enough to fit the hand's width, keeping at least 34 px of each in view.
  const row = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState({ width: window.innerWidth, card: 80 });
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return undefined;
    const measure = () => {
      const card = el.querySelector<HTMLElement>('.card')?.offsetWidth ?? 80;
      setFit((f) => (f.width === el.clientWidth && f.card === card ? f : { width: el.clientWidth, card }));
    };
    measure();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  const overlap = ids.length > 1 ? Math.min(fit.card - 34, Math.max(4, (ids.length * fit.card - (fit.width - 20)) / (ids.length - 1))) : 0;
  return (
    <div class={`hand ${p}`} data-testid="hand" ref={row} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}>
      {ids.map((id) => {
        const pick = marks.selectable.has(id);
        const cls = ['card', marks.fresh.has(id) ? 'fresh' : '', marks.glow.has(id) ? 'can' : 'no', pick ? 'pickable' : '', marks.selected.has(id) ? 'picked' : '', ghost?.id === id ? 'lifting' : ''].filter(Boolean).join(' ');
        return (
          <div key={id} class={cls} style={{ marginLeft: `${-overlap}px` }} data-card={id} data-testid={`handcard-${s.setup.cards[s.objects[id]!.card]!.name}`} onPointerDown={down(id)} onClick={tap(id)}>
            <img src={imageOf(s, id)} alt={s.setup.cards[s.objects[id]!.card]!.name} draggable={false} />
            {marks.fresh.has(id) && <span class="new-tab">NEW</span>}
            {id === top && <span class="new-tab top-tab" data-testid="library-top">TOP</span>}
          </div>
        );
      })}
      {/* A playback shows an earlier step, where a card being dragged now may not exist yet. */}
      {ghost && s.objects[ghost.id] && <img class="drag-ghost" src={imageOf(s, ghost.id)} style={{ left: `${ghost.x - 40}px`, top: `${ghost.y - 112}px` }} alt="" />}
    </div>
  );
}

type Pair = readonly [ObjectId, ObjectId];

/**
 * Lines between cards on the laid-out board, from the first card of each pair to the second, from
 * the edge facing it. Measured from the cards' positions, and again whenever the layout moves:
 * images loading, the board's flip animation, a resize, or a row scrolled sideways.
 */
function Lines({ pairs, root, cls, testid, head }: { pairs: readonly Pair[]; root: { current: HTMLDivElement | null }; cls: string; testid: string; head?: boolean }) {
  const [lines, setLines] = useState<{ x1: number; y1: number; x2: number; y2: number }[]>([]);
  const key = pairs.map((p) => p.join('>')).join();
  const measure = useRef<() => void>(() => undefined);
  measure.current = () => {
    const el = root.current;
    if (!el || !pairs.length) { setLines((l) => (l.length ? [] : l)); return; }
    const box = el.getBoundingClientRect();
    const at = (id: string) => el.querySelector(`[data-target="${id}"]`)?.getBoundingClientRect();
    setLines(pairs.flatMap(([from, to]) => {
      const a = at(from), b = at(to);
      if (!a || !b) return [];
      const down = b.top > a.bottom;
      const inset = head ? Math.min(12, b.height / 2) : 0;
      return [{ x1: a.left + a.width / 2 - box.left, y1: (down ? a.bottom : a.top) - box.top, x2: b.left + b.width / 2 - box.left, y2: (down ? b.top + inset : b.bottom - inset) - box.top }];
    }));
  };
  useLayoutEffect(() => measure.current(), [key]);
  useLayoutEffect(() => {
    const el = root.current;
    const again = () => measure.current();
    el?.addEventListener('load', again, true);
    el?.addEventListener('animationend', again);
    el?.addEventListener('scroll', again, true);
    window.addEventListener('resize', again);
    return () => { el?.removeEventListener('load', again, true); el?.removeEventListener('animationend', again); el?.removeEventListener('scroll', again, true); window.removeEventListener('resize', again); };
  }, []);
  if (!lines.length) return null;
  return (
    <svg class={cls} data-testid={testid}>
      {head && <defs><marker id="head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" /></marker></defs>}
      {lines.map((l, i) => <line key={i} {...l} {...(head ? { 'marker-end': 'url(#head)' } : {})} />)}
    </svg>
  );
}

/**
 * One arrow at a time (PRD, "Showing targets"): from a stack item to each of its targets, for the
 * top item by default or the item last tapped.
 */
function Arrows({ s, from, root }: { s: GameState; from: ObjectId | null; root: { current: HTMLDivElement | null } }) {
  const item = from && s.zones.stack.includes(from) ? from : s.zones.stack[s.zones.stack.length - 1];
  const pairs = item ? (s.objects[item]!.targets ?? []).flat().map((t) => [item, t] as const) : [];
  return item ? <Lines pairs={pairs} root={root} cls={`arrow ${s.objects[item]!.controller}`} testid="arrow" head /> : null;
}

/**
 * Block lines (PRD, "Showing blocks"): each blocker joined to the attacker it blocks, in the blocking
 * player's colour, while blocks are being declared and from then until combat damage is played back.
 */
function BlockLines({ s, marks, root }: { s: GameState; marks: Marks; root: { current: HTMLDivElement | null } }) {
  const pairs = blockPairs(s, marks.blocks);
  // Dividing damage: bring the attacker and its blockers into view in their rows, so the lines show.
  const dividing = s.decision?.kind === 'damage' ? s.decision.attacker : null;
  useLayoutEffect(() => {
    if (!dividing) return;
    for (const id of [...pairs.map(([b]) => b), dividing]) root.current?.querySelector(`[data-target="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [dividing]);
  const blocker = pairs[0] && s.objects[pairs[0][0]];
  return blocker ? <Lines pairs={pairs} root={root} cls={`block-lines ${blocker.controller}`} testid="block-lines" /> : null;
}

export function Board({ s, ahead, bottom, handShown, handFolded, marks, h: handlers, band, sideTop, side, speech }: {
  s: GameState; ahead: Partial<Record<PlayerId, PassAhead>>; bottom: PlayerId; handShown: boolean; handFolded: boolean; marks: Marks; h: BoardHandlers;
  /** Against Claude: its speech bubble and the way into the chat (M6). */
  speech?: Speech;
  /** Replaces the band's contents (ordering triggers). */
  band?: ComponentChildren;
  /** Landscape: the top of the side column, above the band (the log and the chat box). */
  sideTop?: ComponentChildren;
  /** Landscape: the rest of the side column under the band (the prompt, the footer): the band sits
   *  just above them, so a playback step's buttons and the stack are near the thumb. */
  side?: ComponentChildren;
}) {
  const top = other(bottom);
  const rings = targetRings(s);
  const [lifted, setLifted] = useState<ObjectId | null>(null);
  const [arrowFrom, setArrowFrom] = useState<ObjectId | null>(null);
  const root = useRef<HTMLDivElement>(null);
  // Tapping a stack item also points the arrow at its targets.
  const h: BoardHandlers = { ...handlers, onCard: (id) => { if (s.zones.stack.includes(id)) setArrowFrom(id); handlers.onCard(id); } };
  const opp = (
    <div class={`half opp ${top}`}>
      <StatsBar s={s} p={top} mine={false} handHidden marks={marks} rings={rings} h={h} ahead={ahead[top]} speech={speech} />
      <LandsStrip s={s} p={top} marks={marks} h={h} />
      <Field s={s} p={top} marks={marks} rings={rings} h={h} />
      {speech?.p === top && (speech.text || speech.composing) && (
        <button class={`speech ${top}`} onClick={speech.composing ? speech.onChat : speech.onDismiss} data-testid="speech">
          {speech.composing ? <span class="dots">…</span> : speech.text}
        </button>
      )}
    </div>
  );
  // While a castable card is dragged, the lands that would pay it (none for a land, or a card that can't be cast).
  const paying = lifted ? h.payingFor(lifted) : [];
  const bandEl = <Band s={s} lit={!!lifted} marks={marks} h={h}>{band}</Band>;
  const me = (
    <div class={`half me ${bottom}`}>
      <Field s={s} p={bottom} marks={marks} rings={rings} h={h} />
      <LandsStrip s={s} p={bottom} marks={marks} h={h} dragging={paying.length ? paying : null} />
      <StatsBar s={s} p={bottom} mine handHidden={!handShown || handFolded} marks={marks} rings={rings} h={h} ahead={ahead[bottom]} speech={speech} />
    </div>
  );
  // The hand folds away while hidden, and while empty, so an empty hand leaves no empty row (PRD, Board layout).
  const empty = s.zones[`${bottom}.hand`].length === 0 && !libraryTopSeen(s, bottom);
  const hand = handShown && !handFolded && !empty ? <Hand s={s} p={bottom} marks={marks} h={h} onLift={setLifted} /> : <div class={`hand folded ${bottom}`} data-testid="hand-folded" />;
  // Landscape: the two halves and the hand on the left; the band and the rest of the side column on the right.
  if (side) {
    return (
      <div class={`board landscape facing-${bottom}`} ref={root}>
        <div class="main" key={bottom}>{opp}{me}{hand}</div>
        <div class="side">{sideTop}{bandEl}{side}</div>
        <Arrows s={s} from={arrowFrom} root={root} />
        <BlockLines s={s} marks={marks} root={root} />
      </div>
    );
  }
  return (
    <div class={`board facing-${bottom}`} key={bottom} ref={root}>
      {opp}{bandEl}{me}{hand}
      <Arrows s={s} from={arrowFrom} root={root} />
      <BlockLines s={s} marks={marks} root={root} />
    </div>
  );
}
