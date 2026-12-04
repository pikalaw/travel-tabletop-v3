/**
 * Prompt version 11: version 10, with the decks named in the system text: the three packets of each
 * player's deck, and how Claude's were picked (by Claude, with its reason; by its opponent; at
 * random). Before it, Claude saw every card of both decks but not which packets they came from, so
 * it couldn't say what it was playing when asked. And the pick may leave the game a note, with the
 * remind tool, when the past games show something about the opponent that matters in play; the
 * note is in the same line. Only when it matters: no note is the usual answer.
 */
import type { DeckNames } from '../prompt';
import { PICK as PICK_V10 } from './v10';

export * from './v10';
export const VERSION = 'v11';

const list = (names: readonly string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names.join(''));

export const PICK = {
  ...PICK_V10,
  history: `${PICK_V10.history} If these games show something about your opponent that will matter in how you play this game, not only in what you pick (how they play, not just which packets they bring), you may also call the remind tool with one short note to yourself; you'll see it during the game. Most picks need no note: leave it out unless it matters.`,
};

export const DECKS = (d: DeckNames): string => {
  const how = d.pick?.by === 'claude' ? `You picked them before the game${d.pick.reasoning ? `, for this reason: "${d.pick.reasoning.replace(/[.!]+$/, '')}"` : ''}.`
    : d.pick?.by === 'person' ? 'Your opponent picked them for you.'
      : d.pick?.by === 'random' ? 'They were picked at random.' : '';
  const note = d.pick?.by === 'claude' && d.pick.note ? ` Your note to yourself from the pick: "${d.pick.note}"` : '';
  return `The decks: yours is three packets of 20 cards, ${list(d.mine)}. ${how} Your opponent's is ${list(d.theirs)}.${note}`.replace(/ {2}/g, ' ');
};
