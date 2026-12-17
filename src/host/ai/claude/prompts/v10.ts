/**
 * Prompt version 10: version 9, with the packet pick showing each packet as the packet guide does
 * (src/cards/guide.ts): its counts (creatures, flyers, reach, removal, tempo, average mana value),
 * its theme, and a few written sentences on how it plays, its answers and what troubles it, in
 * place of a line counted from keywords. Only the pick changes; play is version 9's.
 * docs/context-engineering.md has the experiment that compared the two.
 */
import { PICK as PICK_V9 } from './v9';

export * from './v9';
export const VERSION = 'v10';

export const PICK = {
  ...PICK_V9,
  question: `Question (packets): before the game, build your deck: choose 3 different packets of 20 cards each (your opponent picks theirs without seeing yours). Each packet below is described: its colours, its counts (creatures; flyers and reach among them; removal, which deals with a creature for good; tempo, which deals with one for a while: airbending, bouncing, tapping, countering; and the average mana value of its spells), its theme, and how it plays, its answers and what troubles it. Answer with two fields: "options", the 3 packet numbers, and "option", 1 to play first or 2 to draw first if you win the coin flip; e.g. {"options": [4, 17, 30], "option": 1}.`,
  described: true,
};
