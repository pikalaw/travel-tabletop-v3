/**
 * Claude's seat (v3.5 implementation plan, M1 task 5): turns each of the seat's decisions into a
 * question, asks the brain (the API, or the stand-in in tests), checks the answer with the engine,
 * and keeps a record of every decision. A refused answer gets one retry with the reason; refused
 * again, a question with numbered options is asked step by step (D6): the option, then its X, each
 * target, what its cost takes, one call each; failing that, the safe default. All of it recorded.
 *
 * Questions with a single possible answer (only Pass) are answered without a call; the app will put
 * the timing mask on those (scratchpad D5), and the measurement script simulates it.
 */
import { answer } from '../../engine/engine';
import type { GameState, PlayerId } from '../../engine/types';
import { combatAhead, type Move } from '../controller';
import type { Reply } from './client';
import type { Persona } from './personas';
import type { Prompt } from './prompts';
import { noAnswer, PROMPT, request, system, turnText, withReply, withTurn, type Block, type Conversation, type ToolResult } from './prompt';
import { ask, questionText, safeDefault, toChoice, type Answer, type Question } from './questions';
import { eventsSince, seatView } from './view';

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

/** Past this many tokens of input, a call's conversation is compacted before the next (D27). */
export const COMPACT_TOKENS = 100_000;

export interface Seat {
  me: PlayerId;
  persona: Persona;
  system: Block[];
  conversation: Conversation;
  /** Index into the game's events where Claude's next "since your last decision" starts. */
  eventsSeen: number;
  /** The results of Claude's last tool calls, which open the next message. */
  pending: ToolResult[];
  records: DecisionRecord[];
  /** The chat, both ways, oldest first (seats saved before M6 have none). */
  chat?: ChatLine[];
  /** The person's lines Claude hasn't been sent yet: they open its next message (D20). */
  inbox?: string[];
  /** What the chat replies cost, in dollars: decisions keep theirs in their records. */
  chatCost?: number;
  /** The last call's input passed COMPACT_TOKENS: the next call starts the conversation afresh (D27). */
  compactDue?: boolean;
  /** How many times the conversation was compacted: a rewind can't reach back past one. */
  compactions?: number;
  /** Claude's side just before its last decision, so an undo back through that one pass can put it back (D18, revised). */
  mark?: SeatMark;
  /** The persona's line at the end of every message (from prompt v6), fixed with the system text; seats begun before have none. */
  reminder?: string;
}

/**
 * Claude's side just before a decision: where its conversation stood (it only grows, so a length
 * is enough), the tool results it still owed, how far into the log it had read, and its chat.
 */
export interface SeatMark { record: number; messages: number; pending: ToolResult[]; eventsSeen: number; inbox: string[]; chat: number; compactDue: boolean; compactions: number }

/** Notes Claude's side before a decision (the driver does, before each). */
export function markBefore(seat: Seat): void {
  seat.mark = {
    record: seat.records.length, messages: seat.conversation.messages.length, pending: [...seat.pending], eventsSeen: seat.eventsSeen,
    inbox: [...(seat.inbox ?? [])], chat: (seat.chat ?? []).length, compactDue: !!seat.compactDue, compactions: seat.compactions ?? 0,
  };
}

/** Whether Claude's last decision can be taken back: it was a pass that was played, nothing has been asked since, and its conversation wasn't compacted after. */
export function canRewind(seat: Seat | undefined): boolean {
  const m = seat?.mark;
  const last = seat?.records.at(-1);
  if (!seat || !m || !last || last.undone || m.record !== seat.records.length - 1) return false;
  return (last.choice.kind === 'pass' || last.choice.kind === 'passAhead') && (seat.compactions ?? 0) === m.compactions && seat.conversation.messages.length >= m.messages;
}

/**
 * Takes back Claude's last decision, a pass (D18, revised): its side as it was before, so it's asked
 * again and the next call starts with the same bytes (the cache still holds them). The chat since
 * stays in the chat, and reaches Claude again with its next message. `s` is the game after the undo.
 * The decision record stays, marked undone. Returns false, changing nothing, when it can't.
 */
export function rewind(seat: Seat, s: GameState): boolean {
  if (!canRewind(seat)) return false;
  const m = seat.mark!;
  seat.conversation = { messages: seat.conversation.messages.slice(0, m.messages) };
  seat.pending = m.pending;
  seat.eventsSeen = Math.min(m.eventsSeen, s.events.length);
  seat.compactDue = m.compactDue;
  const heardSince = (seat.chat ?? []).slice(m.chat).map((l) => (l.from === seat.me ? `(you said) ${l.text}` : `${s.setup.players[l.from].name}: ${l.text}`));
  seat.inbox = [...m.inbox, ...heardSince];
  seat.records.at(-1)!.undone = true;
  delete seat.mark;
  return true;
}

export function newSeat(s: GameState, me: PlayerId, persona: Persona, prompt: Prompt = PROMPT): Seat {
  const reminder = prompt.PERSONA?.reminder(persona.short);
  return { me, persona, system: system(s.setup, me, persona, prompt), conversation: { messages: [] }, eventsSeen: 0, pending: [], records: [], chat: [], inbox: [], chatCost: 0, ...(reminder ? { reminder } : {}) };
}

/** The person's line to Claude: in the chat at once, and sent with Claude's next call. */
export function hear(seat: Seat, s: GameState, from: PlayerId, text: string): void {
  (seat.chat ??= []).push({ from, text, at: s.events.length, turn: s.turn });
  (seat.inbox ??= []).push(`${s.setup.players[from].name}: ${text}`);
}

const inputTokens = (u: Reply['usage']) => u.input_tokens + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);

/**
 * Starts the conversation afresh when it has grown too long (D27): the next message carries the
 * whole game's log from the start and the recent chat in place of the old exchanges. One call at
 * full price; the cache takes over again from there. Returns the note that opens that message.
 */
function compactIfDue(seat: Seat, s: GameState): string {
  if (!seat.compactDue) return '';
  seat.compactDue = false;
  seat.compactions = (seat.compactions ?? 0) + 1;
  seat.conversation = { messages: [] };
  seat.pending = [];
  seat.eventsSeen = 0;
  // The chat before the lines still to be sent, which follow in the message as usual.
  const chat = seat.chat ?? [];
  const recent = chat.slice(0, chat.length - (seat.inbox?.length ?? 0)).slice(-20).map((l) => `${s.setup.players[l.from].name}: ${l.text}`);
  return ['Your conversation so far was compacted to save space. Below is everything that has happened in this game from the start.', recent.length ? `The recent chat:\n${recent.join('\n')}` : ''].filter(Boolean).join('\n\n');
}

/** Notes a call's usage: past COMPACT_TOKENS of input, the conversation is compacted before the next call. */
const noteSize = (seat: Seat, r: Reply) => { if (inputTokens(r.usage) > COMPACT_TOKENS) seat.compactDue = true; };

/**
 * Claude's reply to the person's chat when no question is open (M6): one call with what happened
 * since and the chat, answered with "say" (or nothing). Returns what Claude said, or null.
 */
export async function reply(seat: Seat, s: GameState, brain: Brain): Promise<string | null> {
  const inbox = seat.inbox ?? [];
  if (!inbox.length) return null;
  const opening = compactIfDue(seat, s);
  const events = eventsSince(s, seat.eventsSeen);
  seat.eventsSeen = s.events.length;
  seat.inbox = [];
  const text = [opening, turnText({ events, chat: inbox, board: '', question: 'No question for you now: reply with the say tool if you like.', reminder: seat.reminder })].filter(Boolean).join('\n\n');
  seat.conversation = withTurn(seat.conversation, text, seat.pending);
  const r = await brain(request(seat.persona.model, seat.system, seat.conversation));
  seat.chatCost = (seat.chatCost ?? 0) + r.cost;
  noteSize(seat, r);
  seat.conversation = withReply(seat.conversation, r.content);
  seat.pending = toolUses(r.content).map((u) => ({ toolUseId: u.id, result: u.name === 'say' ? 'said' : 'not now: no question is open' }));
  const said = sayText(r.content) || ((chooseCall(r.content)?.input.say ?? '').trim());
  if (!said) return null;
  (seat.chat ??= []).push({ from: seat.me, text: said, at: s.events.length, turn: s.turn });
  return said;
}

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
  const opening = compactIfDue(seat, s);
  const chat = seat.inbox ?? [];
  seat.inbox = [];
  const text = [opening, turnText({ events: eventsSince(s, seat.eventsSeen), chat, board, question, reminder: seat.reminder })].filter(Boolean).join('\n\n');
  seat.eventsSeen = s.events.length;
  const rec: DecisionRecord = { ...base, how: 'asked', question, board, ...(q.kind === 'priority' || q.kind === 'mulligan' ? { options: q.options.length } : {}), choice: safeDefault(s), calls: 0, ms: 0, cost: 0, usage: [] };
  // One call: the text goes out after the results of Claude's last tool calls; every call in the reply gets a result next time.
  let results = seat.pending;
  const once = async (message: string) => {
    seat.conversation = withTurn(seat.conversation, message, results);
    const reply = await brain(request(seat.persona.model, seat.system, seat.conversation));
    rec.calls++; rec.ms += reply.ms; rec.cost += reply.cost; rec.usage!.push(reply.usage);
    noteSize(seat, reply);
    seat.conversation = withReply(seat.conversation, reply.content);
    const call = chooseCall(reply.content);
    if (call?.input.reasoning && !rec.reasoning) rec.reasoning = call.input.reasoning;
    if (call?.input.say) rec.say = rec.say ? `${rec.say} ${call.input.say}` : call.input.say;
    const said = sayText(reply.content);
    if (said) rec.say = rec.say ? `${rec.say} ${said}` : said;
    // `choose` gets its verdict, `say` a plain "said".
    const answered = (verdict: string) => { results = toolUses(reply.content).map((u) => ({ toolUseId: u.id, result: u.name === 'choose' ? verdict : 'said' })); };
    return { input: call?.input, answered, stopReason: reply.stopReason };
  };
  const done = (how: DecisionRecord['how'], choice: Move, answered: (v: string) => void) => {
    rec.how = how; rec.choice = choice; answered('accepted');
    seat.pending = results; seat.records.push(rec);
    return choice;
  };

  let message = text;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { input, answered, stopReason } = await once(message);
    if (input) rec.answer = input;
    const verdict = input ? check(s, q, input) : { why: noAnswer(stopReason) };
    if ('choice' in verdict) return done(attempt ? 'retried' : 'asked', verdict.choice, answered);
    (rec.refusals ??= []).push(verdict.why);
    answered(`refused: ${verdict.why}`);
    rec.how = 'retried';
    // Retry once with the reason: as the refused call's result, or as text when there was no call.
    message = `Your answer was refused: ${verdict.why}. Answer the same question again.`;
  }

  // The step-by-step fallback (D6): the option first, then each thing it needs, one call each.
  const steps = stepwise(q, rec.refusals!.at(-1)!);
  if (steps) {
    const a: Answer = {};
    let ok = true;
    for (const step of steps(a)) {
      const { input, answered, stopReason } = await once(step.ask);
      const why = input ? step.take(input, a) : noAnswer(stopReason);
      if (why) { (rec.refusals ??= []).push(why); answered(`refused: ${why}`); ok = false; break; }
      answered('noted');
    }
    if (ok) {
      const verdict = check(s, q, a);
      if ('choice' in verdict) {
        rec.answer = a;
        rec.how = 'stepwise'; rec.choice = verdict.choice;
        seat.pending = results.map((r) => ({ ...r, result: 'accepted' })); seat.records.push(rec);
        return verdict.choice;
      }
      (rec.refusals ??= []).push(verdict.why);
    }
  }
  seat.pending = results.map((r) => (r.result === 'said' ? r : { ...r, result: `refused: ${rec.refusals!.at(-1)}; the app chose for you` }));
  rec.how = 'fallback';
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
