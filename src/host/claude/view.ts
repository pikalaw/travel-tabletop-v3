/**
 * Claude's view of the game (v3.5 implementation plan, M1 task 1): the game state as the compact
 * board text one seat may see. Only public facts and the seat's own hand: the other hand and both
 * libraries appear as counts, never their cards or their order. Deterministic, so the same state
 * always gives the same text (the prompt cache depends on it).
 *
 * Cards are named with their object id in brackets ("Iguana Parrot [o12]"), the handle Claude's
 * answers use; their rules text lives in the card reference, not here.
 */
import { cardLinks, characteristics, knownBottom, knownTop, summoningSick } from '../../engine/engine';
import type { Color, GameObject, GameState, ManaSymbol, ObjectId, PlayerId, Step, Target } from '../../engine/types';
import { other } from '../../engine/types';
import type { ChatLine } from './seat';

const STEPS: Record<Step, string> = {
  untap: 'untap', upkeep: 'upkeep', draw: 'draw', main1: 'first main phase', beginCombat: 'beginning of combat',
  attackers: 'declare attackers', blockers: 'declare blockers', firstStrikeDamage: 'first-strike damage',
  damage: 'combat damage', endCombat: 'end of combat', main2: 'second main phase', end: 'end step', cleanup: 'cleanup',
};

const name = (s: GameState, p: PlayerId) => s.setup.players[p].name;

/** "{1}{R}", from parsed symbols. */
export function costText(cost: readonly ManaSymbol[]): string {
  return cost.map((m) => {
    switch (m.kind) {
      case 'generic': return `{${m.amount}}`;
      case 'color': return `{${m.color}}`;
      case 'hybrid': return `{${m.colors.join('/')}}`;
      case 'colorless': return '{C}';
      case 'x': return '{X}';
    }
  }).join('');
}

/** A card by name and id: "Iguana Parrot [o12]". */
export function cardRef(s: GameState, id: ObjectId): string {
  const o = s.objects[id];
  return o ? `${characteristics(s, o).name} [${id}]` : `[${id}]`;
}

/** A target in words: a card, or "you" / the other player's name. */
export function targetRef(s: GameState, me: PlayerId, t: Target): string {
  if (t === 'p1' || t === 'p2') return t === me ? 'you' : name(s, t);
  // A card that left play is a new object (400.7): the target is gone, and the spell will do nothing to it.
  return s.objects[t] ? cardRef(s, t) : `a card that has left play [${t}], no longer a legal target`;
}

/** One permanent: name and id, then what a player sees on the table. */
function permanent(s: GameState, me: PlayerId, o: GameObject): string {
  const c = characteristics(s, o);
  const bits: string[] = [];
  if (c.types.includes('Creature')) bits.push(`${c.power}/${c.toughness}`);
  const kws = c.keywords.filter((k) => k !== 'Basic');
  if (kws.length) bits.push(kws.join(', ').toLowerCase());
  const counters = Object.entries(o.counters).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k} counter${n > 1 ? 's' : ''}`);
  bits.push(...counters);
  if (o.damage > 0) bits.push(`${o.damage} damage marked`);
  if (o.tapped) bits.push('tapped');
  if (c.types.includes('Creature') && summoningSick(s, o)) bits.push('summoning sick');
  if (o.attacking !== undefined) bits.push(`attacking ${o.attacking === me ? 'you' : name(s, o.attacking)}`);
  if (o.blocking?.length) bits.push(`blocking ${o.blocking.map((b) => cardRef(s, b)).join(', ')}`);
  if (o.attachedTo) bits.push(`attached to ${cardRef(s, o.attachedTo)}`);
  if (o.chosenColor) bits.push(`chose ${o.chosenColor}`);
  if (o.controller !== o.owner) bits.push(`owned by ${o.owner === me ? 'you' : name(s, o.owner)}`);
  return `${c.name} [${o.id}]${bits.length ? ` (${bits.join('; ')})` : ''}`;
}

const pool = (s: GameState, p: PlayerId): string => {
  const ps = s.players[p];
  const all = (['W', 'U', 'B', 'R', 'G', 'C'] as (Color | 'C')[]).flatMap((k) => Array<string>(ps.pool[k] + ps.combatPool[k]).fill(`{${k}}`));
  return all.join('');
};

/** One player's side of the table; the seat's own hand only when it's the seat's. */
function side(s: GameState, me: PlayerId, p: PlayerId): string[] {
  const ps = s.players[p];
  const mine = p === me;
  const head = `${mine ? `You (${name(s, p)})` : name(s, p)}: ${ps.life} life · hand ${s.zones[`${p}.hand`].length} · library ${s.zones[`${p}.library`].length}`;
  const extras = [
    Object.entries(ps.counters).filter(([, n]) => n > 0).map(([k, n]) => `${n} ${k} counter${n > 1 ? 's' : ''}`).join(', '),
    pool(s, p) ? `mana pool ${pool(s, p)}` : '',
    s.active === p ? `lands played this turn ${ps.landsPlayed}` : '',
  ].filter(Boolean);
  const lines = [extras.length ? `${head} · ${extras.join(' · ')}` : head];
  if (mine) {
    const hand = s.zones[`${p}.hand`].map((id) => {
      const o = s.objects[id]!;
      const printed = s.setup.cards[o.card]!;
      return `${cardRef(s, id)} ${costText(printed.manaCost)}`.trim();
    });
    lines.push(`  Hand: ${hand.length ? hand.join(' · ') : 'empty'}`);
    // What the seat has seen of its own library's order (a scry, a look at the top, a mulligan).
    const top = knownTop(s, p), bottom = knownBottom(s, p);
    if (top.length || bottom.length) {
      lines.push(`  Library, known: ${[top.length ? `on top, top first: ${top.map((id) => cardRef(s, id)).join(' · ')}` : '', bottom.length ? `at the bottom, bottom first: ${bottom.map((id) => cardRef(s, id)).join(' · ')}` : ''].filter(Boolean).join('; ')}`);
    }
  }
  const mineHere = s.zones.battlefield.map((id) => s.objects[id]!).filter((o) => o.controller === p);
  const lands = mineHere.filter((o) => characteristics(s, o).types.includes('Land') && !characteristics(s, o).types.includes('Creature'));
  const rest = mineHere.filter((o) => !lands.includes(o));
  lines.push(`  Lands: ${lands.length ? lands.map((o) => permanent(s, me, o)).join(' · ') : 'none'}`);
  lines.push(`  Other permanents: ${rest.length ? rest.map((o) => permanent(s, me, o)).join(' · ') : 'none'}`);
  // Each card with how it is still part of the game, as the pile sheets say it: castable, held, coming back.
  const pile = (z: 'graveyard' | 'exile') => s.zones[`${p}.${z}`].map((id) => {
    const links = cardLinks(s, id).map((l) => {
      if (l.kind === 'held') return `exiled with ${cardRef(s, l.by)}`;
      if (l.kind === 'returning') return `returns to the battlefield ${l.when}`;
      const how = l.cost === 'free' ? 'without paying its mana cost' : l.cost.startsWith('waterbend') ? `by ${l.cost}` : `for ${l.cost}`;
      return `${l.player === me ? 'you' : name(s, l.player)} may cast it ${how} (${l.why}${l.when ? `, ${l.when}` : ''})${l.now ? '' : ', not now'}`;
    });
    return `${cardRef(s, id)}${links.length ? ` (${links.join('; ')})` : ''}`;
  });
  const gy = pile('graveyard'), ex = pile('exile');
  if (gy.length) lines.push(`  Graveyard (newest last): ${gy.join(' · ')}`);
  if (ex.length) lines.push(`  Exile: ${ex.join(' · ')}`);
  return lines;
}

/** The stack, top first, with each item's controller and targets. */
function stack(s: GameState, me: PlayerId): string[] {
  const ids = [...s.zones.stack].reverse();
  if (!ids.length) return ['Stack: empty'];
  return ['Stack (top first):', ...ids.map((id) => {
    const o = s.objects[id]!;
    const who = o.controller === me ? 'yours' : name(s, o.controller);
    const what = o.ability ? `${o.ability.sourceName}'s ${o.ability.kind} ability: ${o.ability.def.text} [${id}]` : cardRef(s, id);
    const targets = (o.targets ?? []).flat();
    return `  ${what} (${who})${targets.length ? ` targeting ${targets.map((t) => targetRef(s, me, t)).join(', ')}` : ''}`;
  })];
}

/** The whole board as the seat `me` may see it. */
export function seatView(s: GameState, me: PlayerId): string {
  const opp = other(me);
  const whose = s.active === me ? 'your turn' : `${name(s, s.active)}'s turn`;
  return [
    `Turn ${s.turn}, ${whose}, ${STEPS[s.step]}.`,
    ...side(s, me, me),
    ...side(s, me, opp),
    ...stack(s, me),
  ].join('\n');
}

/** The public events since index `from` of the game's event list. */
export const eventsSince = (s: GameState, from: number): string[] => s.events.slice(from).map((e) => e.text).filter(Boolean);

/**
 * The game's log from event `from` to `to` as Claude's seat sees it: the public lines, its own
 * private lines (marked), and the chat lines given, each before the event it was said before.
 */
export function logLines(s: GameState, me: PlayerId, chat: ChatLine[], from: number, to: number): string[] {
  const say = (l: ChatLine) => (l.from === me ? `Turn ${l.turn}, you said: "${l.text}"` : `Turn ${l.turn}, chat, ${name(s, l.from)}: "${l.text}"`);
  const out: string[] = [];
  let c = 0;
  for (let i = from; i < to; i++) {
    while (c < chat.length && chat[c]!.at <= i) out.push(say(chat[c++]!));
    const e = s.events[i]!;
    if (e.seen?.by === me) out.push(`Turn ${e.turn}: (only you) ${e.seen.text}`);
    else if (e.text) out.push(`Turn ${e.turn}: ${e.text}`);
  }
  while (c < chat.length) out.push(say(chat[c++]!));
  return out;
}

/**
 * A finished game as a review reads it: every log line, with the private lines of the players in
 * `open` (both, once it has ended: session.reviewSees), the chat, and each open player's hand at the
 * start of each of their turns and at the end, so a card held all game shows.
 */
export function reviewLines(states: readonly GameState[], chat: ChatLine[], open: readonly PlayerId[]): string[] {
  const end = states[states.length - 1]!;
  const say = (l: ChatLine) => `Turn ${l.turn}, chat, ${name(end, l.from)}: "${l.text}"`;
  const hand = (s: GameState, p: PlayerId) => s.zones[`${p}.hand`].map((id) => s.objects[id] ? characteristics(s, s.objects[id]).name : '?').join(', ') || 'no cards';
  const hands = new Map<number, GameState>(); // the first state of each turn: its hands as the turn begins
  for (const s of states) if (!hands.has(s.turn)) hands.set(s.turn, s);
  const out: string[] = [];
  let c = 0;
  let turn = -1;
  for (let i = 0; i < end.events.length; i++) {
    const e = end.events[i]!;
    if (e.turn !== turn) {
      turn = e.turn;
      const at = hands.get(turn);
      const active = at && turn > 0 ? at.active : null;
      if (at && active && open.includes(active)) out.push(`Turn ${turn} begins: ${name(end, active)}'s hand: ${hand(at, active)}.`);
    }
    while (c < chat.length && chat[c]!.at <= i) out.push(say(chat[c++]!));
    if (e.seen && open.includes(e.seen.by)) out.push(`Turn ${e.turn}: (only ${name(end, e.seen.by)} saw) ${e.seen.text}`);
    else if (e.text) out.push(`Turn ${e.turn}: ${e.text}`);
  }
  while (c < chat.length) out.push(say(chat[c++]!));
  for (const p of open) out.push(`At the end, ${name(end, p)}'s hand: ${hand(end, p)}.`);
  return out;
}
