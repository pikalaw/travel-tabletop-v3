/**
 * Prompt version 13: version 11 (play and pick), with Claude knowing only its own deck, as in paper.
 * The system text's card reference holds its own cards and the tokens; its opponent's cards come in
 * each decision's message, each with its rules text, once it has been public (cast, played, on the
 * battlefield, in a graveyard or face up in exile). The deck line names its own packets, not its
 * opponent's. Before it (v1 to v12), Claude knew every card of both decks from the first turn.
 */
import type { DeckNames } from '../prompt';
import { DECKS as DECKS_V11, RULES as RULES_V11 } from './v11';

export * from './v11';
export const VERSION = 'v13';

const SENTENCE = 'The card reference below has every card\'s own rules text.';
if (!RULES_V11.includes(SENTENCE)) throw new Error('v13: the card reference sentence moved in v11');
export const RULES = RULES_V11.replace(SENTENCE, "The card reference below has the rules text of every card in your deck, and of every token. Your opponent's deck is hidden from you, as in paper Magic: each message lists their cards seen so far, with each one's rules text, once it has been public.");

/** The deck line: v11's, without the opponent's packets. */
export const DECKS = (d: DeckNames): string => DECKS_V11({ ...d, theirs: [] }).replace(/ Your opponent's is \.?/, '');

/** Only its own deck in the system text, and the opponent's cards seen so far in each message. */
export const HIDDEN_DECK = {
  reference: 'Card reference (every card in your deck, and every token):',
  seen: "Your opponent's cards seen so far:",
};
