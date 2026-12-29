/**
 * What the board draws (PRD, "Board layout"), as plain data computed from a game state. Pure, so
 * it is tested without a browser; components only lay it out. Nothing here reveals a hidden card:
 * hands and libraries appear as counts, except the one hand the session says may show.
 */
import { pool } from '../cards/pool';
import { attackCandidates, blockCandidates, cardLinks, characteristics, lethal, summoningSick, tapForMana, type Restriction } from '../engine/engine';
import type { Color, GameObject, GameState, ManaSymbol, ObjectId, PlayerId, Step, Target } from '../engine/types';
import { COLORS, other } from '../engine/types';
import { watched } from '../host/moments';

export const imageOf = (s: GameState, id: ObjectId): string => cardImage(s.objects[id]!.card);

/** A card's image by its card id (a trigger's source may have left the game). */
export const cardImage = (card: string): string => {
  const c = pool.cards[card];
  return c ? `${import.meta.env.BASE_URL}cards/${c.image}` : '';
};

/** A mana cost in the usual braces: {2}{R}, {W/U}, with X as chosen. */
export function formatCost(cost: ManaSymbol[], x = 0): string {
  return cost.map((m) => {
    switch (m.kind) {
      case 'generic': return `{${m.amount}}`;
      case 'color': return `{${m.color}}`;
      case 'hybrid': return `{${m.colors.join('/')}}`;
      case 'colorless': return '{C}';
      case 'x': return `{${x}}`;
    }
  }).join('');
}

export const nameOf = (s: GameState, id: ObjectId) => characteristics(s, s.objects[id]!).name;
export const playerName = (s: GameState, p: PlayerId) => s.setup.players[p].name;

export interface Stats {
  player: PlayerId;
  name: string;
  life: number;
  hand: number;
  library: number;
  graveyard: number;
  /** Lesson cards in the graveyard, which several cards count. */
  lessons: number;
  exile: number;
  /** Counters on the player, by kind, those it has one or more of (experience): public. */
  counters: { kind: string; n: number }[];
}

export function stats(s: GameState, p: PlayerId): Stats {
  const grave = s.zones[`${p}.graveyard`];
  const exile = s.zones[`${p}.exile`];
  return {
    player: p, name: playerName(s, p), life: s.players[p].life,
    hand: s.zones[`${p}.hand`].length, library: s.zones[`${p}.library`].length,
    graveyard: grave.length, lessons: grave.filter((id) => characteristics(s, s.objects[id]!).subtypes.includes('Lesson')).length,
    exile: exile.length,
    counters: Object.entries(s.players[p].counters).filter(([, n]) => n > 0).map(([kind, n]) => ({ kind, n })),
  };
}

/**
 * For a card whose text counts a player's counters ("the number of experience counters you have"):
 * how many its controller has of each kind it names, for its full view (PRD, "The card view").
 */
export function playerCountersFor(s: GameState, id: ObjectId): { player: PlayerId; kind: string; n: number }[] {
  const o = s.objects[id];
  if (!o) return [];
  const text = s.setup.cards[o.card]?.text ?? '';
  const p = o.controller;
  return [...text.matchAll(/(\w+) counters? you have|you get an? (\w+) counter/gi)]
    .map((m) => (m[1] ?? m[2])!.toLowerCase())
    .filter((kind, i, all) => all.indexOf(kind) === i)
    .map((kind) => ({ player: p, kind, n: s.players[p].counters[kind] ?? 0 }));
}

/** What the player `by` may cast or play from this pile right now: the icon says "· cast" (PRD, "The pile icons"). */
/** Whether `by` may cast or play this card from where it is right now, by one of its links. */
export const castableBy = (s: GameState, id: ObjectId, by: PlayerId | null): boolean =>
  by !== null && cardLinks(s, id).some((l) => l.kind === 'castable' && l.player === by && l.now);

export const castableNow = (s: GameState, p: PlayerId, pile: 'graveyard' | 'exile', by: PlayerId): number =>
  s.zones[`${p}.${pile}`].filter((id) => castableBy(s, id, by)).length;

/**
 * How a card in a pile is still part of the game, one line per link (PRD, "The pile sheets"):
 * castable from here, held by a permanent, or coming back. Public: each was said out loud.
 */
export function linkLines(s: GameState, id: ObjectId): string[] {
  const land = s.setup.cards[s.objects[id]!.card]!.types.includes('Land');
  return cardLinks(s, id).map((l) => {
    if (l.kind === 'held') {
      const h = s.objects[l.by]!;
      return `Exiled with ${characteristics(s, h).name} (${playerName(s, h.controller)}'s)`;
    }
    if (l.kind === 'returning') return `Returns to the battlefield ${l.when}`;
    const how = l.cost === 'free' ? 'without paying its mana cost' : l.cost.startsWith('waterbend') ? `by ${l.cost}` : `for ${l.cost}`;
    return `${l.why[0]!.toUpperCase()}${l.why.slice(1)}: ${playerName(s, l.player)} may ${land ? 'play' : 'cast'} it ${how}${l.when ? `, ${l.when}` : ''}`;
  });
}

const isCreature = (s: GameState, o: GameObject) => characteristics(s, o).types.includes('Creature');
const isLand = (s: GameState, o: GameObject) => characteristics(s, o).types.includes('Land');

/**
 * A land's pip: the colour it taps for; its two colours, split, when it makes exactly two (a Thriving
 * land once its colour is chosen); colourless when it makes more kinds than that, or none.
 */
function landPip(s: GameState, id: ObjectId): (Color | 'C')[] {
  const makes = [...new Set(tapForMana(s, id)?.makes ?? [])];
  if (makes.length === 1) return makes;
  return makes.length === 2 && !makes.includes('C') ? makes : ['C'];
}

/**
 * How a permanent shows whether it is tapped where a choice names it (PRD, "Dropping on a target
 * targets it"): a land that isn't a creature by its pip, as on the lands strip, dimmed when tapped;
 * anything else by the tap symbol, only when tapped.
 */
export type TapMark = { kind: 'pip'; kinds: (Color | 'C')[]; tapped: boolean } | { kind: 'tapped' } | null;

export function tapMark(s: GameState, id: ObjectId): TapMark {
  const o = s.objects[id];
  if (!o || !s.zones.battlefield.includes(id)) return null;
  if (isLand(s, o) && !isCreature(s, o)) return { kind: 'pip', kinds: landPip(s, id), tapped: o.tapped };
  return o.tapped ? { kind: 'tapped' } : null;
}

/** One chip per land name: "Mountain ×3", a pip per land, dimmed when tapped. */
export interface LandChip { name: string; ids: ObjectId[]; pips: { kinds: (Color | 'C')[]; tapped: boolean }[] }

/** Mana not yet spent: `combat` when it lasts until end of combat (firebending), else it empties after the step. */
export interface Floating { color: Color | 'C'; combat: boolean }

/** The lands strip: lands that aren't creatures, grouped by name, the mana still open, and mana not yet spent. */
export function landsStrip(s: GameState, p: PlayerId): { chips: LandChip[]; open: (Color | 'C')[][]; floating: Floating[] } {
  const chips = new Map<string, LandChip>();
  const open: (Color | 'C')[][] = [];
  for (const id of s.zones.battlefield) {
    const o = s.objects[id]!;
    if (o.controller !== p || !isLand(s, o) || isCreature(s, o)) continue;
    const name = characteristics(s, o).name;
    const kinds = landPip(s, id);
    const chip = chips.get(name) ?? { name, ids: [], pips: [] };
    chip.ids.push(id);
    chip.pips.push({ kinds, tapped: o.tapped });
    chips.set(name, chip);
    if (!o.tapped && tapForMana(s, id)?.makes.length) open.push(kinds);
  }
  const floating: Floating[] = [];
  for (const [pool, combat] of [[s.players[p].pool, false], [s.players[p].combatPool, true]] as const) for (const c of [...COLORS, 'C'] as const) for (let i = 0; i < pool[c]; i++) floating.push({ color: c, combat });
  return { chips: [...chips.values()], open, floating };
}

export interface Permanent {
  id: ObjectId;
  name: string;
  image: string;
  tapped: boolean;
  /** Power and toughness, with how they compare to the printed values. */
  pt?: { power: number; toughness: number; up: boolean; down: boolean };
  damage: number;
  counters: [string, number][];
  attacking: boolean;
  blocking: boolean;
  /** A creature with summoning sickness (302.6): it can't attack or use {T} abilities yet. */
  sick: boolean;
  controller: PlayerId;
  /** Auras and Equipment attached to it, drawn to its left, linked (whoever controls them). */
  attached: Permanent[];
}

function permanentOf(s: GameState, id: ObjectId): Permanent {
  const o = s.objects[id]!;
  const c = characteristics(s, o);
  const printed = s.setup.cards[o.card]!;
  const creature = c.types.includes('Creature');
  const sum = c.power + c.toughness, base = (printed.power ?? 0) + (printed.toughness ?? 0);
  return {
    id, name: c.name, image: imageOf(s, id), tapped: o.tapped, controller: o.controller,
    ...(creature ? { pt: { power: c.power, toughness: c.toughness, up: sum > base, down: sum < base } } : {}),
    damage: o.damage, counters: Object.entries(o.counters).filter(([, n]) => n > 0),
    attacking: o.attacking !== undefined, blocking: !!o.blocking?.length, sick: creature && summoningSick(s, o),
    attached: s.zones.battlefield.filter((a) => s.objects[a]!.attachedTo === id).map((a) => permanentOf(s, a)),
  };
}

/** Whether a permanent is attached to something on the battlefield: it is drawn with that, not on its own. */
const attachedToSomething = (s: GameState, o: GameObject) => !!o.attachedTo && s.objects[o.attachedTo]?.zone === 'battlefield';

/** A player's battlefield row: creatures and other non-land permanents; earthbent lands move here while creatures. */
export function battlefieldRow(s: GameState, p: PlayerId): Permanent[] {
  const out: Permanent[] = [];
  for (const id of s.zones.battlefield) {
    const o = s.objects[id]!;
    if (o.controller !== p) continue;
    if (isLand(s, o) && !isCreature(s, o)) continue;
    if (attachedToSomething(s, o)) continue; // drawn with what it's attached to
    out.push(permanentOf(s, id));
  }
  return out;
}

/** Identical permanents drawn as one card with a count (PRD, "Heaps"): `ids` in row order, the first drawn. */
export interface Heap { perm: Permanent; ids: ObjectId[] }

/**
 * What makes two permanents identical for a heap: the same card under the same controller, in the
 * same state, with the same characteristics now. Undefined for one that never joins a heap: one
 * with attachments, one in combat, or one that other cards point back to (exiled with it).
 */
function heapKey(s: GameState, perm: Permanent): string | undefined {
  const o = s.objects[perm.id]!;
  if (perm.attached.length || perm.attacking || perm.blocking) return undefined;
  if (Object.values(s.objects).some((x) => x.exiledWith === perm.id)) return undefined;
  const c = characteristics(s, o);
  return JSON.stringify([
    o.card, o.controller, o.tapped, perm.sick, perm.damage, o.deathtouchedBy, perm.counters, o.chosenColor ?? null, !!o.tokenCopy, !!o.notLegendary,
    c.name, c.supertypes, c.types, c.subtypes, c.power, c.toughness, c.colors, c.keywords, c.abilitiesRemoved,
    c.triggered.map((a) => a.key), c.activated.map((a) => a.key), c.restrictions,
  ]);
}

/**
 * A battlefield row with identical permanents gathered into heaps, each where its first card sits.
 * `apart` keeps a card out of any heap (picked, pulsing, targeted, blocking: drawn on its own so
 * what marks it shows); `look` adds what else the board marks a card by (glowing, pickable), so a
 * heap never mixes cards drawn differently.
 */
export function heaps(s: GameState, row: Permanent[], apart: (id: ObjectId) => boolean = () => false, look: (id: ObjectId) => string = () => ''): Heap[] {
  const out: Heap[] = [];
  const open = new Map<string, Heap>();
  for (const perm of row) {
    const key = apart(perm.id) ? undefined : heapKey(s, perm);
    const heap = key === undefined ? undefined : open.get(key + look(perm.id));
    if (heap) { heap.ids.push(perm.id); continue; }
    const made = { perm, ids: [perm.id] };
    out.push(made);
    if (key !== undefined) open.set(key + look(perm.id), made);
  }
  return out;
}

/**
 * A card drawn as a battlefield tile in a sheet or a prompt: a permanent as the battlefield draws
 * it (counters, power and toughness, what's attached); any other card with none of that, its owner's.
 */
export function cardTile(s: GameState, id: ObjectId): Permanent {
  if (s.objects[id]!.zone === 'battlefield') return permanentOf(s, id);
  return { id, name: nameOf(s, id), image: imageOf(s, id), tapped: false, damage: 0, counters: [], attacking: false, blocking: false, sick: false, controller: s.objects[id]!.owner, attached: [] };
}

/**
 * A permanent in words, saying what it has become beyond its card (a creature, counters, what's
 * attached): "Forest · 4/4 creature · Path to Redemption"; a plain one is just its name.
 */
export function permanentWords(s: GameState, id: ObjectId): string {
  const perm = permanentOf(s, id);
  return [perm.name, ...becameOf(perm)].join(' · ');
}

const becameOf = (perm: Permanent): string[] => [
  perm.pt ? `${perm.pt.power}/${perm.pt.toughness} creature` : '',
  ...perm.counters.filter(([k]) => !perm.pt || k !== '+1/+1').map(([k, n]) => `${n} ${k}`),
  ...perm.attached.map((a) => a.name),
].filter(Boolean);

/**
 * How a mana source shows in the payment panel (PRD, "Choosing lands"): plain sources of one kind
 * share a row; one that has become more has a row of its own, saying what it has become.
 */
export function sourceRow(s: GameState, id: ObjectId): { key: string; label: string; creature: boolean } {
  const perm = permanentOf(s, id);
  return { key: becameOf(perm).length ? id : perm.name, label: permanentWords(s, id), creature: !!perm.pt };
}

/**
 * Cards in a sheet or a prompt in heaps (PRD, "Heaps"): permanents heap as on the battlefield;
 * other cards when they are the same card with the same links. `apart` and `look` split them as on
 * the battlefield.
 */
export function cardHeaps(s: GameState, ids: ObjectId[], apart: (id: ObjectId) => boolean = () => false, look: (id: ObjectId) => string = () => ''): Heap[] {
  const out: Heap[] = [];
  const open = new Map<string, Heap>();
  for (const id of ids) {
    // On the battlefield, identical as the battlefield's heaps are (same counters, nothing attached); elsewhere, the same card with the same links.
    const field = s.objects[id]!.zone === 'battlefield' ? heapKey(s, permanentOf(s, id)) : `${s.objects[id]!.card} ${linkLines(s, id).join('|')}`;
    const key = apart(id) || field === undefined ? undefined : `${field} ${look(id)}`;
    const heap = key === undefined ? undefined : open.get(key);
    if (heap) { heap.ids.push(id); continue; }
    const made = { perm: cardTile(s, id), ids: [id] };
    out.push(made);
    if (key !== undefined) open.set(key, made);
  }
  return out;
}

export interface StackItem {
  id: ObjectId;
  /** 1 is the top, which resolves first. */
  n: number;
  name: string;
  image: string;
  controller: PlayerId;
  /** The ability's text, for an ability; the card's name, for a spell. */
  text: string;
  targets: string;
  /** Every target it had has left or become illegal: it will do nothing. */
  targetsGone: boolean;
}

const targetName = (s: GameState, t: Target) => (t === 'p1' || t === 'p2' ? playerName(s, t) : s.objects[t] ? nameOf(s, t) : null);

/** The stack, top first. */
export function stackItems(s: GameState): StackItem[] {
  const ids = [...s.zones.stack].reverse();
  return ids.map((id, i) => {
    const o = s.objects[id]!;
    const a = o.ability;
    const text = a?.def.text ?? '';
    const chosen = (o.targets ?? []).flat();
    const names = chosen.map((t) => targetName(s, t));
    return {
      id, n: i + 1, name: a ? a.sourceName : nameOf(s, id), image: imageOf(s, id), controller: o.controller, text,
      targets: names.filter((x): x is string => !!x).join(', '),
      targetsGone: chosen.length > 0 && names.every((x) => x === null),
    };
  });
}

/** Target rings (PRD, "Showing targets"): for each object or player targeted, the stack items aiming at it. */
export function targetRings(s: GameState): Map<Target, { n: number; controller: PlayerId }[]> {
  const rings = new Map<Target, { n: number; controller: PlayerId }[]>();
  for (const item of stackItems(s)) {
    for (const t of (s.objects[item.id]!.targets ?? []).flat()) {
      if (t !== 'p1' && t !== 'p2' && !s.objects[t]) continue;
      rings.set(t, [...(rings.get(t) ?? []), { n: item.n, controller: item.controller }]);
    }
  }
  return rings;
}

const STEP_NAMES: Record<Step, string> = {
  untap: 'Untap', upkeep: 'Upkeep', draw: 'Draw', main1: 'Main 1', beginCombat: 'Beginning of combat',
  attackers: 'Combat: attackers declared', blockers: 'Combat: blockers declared', firstStrikeDamage: 'Combat: first-strike damage',
  damage: 'Combat damage', endCombat: 'End of combat', main2: 'Main 2', end: 'End step', cleanup: 'Cleanup',
};

/** The centre band's turn line: "Turn 3 · Lawrence · Combat: blockers declared". */
export function turnLine(s: GameState, short = false): string {
  if (s.turn === 0) return 'Mulligans';
  const step = STEP_NAMES[s.step];
  return short ? `T${s.turn} · ${playerName(s, s.active)} · ${step.replace(/^Combat: /, '')}` : `Turn ${s.turn} · ${playerName(s, s.active)} · ${step}`;
}

/** What passing priority does now: "Pass: Fists of Flame resolves", "Pass: go to combat". */
export function passMeaning(s: GameState): string {
  const top = s.zones.stack[s.zones.stack.length - 1];
  if (top) {
    const name = stackItems(s)[0]!.name;
    return s.passes === 1 ? `${name} resolves` : `${playerName(s, other(s.priority!))} may respond to ${name}`;
  }
  // Principle 5: a declaration with no legal choice is skipped, so Pass says so first. Who could
  // attack or block is public (tapped, summoning sick, flying).
  const toCombat = attackCandidates(s).length ? 'go to combat' : 'skip combat, nothing can attack';
  const next: Partial<Record<Step, string>> = {
    main1: s.priority === s.active ? toCombat : 'next step', attackers: blockCandidates(s).length ? 'go to blocks' : 'nothing can block', blockers: 'combat damage',
    main2: 'end the turn', end: 'next turn',
  };
  return next[s.step] ?? 'next step';
}

/** "4/6 = 2/4 printed, +1/+1 counter, +1/+1 from Iroh until end of turn" (PRD, "Auto-tallied numbers"). */
export function ptBreakdown(s: GameState, id: ObjectId): string {
  const c = characteristics(s, s.objects[id]!);
  const sign = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);
  const parts = c.parts.map((p) => (p.set ? `${p.power}/${p.toughness} ${p.label}` : `${sign(p.power)}/${sign(p.toughness)} ${p.label}`));
  return `${c.power}/${c.toughness} = ${parts.join(', ')}`;
}

/**
 * The cards a full view steps through with a sideways swipe, in the order the board shows them:
 * the row or strip a permanent sits in, the stack top first, a hand, a pile newest first. Only
 * cards the viewer already sees are listed: a hand's cards only when that hand is shown.
 */
export function siblings(s: GameState, id: ObjectId, shownHand: PlayerId | null): ObjectId[] {
  const o = s.objects[id];
  if (!o) return [];
  if (o.zone === 'stack') return stackItems(s).map((i) => i.id);
  if (o.zone === 'battlefield') {
    // In a row, a card's attachments come just before it, as drawn.
    const host = o.attachedTo && s.objects[o.attachedTo] ? s.objects[o.attachedTo]! : o;
    const row = battlefieldRow(s, host.controller).flatMap((p) => [...p.attached.map((a) => a.id), p.id]);
    if (row.includes(id)) return row;
    const lands = landsStrip(s, o.controller).chips.flatMap((c) => c.ids);
    if (lands.includes(id)) return lands;
    return [id];
  }
  const [p, zone] = o.zone.split('.') as [PlayerId, string];
  if (zone === 'hand') return p === shownHand ? [...s.zones[o.zone]] : [];
  return [...s.zones[o.zone]].reverse();
}

/** A change to pulse: a creature's numbers or counters, a life total, a permanent arriving. */
export interface Pulse { label: string; kind: 'up' | 'down' | 'info' }

/** One step of playback: a spell or ability resolving, or combat damage, and what it changed. */
export interface Beat {
  /** The index of the state just after it, in the game's list of states. */
  at: number;
  title: string;
  /** The source's picture (absent for combat damage), its controller, and the text that did it. */
  image?: string;
  /** The spell or ability that resolved, as it was on the stack in the state before (states[at - 1]). */
  object?: ObjectId;
  controller?: PlayerId;
  text?: string;
  /** What else happened in that step, as the log says it ("Sokka dies"). */
  lines: string[];
  pulses: Map<Target, Pulse>;
}

const sign = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);

/** What changed on the board from one state to the next, by object or player. */
export function changes(a: GameState, b: GameState): Map<Target, Pulse> {
  const out = new Map<Target, Pulse>();
  const add = (t: Target, label: string, kind: Pulse['kind']) => {
    const was = out.get(t);
    out.set(t, was ? { label: `${was.label} · ${label}`, kind: was.kind === kind ? kind : 'info' } : { label, kind });
  };
  for (const p of ['p1', 'p2'] as const) {
    const d = b.players[p].life - a.players[p].life;
    if (d) add(p, sign(d), d > 0 ? 'up' : 'down');
  }
  const before = new Set(a.zones.battlefield);
  for (const id of b.zones.battlefield) {
    const ob = b.objects[id]!;
    if (!before.has(id)) { add(id, 'enters', 'info'); continue; }
    const oa = a.objects[id]!;
    const ca = characteristics(a, oa), cb = characteristics(b, ob);
    const counter = (k: string) => (ob.counters[k] ?? 0) - (oa.counters[k] ?? 0);
    // Counters are named as counters, so the power and toughness they add isn't named twice.
    const fromCounters = counter('+1/+1') - counter('-1/-1');
    if (cb.types.includes('Creature') && ca.types.includes('Creature')) {
      const dp = cb.power - ca.power - fromCounters, dt = cb.toughness - ca.toughness - fromCounters;
      if (dp || dt) add(id, `${sign(dp)}/${sign(dt)}`, dp + dt >= 0 ? 'up' : 'down');
    }
    if (!ca.types.includes('Creature') && cb.types.includes('Creature')) add(id, 'becomes a creature', 'info');
    for (const k of new Set([...Object.keys(oa.counters), ...Object.keys(ob.counters)])) {
      const d = counter(k);
      if (!d) continue;
      const pt = k === '+1/+1' || k === '-1/-1';
      const n = pt ? `${sign(k === '+1/+1' ? d : -d)}/${sign(k === '+1/+1' ? d : -d)}` : `${sign(d)} ${k}`;
      add(id, `${n} counter${Math.abs(d) > 1 ? 's' : ''}`, (k === '-1/-1' || k === 'stun') === d > 0 ? 'down' : 'up');
    }
    const dmg = ob.damage - oa.damage;
    if (dmg > 0) add(id, `${dmg} damage`, 'down');
    for (const kw of cb.keywords) if (!ca.keywords.includes(kw)) add(id, kw, 'up');
    const had = new Set(ca.restrictions.map(restrictionWords));
    for (const w of new Set(cb.restrictions.map(restrictionWords))) if (!had.has(w)) add(id, w, 'info');
  }
  return out;
}

/** A restriction in words, for the full view and playback ("can't block", "can't be blocked by some creatures"). */
export function restrictionWords(r: Restriction): string {
  const some = (f: object) => (Object.keys(f).length ? ' some creatures' : '');
  if ('cantAttack' in r) return "can't attack";
  if ('cantBlock' in r) return `can't block${some(r.cantBlock)}`;
  if ('cantBeBlockedBy' in r) return `can't be blocked${Object.keys(r.cantBeBlockedBy).length ? ' by some creatures' : ''}`;
  if ('maxBlockers' in r) return `can't be blocked by more than ${r.maxBlockers === 1 ? 'one creature' : `${r.maxBlockers} creatures`}`;
  if ('attacksAloneOnlyIf' in r) return "can't attack alone";
  if ('doesntUntap' in r) return "doesn't untap";
  return "can attack as though it didn't have defender";
}

/**
 * The steps worth playing back between two points of a game (PRD, "Playing"): each spell or
 * ability that resolved, and each round of combat damage, with what it changed. Passes and
 * everything else that changes nothing on the board are skipped. Only public facts are used.
 */
export function beats(states: readonly GameState[], from: number, to: number): Beat[] {
  const out: Beat[] = [];
  for (let i = from + 1; i <= to; i++) {
    const a = states[i - 1]!, b = states[i]!;
    const w = watched(a, b); // the same test the session blinds on (host/moments.ts)
    if (!w) continue;
    const { resolved } = w;
    const top = a.zones.stack[a.zones.stack.length - 1];
    const lines = w.lines.slice(0, 4);
    if (resolved && top && a.objects[top]) {
      const o = a.objects[top]!;
      const ab = o.ability;
      // A permanent spell's text is what the permanent does later; its resolving is just "enters".
      const permanent = !ab && ['Creature', 'Artifact', 'Enchantment', 'Land', 'Planeswalker', 'Battle'].some((t) => characteristics(a, o).types.includes(t));
      const text = ab ? ab.def.text : permanent ? '' : a.setup.cards[o.card]!.text;
      out.push({
        at: i, title: ab ? `${ab.sourceName}'s ability` : nameOf(a, top), image: imageOf(a, top), object: top, controller: o.controller,
        text: resolved.includes(' does nothing: ') ? 'Its target is gone: it does nothing.' : text ?? '', lines, pulses: changes(a, b),
      });
    } else out.push({ at: i, title: 'Combat damage', lines, pulses: changes(a, b) });
  }
  return out;
}

/**
 * The block lines to draw (PRD, "Showing blocks"): the blocks being declared, else each attacker's
 * declared blockers, and only the attacker's whose damage is being divided. Only blockers still on
 * the battlefield: one removed before damage (a spell, first strike) stays in its attacker's list but
 * has no card to draw a line to.
 */
export function blockPairs(s: GameState, declaring: ReadonlyMap<ObjectId, ObjectId>): (readonly [ObjectId, ObjectId])[] {
  const here = (id: ObjectId) => s.objects[id]?.zone === 'battlefield';
  if (declaring.size) return [...declaring].filter(([b, a]) => here(b) && here(a));
  const dividing = s.decision?.kind === 'damage' ? s.decision.attacker : undefined;
  const attackers = dividing ? [dividing] : s.zones.battlefield.filter((id) => s.objects[id]!.attacking !== undefined);
  return attackers.flatMap((id) => (s.objects[id]?.blockedBy ?? []).filter(here).map((b) => [b, id] as const));
}

/** The damage that is lethal to each blocker of the attacker dividing its damage (CR 510.1c), for the prompt's "needs N". */
export function damageNeeds(s: GameState): Record<ObjectId, number> {
  const d = s.decision;
  if (d?.kind !== 'damage') return {};
  const a = s.objects[d.attacker]!;
  return Object.fromEntries(d.blockers.map((b) => [b, lethal(s, a, s.objects[b]!)]));
}
