/**
 * What an AI seat may know (technical design, "AI seats and providers"): the one way a provider sees
 * the game. It holds the state privately and gives out only what the seat may see: the board with its
 * own hand, the log with its own private lines, its own deck, and the opponent's cards once public. A
 * provider never gets the state itself, so no prompt can show its model more than the seat may know.
 */
import type { GameState, PlayerId, Printed } from '../../engine/types';
import { other } from '../../engine/types';
import type { Question } from './questions';
import { questionText } from './questions';
import type { ChatLine } from './seat';
import { costText, logLines, seatView } from './view';

export class Seen {
  readonly #s: GameState;
  readonly me: PlayerId;
  constructor(s: GameState, me: PlayerId) { this.#s = s; this.me = me; }

  get opponent(): PlayerId { return other(this.me); }
  /** A player's name in this game. */
  name(p: PlayerId): string { return this.#s.setup.players[p].name; }
  get turn(): number { return this.#s.turn; }
  /** The number of events in the log so far: where a chat line or a cut falls. */
  get events(): number { return this.#s.events.length; }
  /** Which state of the game this is: the same decision has the same `seq`. */
  get seq(): number { return this.#s.seq; }

  /** The board as the seat may see it. */
  board(): string { return seatView(this.#s, this.me); }
  /** The log from event `from` to `to` as the seat may see it, with the chat lines given. */
  log(chat: ChatLine[], from: number, to: number): string[] { return logLines(this.#s, this.me, chat, from, to); }
  /** The question in words, with its numbered options. */
  question(q: Question): string { return questionText(this.#s, q); }

  /** Every distinct card the seat owns (its deck, and any beyond it in a test position) and every token, by name, one line each. */
  ownCards(): string {
    const mine = new Set([...this.#s.setup.players[this.me].deck, ...owned(this.#s)[this.me]]);
    const byName = new Map<string, Printed>();
    for (const [id, c] of Object.entries(this.#s.setup.cards)) if (!byName.has(c.name) && (mine.has(id) || c.token)) byName.set(c.name, c);
    return [...byName.keys()].sort().map((n) => cardLine(byName.get(n)!)).join('\n');
  }

  /**
   * The opponent's cards seen so far, one line each with rules text: each card the opponent owns, not
   * also the seat's, whose name has stood in a public log line or on the board as the seat sees it.
   */
  opponentCards(): string[] {
    const s = this.#s, opp = this.opponent, own = owned(s);
    const publicText = [...s.events.map((e) => e.text), this.board()].join('\n');
    const mine = new Set([...s.setup.players[this.me].deck, ...own[this.me]].map((id) => s.setup.cards[id]!.name));
    const byName = new Map<string, Printed>();
    for (const id of [...s.setup.players[opp].deck, ...own[opp]]) { const c = s.setup.cards[id]!; if (!c.token && !mine.has(c.name) && !byName.has(c.name)) byName.set(c.name, c); }
    return [...byName.keys()].filter((n) => namedIn(n, publicText)).sort().map((n) => cardLine(byName.get(n)!));
  }
}

/** Whether a card's name stands in a text on its own: "Sokka" isn't named in "Sokka, Lateral Strategist". */
export const namedIn = (name: string, text: string): boolean => new RegExp(`(^|[^\\w])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w,])`).test(text);

/** What the seat `me` may know of state `s`. */
export const seen = (s: GameState, me: PlayerId): Seen => new Seen(s, me);

/** The cards each player owns in this state, by card id: a game's are its decks, a test position's may be more. */
function owned(s: GameState): Record<PlayerId, string[]> {
  const out: Record<PlayerId, string[]> = { p1: [], p2: [] };
  for (const o of Object.values(s.objects)) out[o.owner].push(o.card);
  return out;
}

/** One card: name, cost, type line, power/toughness, rules text. */
function cardLine(c: Printed): string {
  const type = [...c.supertypes, ...c.types].join(' ') + (c.subtypes.length ? ` — ${c.subtypes.join(' ')}` : '');
  const pt = c.power !== undefined ? ` · ${c.power}/${c.toughness}` : '';
  const cost = costText(c.manaCost);
  return `${c.name}${cost ? ` · ${cost}` : ''} · ${type}${c.token ? ' (token)' : ''}${pt}${c.text ? ` · ${c.text.replace(/\s*\n\s*/g, ' / ')}` : ''}`;
}
