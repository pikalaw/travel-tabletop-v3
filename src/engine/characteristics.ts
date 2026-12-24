/**
 * Characteristics through the layer system (CR 613). For every object on the battlefield, start
 * from its printed values and apply continuous effects layer by layer, in timestamp order within a
 * layer. Effects come from resolved spells and abilities (with their affected set fixed, 611.2c)
 * and from static abilities (affecting whatever matches now, 611.3a).
 *
 * The one dependency (613.8) the pool needs is handled first: an effect that removes all abilities
 * from an object stops that object's own static abilities from applying at all, whatever the
 * timestamps (Honest Work on a creature whose static ability grants others abilities).
 */
import type { Continuous } from './abilities';
import { amount, holds, objects, type Characteristics, type Context, type Keyed, type View } from './evaluate';
import type { Color, GameObject, GameState, ManaSymbol, ObjectId } from './types';

/** 202.2: a card's colours are those of the mana symbols in its cost. */
const colorsOfCost = (cost: ManaSymbol[]): Color[] => [...new Set(cost.flatMap((m) => (m.kind === 'color' ? [m.color] : m.kind === 'hybrid' ? m.colors : [])))];

export type { Characteristics } from './evaluate';

/** A continuous effect in force: `id` names it (for the keys of abilities it grants), `ctx.source` is the permanent it comes from. */
interface Applied { id: string; effect: Continuous; affected: (view: View) => GameObject[]; timestamp: number; ctx: Context; active: (view: View) => boolean; label: string }

/** The text of a card's own activated and triggered abilities, as its script words them (what Koh would gain from it). */
export function abilityTexts(s: GameState, card: string): string[] {
  const own = scriptAbilities(s, card, '');
  return [...own.activated, ...own.triggered].map((a) => a.ability.text);
}

/**
 * The activated and triggered abilities a permanent has that aren't its own (PRD, "The card view"):
 * each with its text and where it came from, the permanent that granted it or the card it was borrowed from.
 */
export function gainedAbilities(s: GameState, id: ObjectId): { text: string; grantor?: ObjectId; borrowed?: string }[] {
  const o = s.objects[id];
  if (!o || o.zone !== 'battlefield') return [];
  const c = characteristics(s, o);
  return [...c.activated, ...c.triggered].filter((a) => a.grantor || a.borrowed)
    .map((a) => ({ text: a.ability.text, ...(a.grantor ? { grantor: a.grantor } : {}), ...(a.borrowed ? { borrowed: a.borrowed } : {}) }));
}

/** A card's own triggered and activated abilities, keyed by `prefix` and their place in its script. */
function scriptAbilities(s: GameState, card: string, prefix: string, grantor?: ObjectId): Pick<Characteristics, 'triggered' | 'activated'> {
  const script = s.setup.cards[card]?.script;
  const g = grantor ? { grantor } : {};
  return {
    triggered: (script?.triggered ?? []).map((ability, i) => ({ key: `${prefix}t${i}`, ability, ...g })),
    activated: (script?.activated ?? []).map((ability, i) => ({ key: `${prefix}a${i}`, ability, ...g })),
  };
}

function printedChars(s: GameState, o: GameObject): Characteristics {
  const p = s.setup.cards[o.card];
  if (!p) throw new Error(`no card data for ${o.card}`);
  return {
    name: p.name, supertypes: p.supertypes.filter((t) => !(o.notLegendary && t === 'Legendary')), types: [...p.types], subtypes: [...p.subtypes],
    power: p.power ?? 0, toughness: p.toughness ?? 0, keywords: p.keywords.map((k) => k.toLowerCase()),
    colors: p.colors ?? colorsOfCost(p.manaCost), abilitiesRemoved: false, restrictions: [], ...scriptAbilities(s, o.card, ''),
    parts: p.power !== undefined || p.toughness !== undefined ? [{ label: 'printed', power: p.power ?? 0, toughness: p.toughness ?? 0, set: true }] : [],
  };
}

/** Every continuous effect in force, with what it affects, in timestamp order. */
function effectsInForce(s: GameState, removed: Set<ObjectId>): Applied[] {
  const out: Applied[] = [];
  for (const e of s.effects) {
    const ctx: Context = { controller: e.controller, source: e.source };
    const until = e.duration === 'endOfTurn' ? ' until end of turn' : e.duration === 'endOfCombat' ? ' until end of combat' : '';
    out.push({ id: `e${e.timestamp}`, effect: e.effect, timestamp: e.timestamp, ctx, active: () => true, label: `${e.sourceName ?? 'an effect'}${until}`,
      affected: () => e.affected.flatMap((id) => (s.objects[id]?.zone === 'battlefield' ? [s.objects[id]!] : [])) });
  }
  for (const id of s.zones.battlefield) {
    if (removed.has(id)) continue;
    const src = s.objects[id]!;
    (s.setup.cards[src.card]?.script?.statics ?? []).forEach((st, i) => {
      const ctx: Context = { controller: src.controller, source: src.id };
      out.push({ id: `${src.id}s${i}`, effect: st.effect, timestamp: src.timestamp, ctx, label: s.setup.cards[src.card]!.name,
        active: (view) => !st.while || holds(s, view, st.while, ctx),
        affected: (view) => objects(s, view, st.effect.affects, ctx).filter((o) => o.zone === 'battlefield') });
    });
  }
  return out.sort((a, b) => a.timestamp - b.timestamp);
}

/** Objects whose abilities are all removed, found before anything else (613.8's one case in the pool). */
function removedAbilities(s: GameState, base: View): Set<ObjectId> {
  const removed = new Set<ObjectId>();
  for (;;) {
    const before = removed.size;
    for (const a of effectsInForce(s, removed)) {
      if (!a.effect.removeAllAbilities || !a.active(base)) continue;
      for (const o of a.affected(base)) removed.add(o.id);
    }
    if (removed.size === before) return removed;
  }
}

/**
 * Everything the layer computation reads that can change within one engine step: what is on the
 * battlefield and the facts filters ask about, graveyards (for counts), the stack, the effects in
 * force and whose turn it is. The engine mutates a
 * private copy of the state, so the cache is keyed by these rather than by the state object alone.
 */
function fingerprint(s: GameState): string {
  // Everything a static ability's "as long as" may read: the turn, graveyards, hands, the stack, this turn's log.
  let fp = `${s.turn}|${s.active}|${s.step}|${s.effects.length}|${s.nextTimestamp}|${s.zones['p1.graveyard'].join()}|${s.zones['p2.graveyard'].join()}|${s.zones['p1.hand'].length}|${s.zones['p2.hand'].length}|${s.zones.stack.join()}|`
    + `${s.thisTurn.length}|`;
  for (const id of s.zones.battlefield) {
    const o = s.objects[id]!;
    fp += `${id}${o.controller}${o.tapped ? 't' : ''}${o.attacking ?? ''}${o.blocking ? 'b' : ''}${o.attachedTo ?? ''}`;
    for (const k in o.counters) fp += `${k}${o.counters[k]}`;
    fp += ';';
  }
  return fp;
}

const cache = new WeakMap<GameState, { fp: string; map: Map<ObjectId, Characteristics> }>();

/** Characteristics of every object on the battlefield, through all layers. */
export function computeAll(s: GameState): Map<ObjectId, Characteristics> {
  const fp = fingerprint(s);
  const hit = cache.get(s);
  if (hit && hit.fp === fp) return hit.map;
  const map = compute(s);
  cache.set(s, { fp, map });
  return map;
}

/** Counters that are keywords (122.1b). */
const KEYWORD_COUNTERS = ['flying', 'first strike', 'double strike', 'deathtouch', 'haste', 'hexproof', 'indestructible', 'lifelink', 'menace', 'reach', 'trample', 'vigilance'];

function compute(s: GameState): Map<ObjectId, Characteristics> {
  const map = new Map<ObjectId, Characteristics>();
  // Permanents, and spells on the stack ("Lesson spells you control have lifelink").
  for (const id of [...s.zones.battlefield, ...s.zones.stack]) if (!s.objects[id]!.ability) map.set(id, printedChars(s, s.objects[id]!));
  const view: View = (o) => map.get(o.id) ?? printedChars(s, o);
  const removed = removedAbilities(s, view);
  const effects = effectsInForce(s, removed);
  const each = (pick: (e: Continuous) => boolean, apply: (c: Characteristics, a: Applied, o: GameObject) => void) => {
    for (const a of effects) {
      if (!pick(a.effect) || !a.active(view)) continue;
      for (const o of a.affected(view)) { const c = map.get(o.id); if (c) apply(c, a, o); }
    }
  };
  // Layer 3: text (names).
  each((e) => !!e.setName, (c, a) => { c.name = a.effect.setName!; });
  // Layer 4: type-changing effects.
  each((e) => !!(e.setTypes || e.setSubtypes || e.addTypes || e.addSubtypes), (c, a) => {
    const e = a.effect;
    if (e.setTypes) { c.types = [...e.setTypes.types]; c.subtypes = [...e.setTypes.subtypes]; }
    if (e.setSubtypes) c.subtypes = [...e.setSubtypes];
    for (const t of e.addTypes ?? []) if (!c.types.includes(t)) c.types.push(t);
    for (const t of e.addSubtypes ?? []) if (!c.subtypes.includes(t)) c.subtypes.push(t);
  });
  // Layer 6: ability-adding and ability-removing effects, in timestamp order.
  for (const id of removed) { const c = map.get(id); if (c) c.abilitiesRemoved = true; }
  each((e) => !!(e.addKeywords || e.removeAllAbilities || e.grants || e.grantsOf || e.removeKeywords), (c, a) => {
    const e = a.effect;
    if (e.removeAllAbilities) { c.keywords = []; c.triggered = []; c.activated = []; }
    if (e.removeKeywords) c.keywords = c.keywords.filter((k) => !e.removeKeywords!.includes(k));
    for (const k of e.addKeywords ?? []) if (!c.keywords.includes(k)) c.keywords.push(k);
    // The grantor is the permanent the effect comes from: "Return Trusty Boomerang to its owner's hand".
    const g = { grantor: a.ctx.source };
    e.grants?.triggered?.forEach((ability, i) => c.triggered.push({ key: `${a.id}t${i}`, ability, ...g }));
    e.grants?.activated?.forEach((ability, i) => c.activated.push({ key: `${a.id}a${i}`, ability, ...g }));
    const borrowed = e.grantsOf;
    if (borrowed) {
      const own = scriptAbilities(s, borrowed, `${a.id}:`);
      const tag = <T,>(k: Keyed<T>) => ({ ...k, borrowed });
      c.triggered.push(...own.triggered.map(tag)); c.activated.push(...own.activated.map(tag));
    }
  });
  // 122.1b: a keyword counter gives the permanent that keyword (Mai's double strike counter).
  for (const [id, c] of map) {
    if (c.abilitiesRemoved) continue;
    for (const [kind, n] of Object.entries(s.objects[id]!.counters)) if (n > 0 && KEYWORD_COUNTERS.includes(kind) && !c.keywords.includes(kind)) c.keywords.push(kind);
  }
  // Layer 7a: characteristic-defining abilities.
  each((e) => e.cdaPower !== undefined, (c, a) => {
    c.power = amount(s, view, a.effect.cdaPower!, a.ctx);
    c.parts.push({ label: `power from ${a.label}`, power: c.power, toughness: c.toughness, set: true });
  });
  // Layer 7b: effects that set base power and toughness.
  each((e) => !!e.setBase || e.setBasePower !== undefined, (c, a) => {
    if (a.effect.setBase) [c.power, c.toughness] = a.effect.setBase;
    if (a.effect.setBasePower !== undefined) c.power = a.effect.setBasePower;
    c.parts.push({ label: `set by ${a.label}`, power: c.power, toughness: c.toughness, set: true });
  });
  // Layer 7c: effects that modify power and toughness, and counters.
  each((e) => !!e.modify, (c, a, o) => {
    // An amount may be about the object it's applied to ("+1/+1 for each of its creature types").
    const ctx = { ...a.ctx, affected: o.id };
    const dp = amount(s, view, a.effect.modify![0], ctx), dt = amount(s, view, a.effect.modify![1], ctx);
    c.power += dp; c.toughness += dt;
    c.parts.push({ label: `from ${a.label}`, power: dp, toughness: dt });
  });
  for (const [id, c] of map) {
    const o = s.objects[id]!;
    const n = (o.counters['+1/+1'] ?? 0) - (o.counters['-1/-1'] ?? 0);
    c.power += n; c.toughness += n;
    if (n) c.parts.push({ label: Math.abs(n) === 1 ? 'counter' : `${Math.abs(n)} counters`, power: n, toughness: n });
  }
  // Restrictions are not layered (613.11): collected from the effects in force once every layer has
  // applied, so an "unless you control a creature with power 4 or greater" reads the power as it is.
  each((e) => !!e.restricts, (c, a) => { c.restrictions.push(...a.effect.restricts!); });
  return map;
}

/** All characteristics at once, for code that asks about many objects. Callers must not mutate the results. */
export function view(s: GameState): View {
  const all = computeAll(s);
  return (o) => all.get(o.id) ?? printedChars(s, o);
}

/** An object's current characteristics; outside the battlefield, its printed ones. */
export function characteristics(s: GameState, o: GameObject): Characteristics {
  if (o.zone !== 'battlefield') return printedChars(s, o);
  return computeAll(s).get(o.id) ?? printedChars(s, o);
}

export const isType = (s: GameState, o: GameObject, t: string) => characteristics(s, o).types.includes(t);
export const hasKeyword = (s: GameState, o: GameObject, k: string) => characteristics(s, o).keywords.includes(k);

/**
 * Summoning sickness (CR 302.6): a creature can't attack or use {T} abilities unless its controller
 * has controlled it continuously since the start of their most recent turn. Turns alternate, so
 * that turn is this one on their turn and the one before on the opponent's.
 */
export function summoningSick(s: GameState, o: GameObject): boolean {
  const theirLatestTurn = s.active === o.controller ? s.turn : s.turn - 1;
  return o.controlledSince >= theirLatestTurn && !hasKeyword(s, o, 'haste');
}
