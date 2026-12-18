/**
 * Random play for whole-game tests: every decision answered at random among legal answers, from the
 * game's own seeded source, so a game is reproducible from its seed. Shared by the random-game tests
 * and Claude's seat tests.
 */
import { attackers as attacking, proposedSplit } from '../src/engine/combat';
import { characteristics } from '../src/engine/characteristics';
import { isDeepStrictEqual } from 'node:util';
import { activatedOf, answer, attackCandidates, blockCandidates, castCost, costChoices, legalActions, start, targetOptions, triggerTargetOptions } from '../src/engine/engine';
import { checkInvariants } from '../src/engine/invariants';
import { randomInt } from '../src/engine/state';
import type { Choice, GameState } from '../src/engine/types';
import { current, submit, type Game } from '../src/host/controller';

/** A random answer, from the game's own seeded source; `playOut` replaces one refused as a whole. */
export function randomAnswer(s: GameState): Choice {
  const r = structuredClone(s);
  const n = (k: number) => randomInt(r, k);
  const pick = <T,>(xs: readonly T[]): T => xs[n(xs.length)]!;
  const some = <T,>(xs: readonly T[], max = xs.length): T[] => xs.filter(() => n(2) === 0).slice(0, max);
  const d = s.decision!;
  switch (d.kind) {
    case 'mulligan': return s.players[d.player].mulligans < 1 ? pick(legalActions(s)) : { kind: 'keep' };
    case 'bottom': case 'discard': return { kind: d.kind, cards: s.zones[`${d.player}.hand`].slice(0, d.count) };
    case 'legend': case 'may': case 'payOrElse': return pick(legalActions(s));
    case 'priority': {
      const c = pick(legalActions(s));
      if (c.kind !== 'cast' && c.kind !== 'activate') return c;
      const o = s.objects[c.object]!;
      const spell = s.setup.cards[o.card]?.script?.spell;
      if (c.kind === 'cast' && spell?.modes) {
        const m = n(spell.modes.options.length);
        const legal = targetOptions(s, d.player, { kind: 'cast', object: c.object, modes: [m] }).map((t) => t.legal);
        return { ...c, modes: [m], targets: legal.map((ts) => (ts.length ? [pick(ts)] : [])) };
      }
      // An additional-cost choice ("pay {4} or sacrifice …"): one at random, with a random sacrifice.
      const costs = c.kind === 'cast' ? spell?.costOptions : undefined;
      const cost = costs ? n(costs.length) : undefined;
      const choices = costChoices(s, d.player, c.kind === 'cast' ? castCost(s, c.object, cost) : activatedOf(s, c.object)[c.ability]!.cost, c.object);
      const some_ = (k: { options: string[]; count: number } | undefined) => (k ? [...k.options].sort(() => n(3) - 1).slice(0, k.count) : undefined);
      const sacrificing = some_(choices.sacrifice), discarding = some_(choices.discard);
      const paying = { ...(cost !== undefined ? { cost } : {}), ...(sacrificing ? { sacrificing } : {}), ...(discarding ? { discarding } : {}) };
      const opts = targetOptions(s, d.player, c);
      const x = s.setup.cards[o.card]!.manaCost.some((m) => m.kind === 'x') ? n(4) : undefined;
      return { ...c, ...paying, ...(opts.length ? { targets: opts.map((t) => (t.legal.length ? [pick(t.legal)] : [])) } : {}), ...(x !== undefined ? { x } : {}) };
    }
    case 'attackers': return { kind: 'attack', attackers: some(attackCandidates(s)) };
    case 'blockers': {
      const menace = new Set(attacking(s).filter((a) => characteristics(s, a).keywords.includes('menace')).map((a) => a.id));
      return { kind: 'block', blocks: blockCandidates(s).flatMap(({ blocker, attackers }) => {
        const a = pick(attackers);
        return n(2) === 0 && !menace.has(a) ? [{ blocker, attacker: a }] : [];
      }) };
    }
    case 'damage': return { kind: 'damage', assign: proposedSplit(s, s.objects[d.attacker]!) };
    case 'triggerOrder': return { kind: 'order', triggers: d.triggers };
    case 'triggerTargets': return { kind: 'targets', targets: triggerTargetOptions(s).map((o) => (o.legal.length ? [pick(o.legal)] : [])) };
    case 'chooseColor': return { kind: 'color', color: pick(d.options) };
    case 'arrange': { const away = some(d.cards); return { kind: 'arrange', top: d.cards.filter((c) => !away.includes(c)), away }; }
    case 'choose': {
      if (d.max === undefined) return { kind: 'option', index: n(d.options.length) };
      // Up to `max` modes, at most one of each exclusive group.
      const seen = new Set<string>();
      const indices = d.options.map((_, i) => i).filter((i) => {
        const k = d.exclusive?.[i];
        if (n(2) || (k && seen.has(k))) return false;
        if (k) seen.add(k);
        return true;
      }).slice(0, d.max);
      return { kind: 'options', indices };
    }
    case 'distribute': {
      const amounts: Record<string, number> = {};
      for (let k = 0; k < d.total; k++) { const id = pick(d.options); amounts[id] = (amounts[id] ?? 0) + 1; }
      return { kind: 'distribute', amounts };
    }
    case 'castFree': {
      const c = pick(legalActions(s));
      if (c.kind !== 'cast') return c;
      const opts = targetOptions(s, d.player, c);
      const spell = s.setup.cards[s.objects[c.object]!.card]?.script?.spell;
      if (spell?.modes) return { kind: 'no' };
      return { ...c, ...(opts.length ? { targets: opts.map((t) => (t.legal.length ? [pick(t.legal)] : [])) } : {}) };
    }
    case 'pick': {
      if (d.orNone && n(2)) return { kind: 'pick', cards: [] };
      if (d.maxPower !== undefined) {
        // Keep creatures at random while their total power stays within the limit.
        let left = d.maxPower;
        return { kind: 'pick', cards: d.options.filter((id) => { const pw = characteristics(s, s.objects[id]!).power; if (n(2) || pw > left) return false; left -= pw; return true; }) };
      }
      const cards = some(d.options, d.max);
      return { kind: 'pick', cards: cards.length >= d.min ? cards : d.options.slice(0, d.min) };
    }
  }
}

export function playOut(g: Game, limit: number): Game {
  for (let i = 0; i < limit && !current(g).result; i++) {
    const s = current(g);
    let c = randomAnswer(s);
    const tried = answer(s, c);
    if ('refused' in tried) {
      // Random casts and blocks can be illegal as a whole (a mode without targets, menace): do nothing instead.
      const fallback: Partial<Record<string, Choice>> = { priority: { kind: 'pass' }, payOrElse: { kind: 'no' }, castFree: { kind: 'no' }, blockers: { kind: 'block', blocks: [] }, attackers: { kind: 'attack', attackers: [] } };
      const f = fallback[s.decision!.kind];
      if (!f) throw new Error(`refused ${JSON.stringify(c)} for ${JSON.stringify(s.decision)}: ${tried.refused}`);
      c = f;
    }
    const next = submit(g, c);
    if ('refused' in next) throw new Error(next.refused);
    g = next;
    const errs = checkInvariants(current(g));
    if (errs.length) throw new Error(`after choice ${i} (${JSON.stringify(c)}): ${errs.join('; ')}\n${current(g).events.slice(-8).map((e) => e.text).join('\n')}`);
  }
  return g;
}

/**
 * Replays a game's record from its seed and checks every state against the game's own, failing at the
 * first choice where they part, with what parts: the choice's number, turn, step, the question and the
 * choice, and which parts of the state differ (a whole-state diff alone doesn't say where it went wrong).
 */
export function expectReplays(g: Game): void {
  let s = start(g.record.setup, g.record.seed);
  const at = (i: number, why: string) => {
    const before = g.states[i]!, c = g.record.choices[i]!;
    return new Error(`replay parts from the game at choice ${i} of ${g.record.choices.length} (turn ${before.turn}, ${before.step}; ${before.decision?.player} asked ${before.decision?.kind}, answered ${JSON.stringify(c.choice)}): ${why}`);
  };
  if (!isDeepStrictEqual(s, g.states[0])) throw new Error(`replay parts from the game at its start: ${differences(s, g.states[0]!)}`);
  for (const [i, c] of g.record.choices.entries()) {
    const next = answer(s, c.choice);
    if ('refused' in next) throw at(i, `the choice was refused on replay: ${next.refused}`);
    if (!isDeepStrictEqual(next, g.states[i + 1])) throw at(i, differences(next, g.states[i + 1]!));
    s = next;
  }
}

/** Where two states differ: the top-level fields, and for objects and players, which ones and which of their fields. */
function differences(a: GameState, b: GameState): string {
  const out: string[] = [];
  const rec = a as unknown as Record<string, unknown>, other = b as unknown as Record<string, unknown>;
  for (const k of new Set([...Object.keys(rec), ...Object.keys(other)])) {
    if (isDeepStrictEqual(rec[k], other[k])) continue;
    if ((k === 'objects' || k === 'players') && rec[k] && other[k]) {
      const x = rec[k] as Record<string, Record<string, unknown>>, y = other[k] as Record<string, Record<string, unknown>>;
      for (const id of new Set([...Object.keys(x), ...Object.keys(y)])) {
        if (isDeepStrictEqual(x[id], y[id])) continue;
        const fields = x[id] && y[id] ? [...new Set([...Object.keys(x[id]), ...Object.keys(y[id])])].filter((f) => !isDeepStrictEqual(x[id]![f], y[id]![f])) : [x[id] ? 'missing in the game' : 'missing on replay'];
        out.push(`${k}.${id} (${fields.map((f) => `${f}: replay ${JSON.stringify(x[id]?.[f])?.slice(0, 120)} vs game ${JSON.stringify(y[id]?.[f])?.slice(0, 120)}`).join('; ')})`);
      }
    } else out.push(`${k}: replay ${JSON.stringify(rec[k])?.slice(0, 200)} vs game ${JSON.stringify(other[k])?.slice(0, 200)}`);
  }
  return out.slice(0, 12).join(' | ') || 'they differ, but no field shows it';
}
