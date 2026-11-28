import type { ObjectRef } from '../abilities';
import type { Handler } from './kit';

/**
 * "Koh has all activated and triggered abilities of the last chosen card": a layer-6 effect on the
 * source granting that card's abilities, replacing the one from the card chosen before.
 */
export interface BorrowAbilities { borrowAbilities: ObjectRef }

export const borrowAbilities: Handler<BorrowAbilities> = (e, r) => {
  const card = r.objs(e.borrowAbilities)[0];
  const src = r.s.objects[r.ctx.source];
  if (!card || !src || src.zone !== 'battlefield') return;
  r.s.effects = r.s.effects.filter((x) => !(x.source === src.id && x.effect.grantsOf));
  r.addEffect({ grantsOf: card.card }, [src.id], 'permanent');
  r.log(`${r.cardName(src.id)} has the abilities of ${r.cardName(card.id)}`);
};
