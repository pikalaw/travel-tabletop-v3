/**
 * Permissions to play a card from somewhere other than its owner's hand (601.2a, 305.1): one rule
 * for flashback, airbending, "you may play that card this turn", Hama's and Ozai's exiled cards,
 * Lost in Memories' granted flashback and Hakoda's top of the library.
 *
 * A permission given to one card by an effect is kept on the card, and ends when the card changes
 * zones (400.7: it becomes a new object). A permission a rule or a static ability gives (printed
 * flashback, Hakoda) is found here as it applies.
 */
import { view } from './characteristics';
import { staticsInForce } from './costs';
import { matches } from './evaluate';
import { manaValue } from './mana';
import { obj, spellOf, zoneOf } from './state';
import type { GameObject, GameState, ObjectId, Permission, PlayerId } from './types';

/** The permissions `p` has to play this card now, from where it is. */
export function permissionsFor(s: GameState, p: PlayerId, id: ObjectId): Permission[] {
  const o = s.objects[id];
  if (!o || o.zone === 'battlefield' || o.zone === 'stack' || o.zone.endsWith('.hand')) return [];
  const out = (o.permissions ?? []).filter((x) => holdsNow(s, p, x));
  // 702.34a: flashback, printed.
  const flashback = spellOf(s, id)?.flashback;
  if (flashback && o.zone === zoneOf(p, 'graveyard')) out.push({ player: p, cost: flashback, exileAfter: true });
  // "You may cast Ally spells from the top of your library" (Hakoda).
  const lib = s.zones[zoneOf(p, 'library')];
  if (lib[lib.length - 1] === id && staticsInForce(s, p).some(({ effect, source }) =>
    !!effect.castFromLibraryTop && matches(s, view(s), o, { ...effect.castFromLibraryTop, zone: 'library' }, { controller: p, source }))) out.push({ player: p });
  return out;
}

function holdsNow(s: GameState, p: PlayerId, x: Permission): boolean {
  if (x.player !== p) return false;
  if (x.yourTurnOnly && s.active !== p) return false;
  if (x.untilTurn !== undefined && s.turn > x.untilTurn) return false;
  if (x.whileControls && (s.objects[x.whileControls]?.zone !== 'battlefield' || s.objects[x.whileControls]!.controller !== p)) return false;
  return true;
}

/** The permission a cast or a land play from here uses: the first that allows it. Lands need one that lets them be played. */
export function permissionToPlay(s: GameState, p: PlayerId, id: ObjectId, land: boolean): Permission | undefined {
  return permissionsFor(s, p, id).find((x) => !land || x.lands);
}

/** Gives a card a permission (it lasts while the card stays where it is). */
export function permit(o: GameObject, x: Permission): void {
  o.permissions = [...(o.permissions ?? []), x];
}

/** Playing one card of a "play one of those cards" group ends the others' permissions. */
export function usedPermission(s: GameState, x: Permission | undefined): void {
  if (!x?.group) return;
  for (const o of Object.values(s.objects)) if (o.permissions) o.permissions = o.permissions.filter((y) => y.group !== x.group);
}

/** Whether a card in exile can be used by its owner now (the board marks the exile pile). */
export const usableFromExile = (s: GameState, id: ObjectId) => permissionsFor(s, obj(s, id).owner, id).length > 0;

/** The cost a permission gives instead of the mana cost, in words ("{2}", "free", "waterbend {3}"), or undefined for the mana cost. */
export function insteadCost(s: GameState, p: PlayerId, id: ObjectId): string | undefined {
  const c = permissionToPlay(s, p, id, false)?.cost;
  if (c === 'waterbendManaValue') return `waterbend {${manaValue(s.setup.cards[obj(s, id).card]!.manaCost)}}`;
  return c;
}
