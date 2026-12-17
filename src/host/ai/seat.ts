/**
 * An AI seat (technical design, "AI seats and providers"): turns each of the seat's decisions into a
 * question, asks the seat's brain (a provider: Claude, or the stand-in in tests), checks the answer
 * with the engine, and keeps a record of every decision. The brain never sees the game state, only
 * what the seat may know (`Seen`), and never decides what counts as an answer: a refused answer gets
 * one retry with the reason; refused again, a question with numbered options is asked step by step
 * (D6): the option, then its X, each target, what its cost takes, one call each; failing that, the
 * safe default. All of it recorded, the same way whichever provider plays.
 *
 * Questions with a single possible answer (only Pass) are answered without a call; the app puts the
 * timing mask on those (scratchpad D5), and the measurement script simulates it.
 */
import { answer } from '../../engine/engine';
import type { GameState, PlayerId } from '../../engine/types';
import { combatAhead, type Move } from '../controller';
import { playedBy, type Brain, type BrainState, type Decided, type Turn } from './brain';
import type { DeckNames } from './decks';
import type { Persona } from './personas';
import { ask, safeDefault, toChoice, type Answer, type Question } from './questions';
import { seen } from './seen';

/** One decision of an AI seat, for the decision record (the material for hill-climbing). */
export interface DecisionRecord {
  /** When the seat was asked (ms since 1970); records saved before timestamps have none. */
  at?: number;
  turn: number;
  step: string;
  kind: string;
  /** asked: the seat answered; skipped: only one answer; default: no question for this kind; retried: answered on the retry; stepwise: answered step by step after two refusals; fallback: the safe default after refusals. */
  how: 'asked' | 'skipped' | 'default' | 'retried' | 'stepwise' | 'fallback';
  question?: string;
  /** The board as the seat saw it, for judging the decision later (M3: mistakes need the position). */
  board?: string;
  options?: number;
  reasoning?: string;
  answer?: Answer;
  refusals?: string[];
  choice: Move;
  say?: string;
  /** A change to the seat's reminder in this decision: the line set, with the turn and the log's length then, or null when cleared. */
  reminder?: { text: string; turn: number; at: number } | null;
  calls: number;
  ms: number;
  cost: number;
  /** Each call's token report, as its provider gave it. */
  usage?: unknown[];
  /** Never played: the person took back a move while the seat decided (D18). */
  undone?: boolean;
}

/** One line of the chat between an AI seat and the person (M6), public to both. */
export interface ChatLine {
  from: PlayerId;
  text: string;
  /** Where it falls in the game's log: the number of events when it was said. */
  at: number;
  turn: number;
}

/** The most a reminder may hold. */
export const REMINDER_MAX = 200;

/**
 * A line for debugging, never shown on screen: an answer refused and why, a reply cut off, a fall
 * back to the safe default, an answer discarded by an undo, a failed call. Exported in the game
 * record's log among the game's lines, at `at` (the log's length then).
 */
export interface SystemLine { at: number; turn: number; time: number; text: string }

export interface Seat {
  me: PlayerId;
  persona: Persona;
  /** The provider's own state for this seat; seats saved before providers carry Claude's at the top level instead (`stateOf`). */
  brain?: BrainState;
  records: DecisionRecord[];
  /** The chat, both ways, oldest first (seats saved before M6 have none). */
  chat?: ChatLine[];
  /** The person's lines the seat hasn't answered: a chat reply is due while there are any. */
  inbox?: string[];
  /** What the chat replies cost, in dollars: decisions keep theirs in their records. */
  chatCost?: number;
  /** The seat just before its last decision, so an undo back through that one pass can put it back (D18, revised). */
  mark?: SeatMark;
  /** Lines for debugging (`SystemLine`), oldest first. */
  systemLines?: SystemLine[];
}

/** Fields a seat saved before providers kept at its top level: Claude's, moved into its state by `stateOf`. */
const SAVED_CLAUDE = ['system', 'cuts', 'personaLine', 'seenHead', 'conversation'] as const;

/**
 * The seat's provider state. A seat saved before providers is Claude's, its fields at the top level:
 * they move into a Claude state, with the persona's model, the first time it's asked.
 */
export function stateOf(seat: Seat): BrainState {
  if (seat.brain) return seat.brain;
  const old = seat as unknown as Record<string, unknown>;
  const data: Record<string, unknown> = { model: (seat.persona as { model?: string }).model ?? 'claude-sonnet-5-5' };
  for (const k of SAVED_CLAUDE) if (old[k] !== undefined) { data[k] = old[k]; delete old[k]; }
  return (seat.brain = { provider: 'claude', model: data.model as string, version: 'unrecorded', data });
}

/** Notes a line for debugging. */
export function note(seat: Seat, s: GameState, text: string): void {
  (seat.systemLines ??= []).push({ at: s.events.length, turn: s.turn, time: Date.now(), text });
}

/** The seat just before a decision: how many records it had, the person's lines unanswered, and the chat's length. */
export interface SeatMark { record: number; inbox: string[]; chat: number }

/** Notes the seat before a decision (the driver does, before each). */
export function markBefore(seat: Seat): void {
  seat.mark = { record: seat.records.length, inbox: [...(seat.inbox ?? [])], chat: (seat.chat ?? []).length };
}

/** Whether the seat's last decision can be taken back: it was a pass that was played, and nothing has been asked since. */
export function canRewind(seat: Seat | undefined): boolean {
  const m = seat?.mark;
  const last = seat?.records.at(-1);
  if (!seat || !m || !last || last.undone || m.record !== seat.records.length - 1) return false;
  return last.choice.kind === 'pass' || last.choice.kind === 'passAhead';
}

/**
 * Takes back the seat's last decision, a pass (D18, revised). The seat keeps no conversation, so there
 * is nothing to rewind but the record, marked undone (with any change to its reminder), and the
 * person's lines since, which are owed a reply again. Returns false, changing nothing, when it can't.
 */
export function rewind(seat: Seat, s: GameState): boolean {
  if (!canRewind(seat)) return false;
  const m = seat.mark!;
  const heardSince = (seat.chat ?? []).slice(m.chat).filter((l) => l.from !== seat.me).map((l) => `${s.setup.players[l.from].name}: ${l.text}`);
  seat.inbox = [...m.inbox, ...heardSince];
  seat.records.at(-1)!.undone = true;
  delete seat.mark;
  return true;
}

export function newSeat(s: GameState, me: PlayerId, persona: Persona, brain: Brain, decks?: DeckNames): Seat {
  const state = brain.start({ me, persona, seen: seen(s, me), decks });
  // The seat's copy of the persona says who plays it here, whoever the persona was written for.
  const { provider, model } = playedBy(state);
  return { me, persona: { ...persona, brain: { provider, model } }, brain: state, records: [], chat: [], inbox: [], chatCost: 0 };
}

/** The person's line to the seat: in the chat at once, and owed a reply. */
export function hear(seat: Seat, s: GameState, from: PlayerId, text: string): void {
  (seat.chat ??= []).push({ from, text, at: s.events.length, turn: s.turn });
  (seat.inbox ??= []).push(`${s.setup.players[from].name}: ${text}`);
}

/** The seat's reminder in force: the last change to it in a decision that stood. */
export function reminderOf(seat: Seat): DecisionRecord['reminder'] {
  return [...seat.records].reverse().find((r) => !r.undone && r.reminder !== undefined)?.reminder ?? null;
}

/** What one call is given: what the seat may know now, the chat, and its reminder. */
export function turnFor(seat: Seat, s: GameState, extra: Partial<Turn> = {}): Turn {
  const r = reminderOf(seat);
  return { seen: seen(s, seat.me), chat: seat.chat ?? [], reminder: r ? { text: r.text, turn: r.turn } : null, ...extra };
}

/**
 * The seat's reply to the person's chat when no question is open (M6): one call, the chat in the log.
 * Returns what it said, or null.
 */
export async function reply(seat: Seat, s: GameState, brain: Brain): Promise<string | null> {
  if (!(seat.inbox ?? []).length) return null;
  seat.inbox = [];
  const r = await brain.chat(stateOf(seat), turnFor(seat, s));
  seat.brain = r.state;
  seat.chatCost = (seat.chatCost ?? 0) + r.spend.dollars;
  if (!r.text) return null;
  (seat.chat ??= []).push({ from: seat.me, text: r.text, at: s.events.length, turn: s.turn });
  return r.text;
}

/** An answer without its reasoning and words: what was asked of the engine. */
const answerOnly = (a: Answer & { reasoning?: string; say?: string }) => { const { reasoning: _r, say: _s, ...rest } = a; return rest; };

/** Questions with only one possible answer. */
const onlyAnswer = (q: Question): Move | null => (q.kind === 'priority' && q.options.length === 1 ? q.options[0]!.choice : null);

/** Why the engine (or the question) refuses this answer, or null with the choice. */
function check(s: GameState, q: Question, a: Answer): { choice: Move } | { why: string } {
  const c = toChoice(q, a);
  if ('error' in c) return { why: c.error };
  if (c.kind === 'passAhead') {
    if (c.until === 'combat' && !combatAhead(s)) return { why: 'Combat is over this turn' };
    const r = answer(s, { kind: 'pass' });
    return 'refused' in r ? { why: r.refused } : { choice: c };
  }
  const r = answer(s, c);
  return 'refused' in r ? { why: r.refused } : { choice: c };
}

/** The seat's answer to its current decision. Mutates the seat (its provider state, records). */
export async function decide(seat: Seat, s: GameState, brain: Brain): Promise<Move> {
  const base = { at: Date.now(), turn: s.turn, step: s.step, kind: s.decision!.kind };
  const q = ask(s);
  if (!q) {
    const choice = safeDefault(s);
    seat.records.push({ ...base, how: 'default', choice, calls: 0, ms: 0, cost: 0 });
    return choice;
  }
  const only = onlyAnswer(q);
  if (only) {
    seat.records.push({ ...base, how: 'skipped', choice: only, calls: 0, ms: 0, cost: 0 });
    return only;
  }
  const view = seen(s, seat.me);
  const question = view.question(q);
  const board = view.board();
  seat.inbox = []; // the chat goes with the decision, in the log
  const rec: DecisionRecord = { ...base, how: 'asked', question, board, ...(q.kind === 'priority' || q.kind === 'mulligan' ? { options: q.options.length } : {}), choice: safeDefault(s), calls: 0, ms: 0, cost: 0, usage: [] };
  const turn = turnFor(seat, s, { question: { q, text: question } });
  // One call on this decision: the first, a retry with the reason (`refused`), or a step (`step`).
  const once = async (more: Pick<Turn, 'refused' | 'step'> = {}): Promise<Decided> => {
    const d = await brain.decide(stateOf(seat), { ...turn, ...more });
    seat.brain = d.state;
    rec.calls++; rec.ms += d.spend.ms; rec.cost += d.spend.dollars; rec.usage!.push(d.spend.usage);
    if (d.answer?.reasoning && !rec.reasoning) rec.reasoning = d.answer.reasoning;
    // What the seat says with this reply: a retry usually says it again, so the latest stands, not each.
    if (d.say) rec.say = d.say;
    if (d.reminder !== undefined) rec.reminder = d.reminder ? { text: d.reminder, turn: s.turn, at: s.events.length } : null;
    return d;
  };
  const done = (how: DecisionRecord['how'], choice: Move) => {
    rec.how = how; rec.choice = choice;
    seat.records.push(rec);
    return choice;
  };

  let refused: string | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    const d = await once(refused === undefined ? {} : { refused });
    const input = d.answer;
    if (input) rec.answer = input;
    const verdict = input ? check(s, q, input) : { why: d.noAnswer ?? 'No answer' };
    if ('choice' in verdict) return done(attempt ? 'retried' : 'asked', verdict.choice);
    note(seat, s, input ? `${seat.persona.name}'s answer to "${q.kind}" refused (attempt ${attempt + 1}): ${JSON.stringify(answerOnly(input))}: ${verdict.why}` : `${seat.persona.name} gave no answer to "${q.kind}" (attempt ${attempt + 1}: ${verdict.why})`);
    (rec.refusals ??= []).push(verdict.why);
    rec.how = 'retried';
    refused = verdict.why;
  }

  // The step-by-step fallback (D6): the option first, then each thing it needs, one call each.
  const steps = stepwise(q, rec.refusals!.at(-1)!);
  if (steps) {
    note(seat, s, `Asking ${seat.persona.name} "${q.kind}" step by step`);
    const a: Answer = {};
    let ok = true;
    for (const step of steps(a)) {
      const d = await once({ ...(refused !== undefined ? { refused } : {}), step: step.ask });
      refused = undefined; // after the first step, the last answer was a step taken
      const input = d.answer;
      const why = input ? step.take(input, a) : (d.noAnswer ?? 'No answer');
      if (why) { note(seat, s, `Step refused: ${input ? JSON.stringify(answerOnly(input)) : `no answer (${why})`}: ${why}`); (rec.refusals ??= []).push(why); ok = false; break; }
    }
    if (ok) {
      const verdict = check(s, q, a);
      if ('choice' in verdict) {
        rec.answer = a;
        rec.how = 'stepwise'; rec.choice = verdict.choice;
        seat.records.push(rec);
        return verdict.choice;
      }
      (rec.refusals ??= []).push(verdict.why);
    }
  }
  rec.how = 'fallback';
  note(seat, s, `Fell back to the safe default for "${q.kind}": ${JSON.stringify(rec.choice)}`);
  seat.records.push(rec);
  return rec.choice; // the safe default
}

/** One step of the fallback: what to ask, and how to take Claude's answer into the whole one (an error, or null). */
interface Step { ask: string; take: (input: Answer, into: Answer) => string | null }

/**
 * The steps of the fallback for a question with numbered options, or null where there is nothing
 * to split (attackers, blocks, amounts, an order: those go straight to the safe default). The steps
 * after the option depend on which option Claude takes, so they're generated as it answers.
 */
function stepwise(q: Question, why: string): ((a: Answer) => Iterable<Step>) | null {
  if (q.kind !== 'priority' && q.kind !== 'options') return null;
  const ids = (list: string[]) => list.join(', ');
  return function* (a: Answer) {
    yield {
      ask: `Your answer was refused twice (${why}). Let's take it one step at a time. First, only the number of the option you take: give "option" and nothing else.\n${q.options.map((o, i) => `  ${i + 1}. ${o.label}`).join('\n')}`,
      take: (input, into) => {
        if (input.option === undefined || !q.options[input.option - 1]) return `Give "option", from 1 to ${q.options.length}`;
        into.option = input.option;
        return null;
      },
    };
    const o = q.options[a.option! - 1]!;
    if (o.x !== undefined) {
      const max = o.x;
      yield {
        ask: `Option ${a.option}: now only "x", a whole number from 0 to ${max}.`,
        take: (input, into) => (input.x !== undefined && Number.isInteger(input.x) && input.x >= 0 && input.x <= max ? (into.x = input.x, null) : `Give "x", from 0 to ${max}`),
      };
    }
    for (const [k, sl] of (o.slots ?? []).entries()) {
      yield {
        ask: `Option ${a.option}, target ${k + 1} (${sl.text}): give "targets" with one list holding only this target's ids, from: ${ids(sl.legal)}.`,
        take: (input, into) => {
          const chosen = input.targets?.[0] ?? (sl.upTo ? [] : undefined); // an "up to" slot may take none
          if (!chosen || chosen.some((id) => !sl.legal.includes(id))) return `Give "targets": [[ids from ${ids(sl.legal)}]]`;
          (into.targets ??= []).push(chosen);
          return null;
        },
      };
    }
    for (const c of o.costs ?? []) {
      yield {
        ask: `Option ${a.option}: give "${c.kind}" with the ids its cost ${c.kind === 'tap' ? 'taps' : c.kind === 'sacrifice' ? 'sacrifices' : 'discards'}, from: ${ids(c.options)}.`,
        take: (input, into) => {
          const chosen = input[c.kind];
          if (!chosen || chosen.some((id) => !c.options.includes(id))) return `Give "${c.kind}" with ids from ${ids(c.options)}`;
          into[c.kind] = chosen;
          return null;
        },
      };
    }
  };
}
