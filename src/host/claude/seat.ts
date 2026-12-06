/**
 * Claude's seat (v3.5 implementation plan, M1 task 5): turns each of the seat's decisions into a
 * question, asks the brain (the API, or the stand-in in tests), checks the answer with the engine,
 * and keeps a record of every decision. Claude keeps no conversation between decisions: each one is
 * asked in a single message, the game's log so far as its seat may see it, then the board, its
 * reminder and the question (docs/context-engineering.md, experiment 3c). A refused answer gets one retry with the reason; refused
 * again, a question with numbered options is asked step by step (D6): the option, then its X, each
 * target, what its cost takes, one call each; failing that, the safe default. All of it recorded.
 *
 * Questions with a single possible answer (only Pass) are answered without a call; the app will put
 * the timing mask on those (scratchpad D5), and the measurement script simulates it.
 */
import { answer } from '../../engine/engine';
import { other, type GameState, type PlayerId } from '../../engine/types';
import { combatAhead, type Move } from '../controller';
import type { Reply } from './client';
import type { Persona } from './personas';
import type { Prompt } from './prompts';
import { GAME_CACHE, noAnswer, PROMPT, request, system, withReply, withTurn, type Block, type Conversation, type DeckNames, type ToolResult } from './prompt';
import { ask, questionText, safeDefault, toChoice, type Answer, type Question } from './questions';
import { logLines, reviewLines, seatView } from './view';

/** Whatever answers a request: the API client, or the stand-in. */
export type Brain = (body: ReturnType<typeof request>) => Promise<Reply>;

/** One decision of Claude's seat, for the decision record (the material for hill-climbing). */
export interface DecisionRecord {
  /** When Claude was asked (ms since 1970); records saved before timestamps have none. */
  at?: number;
  turn: number;
  step: string;
  kind: string;
  /** asked: Claude answered; skipped: only one answer; default: no question for this kind; retried: answered on the retry; stepwise: answered step by step after two refusals; fallback: the safe default after refusals. */
  how: 'asked' | 'skipped' | 'default' | 'retried' | 'stepwise' | 'fallback';
  question?: string;
  /** The board as Claude saw it, for judging the decision later (M3: mistakes need the position). */
  board?: string;
  options?: number;
  reasoning?: string;
  answer?: Answer;
  refusals?: string[];
  choice: Move;
  say?: string;
  /** A change to Claude's reminder in this decision: the line set, with the turn and the log's length then, or null when cleared. */
  reminder?: { text: string; turn: number; at: number } | null;
  calls: number;
  ms: number;
  cost: number;
  usage?: Reply['usage'][];
  /** Never played: the person took back a move while Claude decided (D18). */
  undone?: boolean;
}

/** One line of the chat between Claude and the person (M6), public to both. */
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
  system: Block[];
  records: DecisionRecord[];
  /** The chat, both ways, oldest first (seats saved before M6 have none). */
  chat?: ChatLine[];
  /** The person's lines Claude hasn't answered: a chat reply is due while there are any. */
  inbox?: string[];
  /** What the chat replies cost, in dollars: decisions keep theirs in their records. */
  chatCost?: number;
  /** Its review of the finished game (prompt v12): written once, so the Review button is then off. */
  review?: { text: string; at: number; cost: number };
  /** Claude's side just before its last decision, so an undo back through that one pass can put it back (D18, revised). */
  mark?: SeatMark;
  /** The persona's line at the end of every message (prompts v6 and v7), fixed with the system text; other seats have none. */
  personaLine?: string;
  /**
   * Where the log stood at each earlier call (events and chat lines): the log goes as one block per
   * stretch between calls, the same blocks every time, so the cache holds all but the newest.
   */
  cuts?: { events: number; chat: number }[];
  /** Seats begun before v8 kept a conversation: kept for the record, no longer sent. */
  conversation?: Conversation;
  /** Lines for debugging (`SystemLine`), oldest first. */
  systemLines?: SystemLine[];
}

/** Notes a line for debugging. */
export function note(seat: Seat, s: GameState, text: string): void {
  (seat.systemLines ??= []).push({ at: s.events.length, turn: s.turn, time: Date.now(), text });
}

/** Claude's side just before a decision: how many records it had, the person's lines unanswered, and the chat's length. */
export interface SeatMark { record: number; inbox: string[]; chat: number }

/** Notes Claude's side before a decision (the driver does, before each). */
export function markBefore(seat: Seat): void {
  seat.mark = { record: seat.records.length, inbox: [...(seat.inbox ?? [])], chat: (seat.chat ?? []).length };
}

/** Whether Claude's last decision can be taken back: it was a pass that was played, and nothing has been asked since. */
export function canRewind(seat: Seat | undefined): boolean {
  const m = seat?.mark;
  const last = seat?.records.at(-1);
  if (!seat || !m || !last || last.undone || m.record !== seat.records.length - 1) return false;
  return last.choice.kind === 'pass' || last.choice.kind === 'passAhead';
}

/**
 * Takes back Claude's last decision, a pass (D18, revised). Claude keeps no conversation, so there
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

export function newSeat(s: GameState, me: PlayerId, persona: Persona, prompt: Prompt = PROMPT, decks?: DeckNames): Seat {
  const personaLine = prompt.PERSONA?.reminder(persona.short);
  return { me, persona, system: system(s.setup, me, persona, prompt, decks), records: [], chat: [], inbox: [], chatCost: 0, cuts: [], ...(personaLine ? { personaLine } : {}) };
}

/** The person's line to Claude: in the chat at once, and owed a reply. */
export function hear(seat: Seat, s: GameState, from: PlayerId, text: string): void {
  (seat.chat ??= []).push({ from, text, at: s.events.length, turn: s.turn });
  (seat.inbox ??= []).push(`${s.setup.players[from].name}: ${text}`);
}

/** Claude's reminder in force: the last change to it in a decision that stood. */
export function reminderOf(seat: Seat): DecisionRecord['reminder'] {
  return [...seat.records].reverse().find((r) => !r.undone && r.reminder !== undefined)?.reminder ?? null;
}

const LOG_HEAD = 'The game so far, from its log, oldest first. Lines marked "(only you)" are what only you saw; the chat is in it where it was said.';

/**
 * The opening of each message: the log as Claude's seat sees it, one block per stretch between its
 * calls. Earlier blocks are the same bytes every time, and the last carries a breakpoint, so each
 * call reads the earlier log from the cache and writes only the new stretch. Notes this call's cut.
 */
function logBlocks(seat: Seat, s: GameState): Block[] {
  const chat = seat.chat ?? [];
  // An undo shortens the log: the stretches past it go, and are written again as it now stands.
  const cuts = (seat.cuts ?? []).filter((c) => c.events <= s.events.length && c.chat <= chat.length);
  const now = { events: s.events.length, chat: chat.length };
  const last = cuts.at(-1);
  if (!last || last.events !== now.events || last.chat !== now.chat) cuts.push(now);
  seat.cuts = cuts;
  const blocks: Block[] = [{ type: 'text', text: LOG_HEAD }];
  let from = { events: 0, chat: 0 };
  for (const to of cuts) {
    const text = logLines(s, seat.me, chat.slice(from.chat, to.chat), from.events, to.events).join('\n');
    if (text) blocks.push({ type: 'text', text });
    from = to;
  }
  blocks[blocks.length - 1] = { ...blocks[blocks.length - 1]!, cache_control: GAME_CACHE };
  return blocks;
}

/** One message: the log, then the board (if any), the reminder (if any) and the question. */
function messageFor(seat: Seat, s: GameState, board: string, question: string): Conversation {
  const reminder = reminderOf(seat);
  const tail = [board, reminder ? `Your reminder (set on turn ${reminder.turn}): ${reminder.text}` : '', question, seat.personaLine ?? ''].filter(Boolean).join('\n\n');
  return { messages: [{ role: 'user', content: [...logBlocks(seat, s), { type: 'text', text: tail }] }] };
}

/** A reminder Claude set in a reply, cut to size: its text, '' to clear, or undefined if it didn't. */
function remindIn(content: Block[]): string | undefined {
  const t = content.find((b) => b.type === 'tool_use' && b.name === 'remind') as Extract<Block, { type: 'tool_use' }> | undefined;
  return t ? String((t.input as { text?: unknown }).text ?? '').trim().slice(0, REMINDER_MAX) : undefined;
}

/** What each tool call in a reply gets back: `choose` its verdict, `say` and `remind` a plain note. */
const resultsFor = (content: Block[], verdict: string): ToolResult[] =>
  toolUses(content).map((u) => ({ toolUseId: u.id, result: u.name === 'choose' ? verdict : u.name === 'say' ? 'said' : 'noted' }));

/**
 * Claude's reply to the person's chat when no question is open (M6): one call with the log (the
 * chat in it), answered with "say" (or nothing). Returns what Claude said, or null.
 */
export async function reply(seat: Seat, s: GameState, brain: Brain): Promise<string | null> {
  if (!(seat.inbox ?? []).length) return null;
  seat.inbox = [];
  const r = await brain(request(seat.persona.model, seat.system, messageFor(seat, s, '', 'No question for you now: reply with the say tool if you like.')));
  seat.chatCost = (seat.chatCost ?? 0) + r.cost;
  const said = sayText(r.content) || ((chooseCall(r.content)?.input.say ?? '').trim());
  if (!said) return null;
  (seat.chat ??= []).push({ from: seat.me, text: said, at: s.events.length, turn: s.turn });
  return said;
}

/**
 * Claude's review of the finished game for the person (prompt v12): one call with the whole game,
 * the hands in `open` shown (session.reviewSees), answered with "say". Once per game: a seat with a
 * review returns it without asking again. Kept only as the seat's `review`, not in the chat, where it
 * would read as something said during the game. Returns the review, or null if Claude wrote none.
 */
export async function review(seat: Seat, states: readonly GameState[], open: readonly PlayerId[], brain: Brain, prompt: Prompt = PROMPT): Promise<string | null> {
  if (seat.review) return seat.review.text;
  const end = states[states.length - 1]!;
  const question = prompt.REVIEW?.(end.setup.players[other(seat.me)].name, end.setup.players[seat.me].name);
  if (!question || !end.result) return null;
  const game = `The game, start to end:\n${reviewLines(states, seat.chat ?? [], open).join('\n')}`;
  const r = await brain(request(seat.persona.model, seat.system, { messages: [{ role: 'user', content: [{ type: 'text', text: game }, { type: 'text', text: [question, seat.personaLine ?? ''].filter(Boolean).join('\n\n') }] }] }));
  seat.chatCost = (seat.chatCost ?? 0) + r.cost;
  const said = sayText(r.content);
  if (!said) return null;
  seat.review = { text: said, at: end.events.length, cost: r.cost }; // its one copy: not a chat line
  return said;
}

/** An answer without its reasoning and words: what was asked of the engine. */
const answerOnly = (a: Answer & { reasoning?: string; say?: string }) => { const { reasoning: _r, say: _s, ...rest } = a; return rest; };

/** Questions with only one possible answer. */
const onlyAnswer = (q: Question): Move | null => (q.kind === 'priority' && q.options.length === 1 ? q.options[0]!.choice : null);

/** Claude's tool call in a reply: its id and input, or null if it didn't use `choose`. */
function chooseCall(content: Block[]): { id: string; input: Answer & { reasoning?: string } } | null {
  const t = content.find((b) => b.type === 'tool_use' && b.name === 'choose') as Extract<Block, { type: 'tool_use' }> | undefined;
  return t ? { id: t.id, input: t.input as Answer & { reasoning?: string } } : null;
}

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

/** Claude's answer to the seat's current decision. Mutates the seat (conversation, records). */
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
  const question = questionText(s, q);
  const board = seatView(s, seat.me);
  seat.inbox = []; // the chat goes with the decision, in the log
  const rec: DecisionRecord = { ...base, how: 'asked', question, board, ...(q.kind === 'priority' || q.kind === 'mulligan' ? { options: q.options.length } : {}), choice: safeDefault(s), calls: 0, ms: 0, cost: 0, usage: [] };
  // The decision's own exchange: its message, then (on a refusal) the reason and the question again.
  let conversation = messageFor(seat, s, board, question);
  let results: ToolResult[] = [];
  let first = true;
  const once = async (message: string) => {
    if (!first) conversation = withTurn(conversation, message, results);
    first = false;
    const reply = await brain(request(seat.persona.model, seat.system, conversation));
    rec.calls++; rec.ms += reply.ms; rec.cost += reply.cost; rec.usage!.push(reply.usage);
    conversation = withReply(conversation, reply.content);
    const call = chooseCall(reply.content);
    if (call?.input.reasoning && !rec.reasoning) rec.reasoning = call.input.reasoning;
    // What Claude says with this reply: a retry usually says it again, so the latest stands, not each.
    const says = [call?.input.say, sayText(reply.content)].filter(Boolean).join(' ');
    if (says) rec.say = says;
    const remind = remindIn(reply.content);
    if (remind !== undefined) rec.reminder = remind ? { text: remind, turn: s.turn, at: s.events.length } : null;
    const answered = (verdict: string) => { results = resultsFor(reply.content, verdict); };
    return { input: call?.input, answered, stopReason: reply.stopReason };
  };
  const done = (how: DecisionRecord['how'], choice: Move, answered: (v: string) => void) => {
    rec.how = how; rec.choice = choice; answered('accepted');
    seat.records.push(rec);
    return choice;
  };

  let message = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const { input, answered, stopReason } = await once(message);
    if (input) rec.answer = input;
    const verdict = input ? check(s, q, input) : { why: noAnswer(stopReason) };
    if ('choice' in verdict) return done(attempt ? 'retried' : 'asked', verdict.choice, answered);
    note(seat, s, input ? `Claude's answer to "${q.kind}" refused (attempt ${attempt + 1}): ${JSON.stringify(answerOnly(input))}: ${verdict.why}` : `Claude gave no answer to "${q.kind}" (attempt ${attempt + 1}, stop: ${stopReason})`);
    (rec.refusals ??= []).push(verdict.why);
    answered(`refused: ${verdict.why}`);
    rec.how = 'retried';
    // Retry once with the reason: as the refused call's result, or as text when there was no call.
    message = `Your answer was refused: ${verdict.why}. Answer the same question again.`;
  }

  // The step-by-step fallback (D6): the option first, then each thing it needs, one call each.
  const steps = stepwise(q, rec.refusals!.at(-1)!);
  if (steps) {
    note(seat, s, `Asking Claude "${q.kind}" step by step`);
    const a: Answer = {};
    let ok = true;
    for (const step of steps(a)) {
      const { input, answered, stopReason } = await once(step.ask);
      const why = input ? step.take(input, a) : noAnswer(stopReason);
      if (why) { note(seat, s, `Step refused: ${input ? JSON.stringify(answerOnly(input)) : `no answer (stop: ${stopReason})`}: ${why}`); (rec.refusals ??= []).push(why); answered(`refused: ${why}`); ok = false; break; }
      answered('noted');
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

const toolUses = (content: Block[]) => content.filter((b): b is Extract<Block, { type: 'tool_use' }> => b.type === 'tool_use');

/** What Claude said with the `say` tool in a reply, if anything. */
const sayText = (content: Block[]): string => toolUses(content).filter((t) => t.name === 'say').map((t) => (t.input as { text?: string }).text ?? '').join(' ').trim();
