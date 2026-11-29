/**
 * The shared-device principles (PRD, "Players and the shared device"), each checked over whole random
 * games rather than one example, so a later change that breaks one fails here.
 */
import { describe, expect, it } from 'vitest';
import { proposedSplit } from '../src/engine/combat';
import { characteristics } from '../src/engine/characteristics';
import { attackCandidates, legalActions } from '../src/engine/engine';
import type { Choice, GameState, PlayerId } from '../src/engine/types';
import { current, newGame, passEmptyWindow, stopsHere, submit, type Game } from '../src/host/controller';
import { deck, setup } from './engine-support';

/** Keeps, plays a land, casts its biggest creature, attacks with everything, never blocks. */
function player(s: GameState): Choice {
  const d = s.decision!;
  switch (d.kind) {
    case 'mulligan': return { kind: 'keep' };
    case 'priority': {
      const acts = legalActions(s);
      const casts = acts.filter((c): c is Choice & { kind: 'cast' } => c.kind === 'cast');
      casts.sort((a, b) => characteristics(s, s.objects[b.object]!).power - characteristics(s, s.objects[a.object]!).power);
      return acts.find((c) => c.kind === 'play') ?? casts[0] ?? { kind: 'pass' };
    }
    case 'attackers': return { kind: 'attack', attackers: attackCandidates(s) };
    case 'blockers': return { kind: 'block', blocks: [] };
    case 'damage': return { kind: 'damage', assign: proposedSplit(s, s.objects[d.attacker]!) };
    case 'discard': return { kind: 'discard', cards: s.zones[`${d.player}.hand`].slice(0, d.count) };
    default: throw new Error(`unexpected decision ${d.kind}`);
  }
}

/** Every game along the way, decision by decision, until someone wins or `limit` decisions. */
function games(seed: number, limit = 400): Game[] {
  let g = newGame(setup(deck('mountain', ['ogre', 'giant', 'goblin']), deck('forest', ['bear', 'rhino'])), seed);
  const out = [g];
  for (let i = 0; i < limit && current(g).decision; i++) {
    const next = submit(g, player(current(g)));
    if ('refused' in next) throw new Error(next.refused);
    out.push((g = next));
  }
  return out;
}

/** The same state with each player's hand and library dealt again from the same cards: hidden facts changed, public ones kept. */
function reshuffled(s: GameState, seed: number): GameState {
  let r = seed;
  const zones = { ...s.zones };
  for (const p of ['p1', 'p2'] as PlayerId[]) {
    const hand = zones[`${p}.hand`], lib = zones[`${p}.library`];
    const all = [...hand, ...lib];
    for (let i = all.length - 1; i > 0; i--) { r = (r * 1103515245 + 12345) % 2147483648; const j = r % (i + 1); [all[i], all[j]] = [all[j]!, all[i]!]; }
    zones[`${p}.hand`] = all.slice(0, hand.length);
    zones[`${p}.library`] = all.slice(hand.length);
  }
  return { ...s, zones };
}

describe('the shared-device principles, over random games', () => {
  const runs = [1, 2, 3, 4, 5].map((seed) => games(seed));

  it('3: whether a player stops depends only on public facts', () => {
    for (const run of runs) {
      for (const [k, g] of run.entries()) {
        const s = current(g), t = reshuffled(s, k + 1);
        for (const p of ['p1', 'p2'] as PlayerId[]) expect(stopsHere(t, p)).toBe(stopsHere(s, p));
      }
    }
  });

  it('3 and 5: attackers and blockers are asked whenever combat reaches them', () => {
    for (const run of runs) {
      for (const g of run) {
        const s = current(g);
        if (s.step === 'attackers' && s.decision && s.decision.kind !== 'priority' && !s.zones.battlefield.some((id) => s.objects[id]!.attacking !== undefined)) {
          expect(s.decision).toEqual({ kind: 'attackers', player: s.active });
        }
      }
      // every turn past the mulligans declared attackers, even when nothing could attack
      const asked = new Set(run.map(current).filter((s) => s.decision?.kind === 'attackers').map((s) => s.turn));
      const turns = new Set(run.map(current).filter((s) => s.turn > 0 && ['main2', 'end'].includes(s.step)).map((s) => s.turn));
      for (const t of turns) expect(asked.has(t)).toBe(true);
    }
  });

  it('4: an empty window is passed only toward the same player\'s next question', () => {
    let passed = 0;
    for (const run of runs) {
      for (const g of run) {
        const d = current(g).decision;
        const after = passEmptyWindow(g);
        if (after === g) continue;
        passed++;
        expect(current(after).decision?.player).toBe(d?.player);
      }
    }
    expect(passed).toBeGreaterThan(0);
  });
});
