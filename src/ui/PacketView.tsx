/**
 * A packet's cards in the full view, from the setup screen (long-press a packet): each different
 * card once, with how many copies the packet has; swipe sideways through them, down to close.
 */
import { useState } from 'preact/hooks';
import { pool } from '../cards/pool';
import type { Packet } from '../cards/types';
import { cardImage } from './model';
import { useSwipe } from './swipe';

/** The packet's different cards in its own order, with their counts. */
export function packetCards(p: Packet): { id: string; count: number }[] {
  const out: { id: string; count: number }[] = [];
  for (const id of p.cards) {
    const seen = out.find((c) => c.id === id);
    if (seen) seen.count++; else out.push({ id, count: 1 });
  }
  return out;
}

export function PacketView({ packet, onClose }: { packet: Packet; onClose: () => void }) {
  const cards = packetCards(packet);
  const [i, setI] = useState(0);
  const step = (d: 1 | -1) => setI((k) => Math.min(cards.length - 1, Math.max(0, k + d)));
  const swipe = useSwipe({ down: onClose, side: step });
  const { id, count } = cards[i]!;
  const c = pool.cards[id]!;
  const rulings = pool.rulings[c.oracleId] ?? [];
  return (
    <div class="sheet full" data-testid="packet-view" onClick={onClose}>
      <div class="full-inner" onClick={(e) => e.stopPropagation()}>
        <img class="full-img" src={cardImage(id)} alt={c.name} draggable={false} data-testid="full-img" {...swipe} />
        <div class="thumbs packet-thumbs" data-testid="thumbs">
          {cards.map((x, k) => <img key={x.id} class={`thumb ${k === i ? 'on' : ''}`} src={cardImage(x.id)} alt={pool.cards[x.id]!.name} onClick={() => setI(k)} />)}
        </div>
        <p class="dim nav-hint">{packet.name.replace(/^Avatar (BB|JS): /, '')} · card {i + 1} of {cards.length} · swipe sideways for the {i > 0 ? 'previous or ' : ''}next</p>
        <div class="full-text">
          <h2>{count > 1 ? `${count} × ` : ''}{c.name} <span class="dim">{c.manaCost}</span></h2>
          <p class="dim">{c.typeLine}{c.power !== undefined ? ` · ${c.power}/${c.toughness}` : ''}</p>
          <p class="oracle">{c.oracleText}</p>
          {rulings.length > 0 && (
            <details class="rulings">
              <summary>Rulings ({rulings.length})</summary>
              {rulings.map((r, k) => <p key={k}><span class="dim">{r.date}</span> {r.text}</p>)}
            </details>
          )}
          <button class="btn close" onClick={onClose} data-testid="close-view">Close</button>
        </div>
      </div>
    </div>
  );
}
