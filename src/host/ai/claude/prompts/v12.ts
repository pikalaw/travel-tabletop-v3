/**
 * Prompt version 12: version 11, with the review of a finished game (the Review button): Claude, in
 * its persona, reads the whole game with both hands open and writes the person a short review. Play
 * and the pick are version 11's.
 */
export * from './v11';
export const VERSION = 'v12';

/** The question that asks for a review; `person` is the player it's for. */
export const REVIEW = (person: string, me: string): string => `The game is over, and ${person} asked you for a review. Above is the whole game, with both players' hands and private lines open now that it's finished. Write ${person} a short review, in your persona's voice, with the say tool: the two or three moments that decided the game (a play, a missed play, a card held too long, a block or attack that cost them), each with what would have been better and why, and one habit worth working on. Name turns and cards. Be honest about your own play (${me}) too where it mattered. Under 150 words, plain sentences, no headings.`;
