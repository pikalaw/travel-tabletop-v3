/**
 * How a card off the battlefield is still part of the game (v3.5, the pile sheets): a player may cast
 * it from where it is (airbending, Hama, flashback, "you may play that card this turn"), a permanent
 * holds it (exiled with Koh or Nyla), or it comes back later (exiled until the next end step). One
 * function over facts the engine already keeps (permissions, `exiledWith`, delayed returns), so a
 * future card only sets one of those facts. Public facts only: all of these are said out loud.
 */
import { permissionsFor } from './permissions';
import { manaValue } from './mana';
import { spellOf, zoneOf } from './state';
import type { GameState, ManaSymbol, ObjectId, Permission, PlayerId } from './types';

export type CardLink =
  /** `player` may cast it (or play it) from where it is: for `cost`, now or under `when`. */
  | { kind: 'castable'; player: PlayerId; cost: string; why: string; when?: string; now: boolean }
  /** Exiled with this permanent, which uses it or can return it. */
  | { kind: 'held'; by: ObjectId }
  /** It returns to the battlefield on its own, `when`. */
  | { kind: 'returning'; when: string };

const symbol = (m: ManaSymbol): string => {
  switch (m.kind) {
    case 'generic': return `{${m.amount}}`;
    case 'color': return `{${m.color}}`;
    case 'hybrid': return `{${m.colors.join('/')}}`;
    case 'colorless': return '{C}';
    case 'x': return '{X}';
  }
};

/** A permission's cost in words: its own ("{2}", "free", "waterbend {3}"), or the card's mana cost. */
function costWords(s: GameState, id: ObjectId, x: Permission): string {
  const printed = s.setup.cards[s.objects[id]!.card]!.manaCost;
  if (x.cost === 'free') return 'free';
  if (x.cost === 'waterbendManaValue') return `waterbend {${manaValue(printed)}}`;
  return x.cost ?? (printed.map(symbol).join('') || '{0}');
}

/** When a permission holds, if not always: "this turn", "during Claude's turns", "while Claude controls Hama". */
function whenWords(s: GameState, x: Permission): string | undefined {
  const parts = [
    x.untilTurn !== undefined ? 'this turn' : '',
    x.yourTurnOnly ? `during ${s.setup.players[x.player].name}'s turns` : '',
    x.whileControls && s.objects[x.whileControls] ? `while ${s.setup.players[x.player].name} controls ${s.setup.cards[s.objects[x.whileControls]!.card]!.name}` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(', ') : undefined;
}

/** Every permission a player has for this card, now or later this game (a turn-only one shows on the other turn too). */
function permissionsAnyTime(s: GameState, p: PlayerId, id: ObjectId): Permission[] {
  const o = s.objects[id]!;
  const given = (o.permissions ?? []).filter((x) => x.player === p && (!x.untilTurn || s.turn <= x.untilTurn)
    && (!x.whileControls || (s.objects[x.whileControls]?.zone === 'battlefield' && s.objects[x.whileControls]!.controller === p)));
  const flashback = spellOf(s, id)?.flashback;
  return flashback && o.zone === zoneOf(p, 'graveyard') ? [...given, { player: p, cost: flashback, exileAfter: true }] : given;
}

/** The links of a card in a graveyard or exile, for the pile sheets and Claude's board text. */
export function cardLinks(s: GameState, id: ObjectId): CardLink[] {
  const o = s.objects[id];
  if (!o || !(o.zone.endsWith('.exile') || o.zone.endsWith('.graveyard'))) return [];
  const out: CardLink[] = [];
  for (const p of ['p1', 'p2'] as const) {
    const now = permissionsFor(s, p, id);
    for (const x of permissionsAnyTime(s, p, id)) {
      const when = whenWords(s, x);
      out.push({ kind: 'castable', player: p, cost: costWords(s, id, x), why: x.why ?? (x.exileAfter ? 'flashback' : 'may be cast from here'), ...(when ? { when } : {}), now: now.some((y) => y.cost === x.cost && y.exileAfter === x.exileAfter) });
    }
  }
  const holder = o.exiledWith && s.objects[o.exiledWith];
  if (holder && holder.zone === 'battlefield') out.push({ kind: 'held', by: holder.id });
  for (const d of s.delayed) {
    if (d.done) continue;
    const back = d.ability.effects.some((e) => 'returnToBattlefield' in e && (e as { returnToBattlefield: { ids?: ObjectId[] } }).returnToBattlefield.ids?.includes(id));
    if (back) out.push({ kind: 'returning', when: d.ability.text.split(',')[0]!.replace(/^At/, 'at') });
  }
  return out;
}
