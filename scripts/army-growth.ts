/**
 * The measurements for analysis/army-growth.md: how fast a deck puts creatures on the battlefield.
 * A scripted builder plays each deck against an opponent that does nothing: it plays a land each turn,
 * then casts whatever adds the most bodies (a creature, a token maker, an earthbend), costliest first,
 * and never attacks. It reports the builder's creature count at the start of each of its turns, averaged.
 * No AI model plays, and every choice comes from the game's seed, so the same command gives the same numbers:
 *   npx vite-node scripts/army-growth.ts <games> <deck> [<deck> …]
 * A deck is three packet ids joined by commas, or one packet id, played three times over.
 */
import { gameSetup } from '../src/cards/setup';
import { characteristics } from '../src/engine/characteristics';
import { activatedOf, answer, castCost, costChoices, legalActions, start, targetOptions } from '../src/engine/engine';
import type { Choice, GameState } from '../src/engine/types';
import { randomAnswer } from '../tests/random-player';

/** The builder's own turns measured. */
const TURNS = 10;
/** The opponent's deck; it never acts, so any deck does. */
const IDLE = ['js-lessons-1', 'js-learning-2', 'js-shrines'];
/** Text that puts a body on the battlefield besides the card itself. */
const BODY = /create[^.]*creature token|earthbend/i;

const mv = (s: GameState, card: string) =>
  s.setup.cards[card]!.manaCost.reduce((n, m) => n + (m.kind === 'generic' ? m.amount : m.kind === 'x' ? 0 : 1), 0);
const isLand = (s: GameState, id: string) => characteristics(s, s.objects[id]!).types.includes('Land');
const bodies = (s: GameState, card: string) => {
  const def = s.setup.cards[card]!;
  return (def.types.includes('Creature') ? 1 : 0) + (BODY.test(def.text) ? 1 : 0);
};

/** A cast or activation with its targets and costs filled in: the first legal of each, so it's repeatable. */
function complete(s: GameState, c: Choice): Choice {
  if (c.kind !== 'cast' && c.kind !== 'activate') return c;
  const p = s.decision!.player;
  const spell = s.setup.cards[s.objects[c.object]!.card]?.script?.spell;
  const first = (ts: { legal: string[] }[]) => ts.map((t) => (t.legal.length ? [t.legal[0]!] : []));
  if (c.kind === 'cast' && spell?.modes) return { ...c, modes: [0], targets: first(targetOptions(s, p, { ...c, modes: [0] })) };
  const cost = c.kind === 'cast' ? castCost(s, c.object, spell?.costOptions ? 0 : undefined) : activatedOf(s, c.object)[c.ability]!.cost;
  const k = costChoices(s, p, cost, c.object);
  const opts = targetOptions(s, p, c);
  return {
    ...c,
    ...(spell?.costOptions ? { cost: 0 } : {}),
    ...(k.sacrifice ? { sacrificing: k.sacrifice.options.slice(0, k.sacrifice.count) } : {}),
    ...(k.discard ? { discarding: k.discard.options.slice(0, k.discard.count) } : {}),
    ...(opts.length ? { targets: first(opts) } : {}),
    ...(s.setup.cards[s.objects[c.object]!.card]!.manaCost.some((m) => m.kind === 'x') ? { x: 2 } : {}),
  };
}

/** The builder's answers, best first: a later one is tried when an earlier one is refused. */
function builder(s: GameState): Choice[] {
  const d = s.decision!;
  const hand = s.zones['p1.hand'];
  switch (d.kind) {
    case 'mulligan': {
      const lands = hand.filter((id) => isLand(s, id)).length;
      return [s.players.p1.mulligans < 1 && (lands < 2 || lands > 5) ? { kind: 'mulligan' } : { kind: 'keep' }];
    }
    case 'bottom': return [{ kind: 'bottom', cards: [...hand].sort((a, b) => mv(s, s.objects[b]!.card) - mv(s, s.objects[a]!.card)).slice(0, d.count) }];
    case 'may': return [{ kind: 'yes' }];
    case 'attackers': return [{ kind: 'attack', attackers: [] }];
    case 'priority': break;
    default: return [randomAnswer(s)];
  }
  if (s.active !== 'p1' || !['main1', 'main2'].includes(s.step) || s.zones.stack.length) return [{ kind: 'pass' }];
  const acts = legalActions(s);
  const casts = acts.flatMap((c): { c: Choice; v: number }[] => {
    if (c.kind === 'cast') { const card = s.objects[c.object]!.card; return [{ c, v: bodies(s, card) * 10 + mv(s, card) }]; }
    if (c.kind === 'activate' && BODY.test(activatedOf(s, c.object)[c.ability]!.text)) return [{ c, v: 10 }];
    return [];
  }).filter((x) => x.v >= 10).sort((a, b) => b.v - a.v);
  return [...acts.filter((c) => c.kind === 'play'), ...casts.map((x) => complete(s, x.c)), { kind: 'pass' }];
}

/** The opponent: keeps its hand, passes, never attacks or blocks. */
function idle(s: GameState): Choice {
  switch (s.decision!.kind) {
    case 'mulligan': return { kind: 'keep' };
    case 'priority': return { kind: 'pass' };
    case 'blockers': return { kind: 'block', blocks: [] };
    case 'attackers': return { kind: 'attack', attackers: [] };
    default: return randomAnswer(s);
  }
}

const creatures = (s: GameState) =>
  s.zones.battlefield.filter((id) => s.objects[id]!.controller === 'p1' && characteristics(s, s.objects[id]!).types.includes('Creature')).length;

/**
 * The average creature count at the start of each of the builder's turns (index 1 = its first turn),
 * and the standard error of the turn-8 average (how far it would move between runs of this many games).
 */
export function armyGrowth(packets: string[], games: number): { avg: number[]; se8: number; failed: string[] } {
  const sums: number[] = Array(TURNS + 1).fill(0);
  const at8: number[] = [];
  const failed: string[] = [];
  for (let g = 0; g < games; g++) {
    const seed = 1000 + g;
    try {
      let s = start(gameSetup({ p1: { name: 'Builder', packets }, p2: { name: 'Idle', packets: IDLE } }, 'p1'), seed);
      const seen = new Set<number>();
      for (let i = 0; i < 4000 && !s.result; i++) {
        const own = Math.ceil(s.turn / 2);
        if (s.active === 'p1' && s.step === 'main1' && !seen.has(own)) {
          if (own > TURNS) break;
          seen.add(own);
          sums[own]! += creatures(s);
          if (own === 8) at8.push(creatures(s));
        }
        let next: ReturnType<typeof answer> | undefined;
        for (const c of s.decision!.player === 'p1' ? builder(s) : [idle(s)]) { next = answer(s, c); if (!('refused' in next)) break; }
        if (!next || 'refused' in next) throw new Error(`no answer accepted at turn ${s.turn}, ${s.step}: ${next && 'refused' in next ? next.refused : ''}`);
        s = next;
      }
    } catch (e) { failed.push(`seed ${seed}: ${String(e).slice(0, 120)}`); }
  }
  const n = Math.max(games - failed.length, 1);
  const mean8 = at8.reduce((a, b) => a + b, 0) / Math.max(at8.length, 1);
  const sd8 = Math.sqrt(at8.reduce((a, b) => a + (b - mean8) ** 2, 0) / Math.max(at8.length - 1, 1));
  return { avg: sums.map((x) => +(x / n).toFixed(2)), se8: +(sd8 / Math.sqrt(Math.max(at8.length, 1))).toFixed(2), failed };
}

const games = Number(process.argv[2] ?? 20);
console.log(`deck | creatures at the start of the builder's turn 4, 6, 8, 10 | turn 8's standard error | games, failed (${games} each)`);
for (const deck of process.argv.slice(3)) {
  const ids = deck.split(',');
  const r = armyGrowth(ids.length === 1 ? [ids[0]!, ids[0]!, ids[0]!] : ids, games);
  console.log(`${deck} | ${[4, 6, 8, 10].map((t) => r.avg[t]!.toFixed(2)).join(' ')} | ±${r.se8.toFixed(2)} | ${games}, ${r.failed.length}${r.failed.length ? ` (${r.failed[0]})` : ''}`);
}
