/** Random games with real packets, for Claude's seat tests: every state along the way. */
import { packetPlayable } from '../../src/cards/coverage';
import { pool } from '../../src/cards/pool';
import { gameSetup } from '../../src/cards/setup';
import type { GameState } from '../../src/engine/types';
import { newGame } from '../../src/host/controller';
import { playOut } from '../random-player';

const PLAYABLE = pool.packets.filter(packetPlayable);

/** Every state of a random game between two random three-packet decks. */
export function randomGameStates(seed: number, limit = 600): GameState[] {
  const order = [...PLAYABLE].sort((a, b) => ((a.id.length * seed + a.id.charCodeAt(3)) % 101) - ((b.id.length * seed + b.id.charCodeAt(3)) % 101));
  const setup = gameSetup({ p1: { name: 'Lawrence', packets: order.slice(0, 3).map((p) => p.id) }, p2: { name: 'Claire', packets: order.slice(3, 6).map((p) => p.id) } }, seed % 2 ? 'p1' : 'p2');
  return playOut(newGame(setup, seed), limit).states;
}
