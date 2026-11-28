import type { Filter } from '../abilities';
import { matches } from '../evaluate';
import { shuffleLibrary, zoneOf } from '../state';
import { putOntoBattlefield } from '../zones';
import type { Handler } from './kit';

/**
 * "Reveal cards from the top of your library until you reveal a Shrine card. You may put that card
 * onto the battlefield. Then shuffle" (Hei Bai). The revealed cards stay in the library, shuffled.
 */
export interface RevealUntil { revealUntil: Filter; text: string }

export const revealUntil: Handler<RevealUntil> = (e, r) => {
  const { s, v, ctx } = r;
  const p = ctx.controller;
  const lib = s.zones[zoneOf(p, 'library')];
  // The top is the end of the array.
  const at = [...lib].reverse().findIndex((id) => matches(s, v, s.objects[id]!, { ...e.revealUntil, zone: 'library' }, ctx));
  const found = at < 0 ? undefined : lib[lib.length - 1 - at];
  if (!found) {
    r.log(`${r.playerName(p)} reveals their library: no ${e.text}`);
    shuffleLibrary(s, p);
    return;
  }
  const yes = r.agreed();
  if (yes === undefined) {
    r.log(`${r.playerName(p)} reveals ${at + 1} card${at ? 's' : ''}, finding ${r.cardName(found)}`);
    return r.ask({ kind: 'may', player: p, text: `put ${r.cardName(found)} onto the battlefield` });
  }
  if (yes) putOntoBattlefield(s, found, p);
  shuffleLibrary(s, p);
};
