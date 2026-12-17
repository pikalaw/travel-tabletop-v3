/** Every prompt version by name, for runs that compare them head to head (M3). The seat plays the newest unless told otherwise. */
import type { DeckNames } from '../prompt';
import type { PickTexts } from '../../packets';
import * as v1 from './v1';
import * as v2 from './v2';
import * as v3 from './v3';
import * as v4 from './v4';
import * as v5 from './v5';
import * as v6 from './v6';
import * as v7 from './v7';
import * as v8 from './v8';
import * as v9 from './v9';
import * as v10 from './v10';
import * as v11 from './v11';
import * as v12 from './v12';
import * as v13 from './v13';
import * as v14 from './v14';

/**
 * `PERSONA`, from v6: where the persona goes, last in the system text and a line at the end of each
 * decision. Without it (v1 to v5) the play text opens the system text and nothing is restated.
 * `DECKS`, from v11: the packets of each player's deck, and how Claude's were picked, in the system text.
 * v12 also carried the question for a finished game's review, a feature since removed; its play is v11's.
 * `HIDDEN_DECK`, from v13: Claude's own deck in the system text, its opponent's cards in each message once public.
 * v14 adds a paragraph to RULES on a stalled board: count the libraries, and break a stall that favours the opponent.
 *   Measured and not adopted (context-engineering.md, Experiment 6): it counted the clock but played as v13.
 */
export interface Prompt {
  VERSION: string; RULES: string; APP: string; ANSWERING: string; NOTATION: string;
  PERSONA?: { system: (play: string, who: string) => string; reminder: (short: string) => string };
  DECKS?: (d: DeckNames) => string;
  HIDDEN_DECK?: { reference: string; seen: string };
  /** The packet pick's texts (from v5). */
  PICK?: PickTexts;
}
export const PROMPTS: Record<string, Prompt> = { v1, v2, v3, v4, v5, v6, v7, v8, v9, v10, v11, v12, v13, v14 };
