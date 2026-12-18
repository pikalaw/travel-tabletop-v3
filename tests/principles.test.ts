/**
 * The shared-device principles (PRD, "Players and the shared device"), each checked over whole random
 * games rather than one example, so a later change that breaks one fails here.
 */
import { describe, expect, it } from 'vitest';
import { proposedSplit } from '../src/engine/combat';
import { characteristics } from '../src/engine/characteristics';
import { attackCandidates, blockCandidates, legalActions } from '../src/engine/engine';
import { passMeaning } from '../src/ui/model';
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

/** Where a check failed, to find it again: the game's seed, the decision's number, its turn, step and question. */
const where = (seed: number, k: number, s: GameState) => `game seed ${seed}, decision ${k}: turn ${s.turn}, ${s.step}, ${s.decision ? `${s.decision.player} asked ${s.decision.kind}` : 'no question'}, stack ${s.zones.stack.length}`;

describe('the shared-device principles, over random games', () => {
  const runs = [1, 2, 3, 4, 5].map((seed) => ({ seed, games: games(seed) }));

  it('3: whether a player stops depends only on public facts', () => {
    for (const { seed, games: run } of runs) {
      for (const [k, g] of run.entries()) {
        const s = current(g), t = reshuffled(s, k + 1);
        for (const p of ['p1', 'p2'] as PlayerId[]) expect(stopsHere(t, p), `${where(seed, k, s)}: whether ${p} stops changed when only hidden cards moved`).toBe(stopsHere(s, p));
      }
    }
  });

  it('5: a declaration is asked only with a legal choice, and an empty one is announced by the Pass before it', () => {
    let announced = 0;
    for (const { seed, games: run } of runs) {
      for (const [k, g] of run.entries()) {
        const s = current(g);
        const d = s.decision;
        if (d?.kind === 'attackers') expect(attackCandidates(s).length, `${where(seed, k, s)}: asked to attack with nothing that can`).toBeGreaterThan(0);
        if (d?.kind === 'blockers') expect(blockCandidates(s).length, `${where(seed, k, s)}: asked to block with nothing that can`).toBeGreaterThan(0);
        if (d?.kind !== 'priority' || s.zones.stack.length) continue;
        // The windows where Pass says what comes: after attackers, and the active player's main 1.
        if (s.step === 'attackers' && !blockCandidates(s).length) { expect(passMeaning(s), `${where(seed, k, s)}: Pass should announce no blocks`).toBe('nothing can block'); announced++; }
        if (s.step === 'main1' && d.player === s.active && !attackCandidates(s).length) { expect(passMeaning(s), `${where(seed, k, s)}: Pass should announce no attacks`).toMatch(/nothing can attack/); announced++; }
      }
    }
    expect(announced, 'no game reached a window where Pass announces no attacks or blocks: the check tested nothing').toBeGreaterThan(0);
  });

  it('4: an empty window is passed only toward the same player\'s next question', () => {
    let passed = 0;
    for (const { seed, games: run } of runs) {
      for (const [k, g] of run.entries()) {
        const d = current(g).decision;
        const after = passEmptyWindow(g);
        if (after === g) continue;
        passed++;
        expect(current(after).decision?.player, `${where(seed, k, current(g))}: an empty window was passed toward ${current(after).decision?.player}'s question`).toBe(d?.player);
      }
    }
    expect(passed, 'no game passed an empty window: the check tested nothing').toBeGreaterThan(0);
  });
});
