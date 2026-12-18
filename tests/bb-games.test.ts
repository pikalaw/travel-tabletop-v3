/**
 * Whole games with the real Beginner Box decks: random play, every player decision answered at
 * random among legal answers, never breaks an invariant and always replays exactly.
 *
 * A failing game is logged with its seed (tests/setup-properties.ts); BB_SEED or JS_SEED plays one
 * seed's game again.
 */
import { describe, it } from 'vitest';
import fc from 'fast-check';
import { pool } from '../src/cards/pool';
import { gameSetup } from '../src/cards/setup';
import { packetPlayable } from '../src/cards/coverage';
import { newGame } from '../src/host/controller';
import { expectReplays, playOut } from './random-player';

const BB = pool.packets.filter((p) => p.name.startsWith('Avatar BB:'));
/** Every packet whose cards are all supported: the Beginner Box decks and the Jumpstart packets scripted so far. */
const PLAYABLE = pool.packets.filter(packetPlayable);

describe('random games with Beginner Box decks', () => {
  it('never break an invariant, and replay exactly', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 2 ** 31 }), (seed) => {
      const order = [...BB].sort((a, b) => ((a.id.charCodeAt(0) * seed) % 97) - ((b.id.charCodeAt(0) * seed) % 97));
      const packets = { p1: order.slice(0, 3).map((p) => p.id), p2: order.slice(3, 6).map((p) => p.id) };
      const setup = gameSetup({ p1: { name: 'Lawrence', packets: packets.p1 }, p2: { name: 'Claire', packets: packets.p2 } }, seed % 2 ? 'p1' : 'p2');
      const g = playOut(newGame(setup, seed), 1500);
      expectReplays(g);
    }), { numRuns: Number(process.env.BB_RUNS ?? 12), ...(process.env.BB_SEED ? { examples: [[Number(process.env.BB_SEED)]], numRuns: 1 } : {}) });
  }, 300_000);
});

describe('random games with any playable packets', () => {
  it('never break an invariant, and replay exactly', () => {
    fc.assert(fc.property(fc.integer({ min: 0, max: 2 ** 31 }), (seed) => {
      const order = [...PLAYABLE].sort((a, b) => ((a.id.length * 31 + a.id.charCodeAt(a.id.length - 1) * seed) % 101) - ((b.id.length * 31 + b.id.charCodeAt(b.id.length - 1) * seed) % 101));
      const packets = { p1: order.slice(0, 3).map((p) => p.id), p2: order.slice(3, 6).map((p) => p.id) };
      const setup = gameSetup({ p1: { name: 'Lawrence', packets: packets.p1 }, p2: { name: 'Claire', packets: packets.p2 } }, seed % 2 ? 'p1' : 'p2');
      const g = playOut(newGame(setup, seed), 1500);
      expectReplays(g);
    }), { numRuns: Number(process.env.JS_RUNS ?? 12), ...(process.env.JS_SEED ? { examples: [[Number(process.env.JS_SEED)]], numRuns: 1 } : {}) });
  }, 300_000);
});
