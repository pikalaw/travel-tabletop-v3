/** Bottom sheets (piles, log, menu) and the card list prompts and piles share. */
import type { ComponentChildren } from 'preact';
import { cardLinks, whyNot } from '../engine/engine';
import type { GameState, ObjectId, PlayerId } from '../engine/types';
import { imageOf, linkLines, nameOf } from './model';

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

/** A row of cards: selectable ones can be tapped to pick; with `onOpen`, a tap opens the card instead. */
export function CardList({ s, ids, selectable, selected, onPick, onOpen }: {
  s: GameState; ids: ObjectId[]; selectable: Set<ObjectId>; selected: Set<ObjectId>;
  onPick: (id: ObjectId) => void; onOpen?: (id: ObjectId) => void;
}) {
  return (
    <div class="cardlist">
      {ids.map((id) => (
        <button key={id} data-card={id} class={`card ${selectable.has(id) ? 'pickable' : onOpen ? '' : 'no'} ${selected.has(id) ? 'picked' : ''}`}
          onClick={() => (onOpen ? onOpen(id) : selectable.has(id) && onPick(id))} data-testid={`list-${nameOf(s, id)}`}>
          <img src={imageOf(s, id)} alt={nameOf(s, id)} />
        </button>
      ))}
    </div>
  );
}

/**
 * A graveyard or exile, newest first, each card large enough to read with the lines that say how it
 * is still part of the game (PRD, "The pile sheets"); for `actor`, who may act now, a Cast (or Play)
 * button on each card they may cast from here, greyed with the reason when it can't be cast now.
 */
export function PileList({ s, ids, actor, onOpen, onCast }: {
  s: GameState; ids: ObjectId[]; actor: PlayerId | null; onOpen: (id: ObjectId) => void; onCast: (id: ObjectId, land: boolean) => void;
}) {
  return (
    <div class="pile-list">
      {ids.map((id) => {
        const land = s.setup.cards[s.objects[id]!.card]!.types.includes('Land');
        const mine = actor !== null && cardLinks(s, id).some((l) => l.kind === 'castable' && l.player === actor);
        const why = mine ? whyNot(s, actor, land ? { kind: 'play', object: id } : { kind: 'cast', object: id }) : null;
        return (
          <div key={id} class="pile-entry" data-testid={`pile-${nameOf(s, id)}`}>
            <button class="pile-card" onClick={() => onOpen(id)} aria-label={`Open ${nameOf(s, id)}`}><img src={imageOf(s, id)} alt={nameOf(s, id)} /></button>
            {linkLines(s, id).map((line) => <p key={line} class="pile-link" data-testid="pile-link">{line}</p>)}
            {mine && (
              <button class={`btn ${why ? 'off' : 'primary'}`} disabled={!!why} onClick={() => onCast(id, land)} data-testid={`pile-cast-${nameOf(s, id)}`}>
                {land ? 'Play' : 'Cast'}{why && <span class="why">{why}</span>}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
