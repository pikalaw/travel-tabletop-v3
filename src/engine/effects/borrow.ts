import type { ObjectRef } from '../abilities';
import type { Handler } from './kit';

/** "Koh has all activated and triggered abilities of the last chosen card": the source gains them, until another is chosen. */
export interface BorrowAbilities { borrowAbilities: ObjectRef }

export const borrowAbilities: Handler<BorrowAbilities> = (e, r) => {
  const card = r.objs(e.borrowAbilities)[0];
  const src = r.s.objects[r.ctx.source];
  if (!card || !src || src.zone !== 'battlefield') return;
  src.borrowedCard = card.card;
  r.log(`${r.cardName(src.id)} has the abilities of ${r.cardName(card.id)}`);
};
