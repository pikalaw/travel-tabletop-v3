/**
 * Events and triggered abilities (CR 603). The engine reports what happens as events; each
 * triggered ability whose event matches waits in `pendingTriggers` until a player would receive
 * priority, and then goes on the stack (see engine.ts). Leaves-the-battlefield abilities "look
 * back in time" (603.10a): those events are fired before the objects leave, while they still exist.
 */
import type { Filter, TriggeredAbility, TriggerEvent } from './abilities';
import { view } from './characteristics';
import { holds, matches, type Context, type Keyed, type View } from './evaluate';
import { manaValue } from './mana';
import { eventFacts, type EventFacts, type GameObject, type GameState, type ObjectId, type PlayerId, type Step } from './types';

export type GameEventKind =
  | { kind: 'enters'; object: ObjectId }
  | { kind: 'dies'; object: ObjectId; to: string }
  | { kind: 'leaves'; object: ObjectId; to: string }
  | { kind: 'attacks'; object: ObjectId }
  | { kind: 'cast'; object: ObjectId; player: PlayerId }
  | { kind: 'step'; step: Step }
  | { kind: 'becomesTapped'; object: ObjectId }
  | { kind: 'becomesUntapped'; object: ObjectId }
  | { kind: 'dealsCombatDamageToPlayer'; object: ObjectId }
  | { kind: 'drew'; player: PlayerId; nth: number }
  | { kind: 'toGraveyard'; object: ObjectId }
  | { kind: 'countersPut'; object: ObjectId; counter: string; n: number; player: PlayerId }
  | { kind: 'becomesTarget'; object: ObjectId; by: ObjectId; player: PlayerId }
  | { kind: 'toLibrary'; object: ObjectId }
  | { kind: 'sacrificed'; object: ObjectId; player: PlayerId }
  | { kind: 'discarded'; object: ObjectId; player: PlayerId }
  | { kind: 'milled'; player: PlayerId; n: number }
  /** An attacking creature's own triggered ability triggered as it attacked. */
  | { kind: 'attackTriggered'; object: ObjectId; ability: TriggeredAbility };

/** The keyword library's triggered keywords (702): written once, used by every card that has them. */
const KEYWORD_TRIGGERS: Record<string, TriggeredAbility> = {
  // 702.108: Whenever you cast a noncreature spell, this creature gets +1/+1 until end of turn.
  prowess: {
    when: { cast: { notTypes: ['Creature'] }, by: 'you' },
    effects: [{ pump: 'self', power: 1, toughness: 1, duration: 'endOfTurn' }],
    text: 'Prowess',
  },
};

/** An object's triggered abilities (layer 6: printed and granted), then those of its keywords. */
export function triggeredAbilities(v: View, o: GameObject): Keyed<TriggeredAbility>[] {
  const c = v(o);
  const kw = Object.keys(KEYWORD_TRIGGERS).filter((k) => c.keywords.includes(k)).map((k) => ({ key: `kw:${k}`, ability: KEYWORD_TRIGGERS[k]! }));
  return [...c.triggered, ...kw];
}

/** The return of an earthbent land (701.65): a delayed trigger of its earthbending. */
export const EARTHBEND_RETURN: TriggeredAbility = {
  when: { leaves: {}, to: ['graveyard', 'exile'] }, effects: [{ returnToBattlefield: 'triggerCard', tapped: true }],
  text: 'When it dies or is exiled, return it to the battlefield tapped under your control.',
};

function eventMatches(s: GameState, v: View, w: TriggerEvent, self: boolean | undefined, ev: GameEventKind, ctx: Context): boolean {
  const about = 'object' in ev ? s.objects[ev.object] : undefined;
  // The event's object is checked where it is when the event happens.
  const filterOn = (f: Filter) => !!about && (!self || about.id === ctx.source)
    && matches(s, v, about, { ...f, zone: about.zone === 'stack' ? 'stack' : 'battlefield' }, ctx);
  if ('enters' in w) return ev.kind === 'enters' && filterOn(w.enters);
  if ('dies' in w) return ev.kind === 'dies' && filterOn(w.dies);
  if ('leaves' in w) return (ev.kind === 'leaves' || ev.kind === 'dies') && (!w.to || w.to.includes(ev.to as 'graveyard')) && filterOn(w.leaves);
  if ('attacks' in w) return ev.kind === 'attacks' && filterOn(w.attacks);
  if ('becomesTapped' in w) return ev.kind === 'becomesTapped' && filterOn(w.becomesTapped);
  if ('becomesUntapped' in w) return ev.kind === 'becomesUntapped' && filterOn(w.becomesUntapped);
  if ('dealsCombatDamageToPlayer' in w) return ev.kind === 'dealsCombatDamageToPlayer' && filterOn(w.dealsCombatDamageToPlayer);
  if ('cast' in w) {
    if (ev.kind !== 'cast') return false;
    if (w.by === 'you' && ev.player !== ctx.controller) return false;
    if (w.by === 'opponent' && ev.player === ctx.controller) return false;
    return filterOn(w.cast);
  }
  if ('drawsNth' in w) return ev.kind === 'drew' && ev.player === ctx.controller && ev.nth === w.drawsNth;
  if ('toGraveyard' in w) return ev.kind === 'toGraveyard' && filterOn(w.toGraveyard);
  if ('becomesTarget' in w) {
    if (ev.kind !== 'becomesTarget') return false;
    if ((w.by === 'you' && ev.player !== ctx.controller) || (w.by === 'opponent' && ev.player === ctx.controller)) return false;
    return filterOn(w.becomesTarget);
  }
  if ('toLibrary' in w) return ev.kind === 'toLibrary';
  if ('sacrificed' in w) return ev.kind === 'sacrificed' && ev.player === ctx.controller && filterOn(w.sacrificed);
  const whose = (p: PlayerId, w: 'you' | 'opponent') => (w === 'you') === (p === ctx.controller);
  if ('discards' in w) return ev.kind === 'discarded' && whose(ev.player, w.discards);
  if ('leavesWithoutDying' in w) return ev.kind === 'leaves' && filterOn(w.leavesWithoutDying);
  if ('attackTriggers' in w) return ev.kind === 'attackTriggered' && filterOn(w.attackTriggers);
  if ('mills' in w) return ev.kind === 'milled' && ev.n > 0 && whose(ev.player, w.mills);
  if ('countersPut' in w) return ev.kind === 'countersPut' && ev.counter === w.kind && ev.player === ctx.controller && filterOn(w.countersPut);
  if ('step' in w) return ev.kind === 'step' && ev.step === w.step && (w.whose === 'any' || s.active === ctx.controller);
  return false;
}

/** A Saga's chapter ability triggers as lore counters put on it reach its number (714.2b). */
function chapterReached(s: GameState, chapter: number, ev: GameEventKind, ctx: Context): boolean {
  if (ev.kind !== 'countersPut' || ev.counter !== 'lore' || ev.object !== ctx.source) return false;
  const now = s.objects[ev.object]?.counters.lore ?? 0;
  return now >= chapter && now - ev.n < chapter;
}

/** A Saga's final chapter number (714.2c). */
export const finalChapter = (s: GameState, o: GameObject) => Math.max(0, ...(s.setup.cards[o.card]?.script?.triggered ?? []).map((t) => t.chapter ?? 0));

/** Reports an event: every matching triggered ability on the battlefield, and every delayed one, waits to go on the stack. */
export function fire(s: GameState, ev: GameEventKind): void {
  const v = view(s);
  // "That much" (counters put), or a cast spell's mana value as it was cast ("that spell's mana value").
  const spellValue = ev.kind === 'cast' && s.objects[ev.object] ? manaValue(s.setup.cards[s.objects[ev.object]!.card]!.manaCost) : undefined;
  const facts: EventFacts = eventFacts({
    ...('object' in ev ? { eventObject: ev.object } : {}),
    ...(ev.kind === 'becomesTarget' ? { eventSource: ev.by } : {}),
    ...(ev.kind === 'countersPut' ? { eventAmount: ev.n } : spellValue !== undefined ? { eventAmount: spellValue } : {}),
    ...(ev.kind === 'attackTriggered' ? { eventAbility: ev.ability } : {}),
  });
  const consider = (t: TriggeredAbility, ctx: Context, self: boolean | undefined) => {
    if (t.chapter !== undefined) return chapterReached(s, t.chapter, ev, ctx);
    if (!eventMatches(s, v, t.when, self, ev, ctx)) return false;
    if (t.onlyIf && !holds(s, v, t.onlyIf, ctx)) return false;
    if (t.if && !holds(s, v, t.if, ctx)) return false; // 603.4: the intervening "if" is checked as it triggers
    return true;
  };
  const attackTriggered: GameEventKind[] = [];
  // "When you cast this spell" (storm, 702.40): the spell's own cast trigger, from the stack.
  const spell = ev.kind === 'cast' ? s.objects[ev.object] : undefined;
  if (spell) for (const { key, ability } of triggeredAbilities(v, spell)) {
    if (!ability.self || !('cast' in ability.when) || !consider(ability, { controller: spell.controller, source: spell.id, ...facts }, true)) continue;
    s.pendingTriggers.push({ controller: spell.controller, source: spell.id, sourceName: v(spell).name, card: spell.card, ability, key, ...facts });
  }
  for (const id of s.zones.battlefield) {
    const o = s.objects[id]!;
    for (const { key, ability, grantor } of triggeredAbilities(v, o)) {
      const g = grantor ? { grantor } : {};
      if (!consider(ability, { controller: o.controller, source: o.id, ...facts, ...g }, ability.self)) continue;
      // "Whenever one or more …": the events that happen at once make one trigger.
      if (ability.oneOrMore && s.pendingTriggers.some((p) => p.source === o.id && p.key === key)) continue;
      // "This ability triggers only once each turn."
      const once = `trigger:${o.id}:${key}`;
      if (ability.oncePerTurn) { if (s.activatedThisTurn[once]) continue; s.activatedThisTurn[once] = 1; }
      s.pendingTriggers.push({ controller: o.controller, source: o.id, sourceName: v(o).name, card: o.card, ability, key, ...facts, ...g });
      // Firebender Ascension: an attacking creature's own ability triggering as it attacks.
      if (ev.kind === 'attacks' && ev.object === o.id) attackTriggered.push({ kind: 'attackTriggered', object: o.id, ability });
    }
  }
  for (const e of attackTriggered) fire(s, e);
  s.delayed.forEach((d, k) => {
    if (d.done || (d.untilTurn !== undefined && s.turn > d.untilTurn)) return;
    if (d.about && (!('object' in ev) || ev.object !== d.about)) return;
    if (!consider(d.ability, { controller: d.controller, source: d.source, ...facts }, false)) return;
    if (!d.repeats) d.done = true; // "When that creature dies this turn": once
    s.pendingTriggers.push({ controller: d.controller, source: d.source, sourceName: d.sourceName, card: d.card, ability: d.ability, key: `delayed${k}`, ...facts });
  });
}
