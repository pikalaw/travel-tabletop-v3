/**
 * Prompt version 14: version 13, with a paragraph on a stalled board. In a 53-turn game (Lawrence
 * against Iroh) neither side attacked for 40 turns; Iroh waited ("patience costs nothing") with his
 * library 12 cards shorter, and lost to the attack that came. A stall isn't a draw: the library and
 * life totals say who it favours.
 */
import { RULES as RULES_V13 } from './v13';

export * from './v13';
export const VERSION = 'v14';

export const RULES = `${RULES_V13}

A stalled board, where neither side can attack well, is not a draw. Count the clock: the player whose library runs out first loses at their next draw from it, and the board shows each library's size. If waiting favours your opponent, look for a way to break the stall before it runs out: an attack that forces blocks, removal on a key blocker, or building toward an attack with everything. If it favours you, waiting is a plan.`;
