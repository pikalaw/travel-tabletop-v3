/** Bottom sheets (piles, log, menu), and the cards prompts and pile sheets list. */
import type { ComponentChildren } from 'preact';
import type { GameState, ObjectId, PlayerId } from '../engine/types';
import { CardRow, NO_MARKS } from './Board';
import { cardHeaps, cardTile, castableBy } from './model';

/** A bottom sheet; `tall` takes nearly the whole screen (the pile sheets, to read the cards). */
export function Sheet({ title, onClose, children, tall = false }: { title: string; onClose: () => void; children: ComponentChildren; tall?: boolean }) {
  return (
    <div class={`sheet ${tall ? 'tall' : ''}`} onClick={onClose}>
      <div class="sheet-inner" onClick={(e) => e.stopPropagation()}>
        <header><b>{title}</b><button class="btn" onClick={onClose} data-testid="close-sheet">Close</button></header>
        <div class="sheet-body">{children}</div>
      </div>
    </div>
  );
}

/**
 * The cards a prompt lists (PRD, "Cards in a prompt"): battlefield tiles in a sideways row, identical
 * ones in heaps unless their order matters (`ordered`, a scry or a surveil). A tap picks or unpicks a
 * card that can be picked; on any other it says why (`onWhy`). A long press opens it (longpress.ts).
 */
export function CardList({ s, ids, selectable, selected, onPick, onWhy, ordered = false }: {
  s: GameState; ids: ObjectId[]; selectable: Set<ObjectId>; selected: Set<ObjectId>;
  onPick: (id: ObjectId) => void; onWhy: (id: ObjectId) => void; ordered?: boolean;
}) {
  // A picked card leaves its heap, as on the battlefield, so a tap on the heap picks the next copy.
  const tiles = ordered ? ids.map((id) => ({ perm: cardTile(s, id), ids: [id] })) : cardHeaps(s, ids, (id) => selected.has(id), (id) => String(selectable.has(id)));
  return <CardRow s={s} heaps={tiles} marks={{ ...NO_MARKS, selectable, selected }} onCard={(id) => (selectable.has(id) ? onPick(id) : onWhy(id))} choosing={selectable.size > 0} tid="list" testid="card-list" />;
}

/**
 * A graveyard or exile, newest first (PRD, "The pile sheets"): battlefield tiles, wrapping, in heaps.
 * A card `actor` may cast or play from here now glows; a tap says how to read or cast it (`onTap`),
 * and a long press opens it, with its links and Cast.
 */
export function PileList({ s, ids, actor, onTap }: { s: GameState; ids: ObjectId[]; actor: PlayerId | null; onTap: (id: ObjectId) => void }) {
  const glow = new Set(ids.filter((id) => castableBy(s, id, actor)));
  return <CardRow s={s} heaps={cardHeaps(s, ids, () => false, (id) => String(glow.has(id)))} marks={{ ...NO_MARKS, glow }} onCard={onTap} wrap tid="pile" testid="pile-list" />;
}
