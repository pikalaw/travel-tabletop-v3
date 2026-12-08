import type { Amount, Filter, PlayerRef } from '../abilities';
import { matches } from '../evaluate';
import { move, shuffleLibrary, zoneOf } from '../state';
import { putOntoBattlefield } from '../zones';
import type { Handler } from './kit';

/**
 * Search your library (and, with `graveyardToo`, your graveyard) for up to `n` cards matching the
 * filter, put them somewhere, then shuffle (701.23). `player`: another player searches their own.
 * `reveal`: the card says "reveal it", so everyone learns what was found; so they do of a card taken
 * from the graveyard, a public zone.
 */
export interface Search { search: Filter; n?: Amount; to: 'hand' | 'battlefield'; tapped?: boolean; graveyardToo?: boolean; reveal?: boolean; player?: PlayerRef }

export const search: Handler<Search> = (e, r) => {
  const { s, v, ctx } = r;
  const p = e.player ? r.players(e.player)[0] : ctx.controller;
  if (!p) return;
  const picked = r.answer('pick');
  if (!picked) {
    const options = [
      ...s.zones[zoneOf(p, 'library')].filter((id) => matches(s, v, s.objects[id]!, { ...e.search, zone: 'library' }, ctx)),
      ...(e.graveyardToo ? s.zones[zoneOf(p, 'graveyard')].filter((id) => matches(s, v, s.objects[id]!, { ...e.search, zone: 'graveyard' }, ctx)) : []),
    ];
    const max = e.n === undefined ? 1 : r.n(e.n);
    const where = e.graveyardToo ? 'Search your library and graveyard' : 'Search your library';
    return r.ask({ kind: 'pick', player: p, from: options, options, min: 0, max, text: options.length ? `${where}: take up to ${max === 1 ? 'one' : max}` : `${where}: nothing matches`, done: 'Take', none: 'Find nothing' });
  }
  for (const id of picked.cards) {
    // Into the hand, what was found stays the searcher's unless revealed or taken from the graveyard;
    // onto the battlefield, everyone sees it.
    const grave = s.objects[id]!.zone === zoneOf(p, 'graveyard');
    if (e.to === 'hand' && !e.reveal && !grave) r.log(`${r.playerName(p)} finds a card`, { by: p, text: `${r.playerName(p)} finds ${r.cardName(id)}` });
    else r.log(`${r.playerName(p)} ${e.to === 'hand' && e.reveal ? 'reveals' : 'finds'} ${r.cardName(id)}${grave ? ' in their graveyard' : ''}`);
    if (e.to === 'hand') move(s, id, zoneOf(p, 'hand')); else putOntoBattlefield(s, id, p, { tapped: !!e.tapped });
  }
  shuffleLibrary(s, p);
};
