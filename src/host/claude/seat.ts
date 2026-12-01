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
import { PROMPT, request, system, turnText, withReply, withTurn, type Block, type Conversation, type ToolResult } from './prompt';
import { ask, questionText, safeDefault, toChoice, type Answer, type Question } from './questions';
import { eventsSince, seatView } from './view';

/** Whatever answers a request: the API client, or the stand-in. */
export type Brain = (body: ReturnType<typeof request>) => Promise<Reply>;

/** One decision of Claude's seat, for the decision record (the material for hill-climbing). */
export interface DecisionRecord {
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
}

export function newSeat(s: GameState, me: PlayerId, persona: Persona, prompt: Prompt = PROMPT): Seat {
  return { me, persona, system: system(s.setup, me, persona, prompt), conversation: { messages: [] }, eventsSeen: 0, pending: [], records: [] };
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
  const base = { turn: s.turn, step: s.step, kind: s.decision!.kind };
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
  const text = turnText({ events: eventsSince(s, seat.eventsSeen), board, question });
  seat.eventsSeen = s.events.length;
  const rec: DecisionRecord = { ...base, how: 'asked', question, board, ...(q.kind === 'priority' || q.kind === 'mulligan' ? { options: q.options.length } : {}), choice: safeDefault(s), calls: 0, ms: 0, cost: 0, usage: [] };
  // One call: the text goes out after the results of Claude's last tool calls; every call in the reply gets a result next time.
  let results = seat.pending;
  const once = async (message: string) => {
    seat.conversation = withTurn(seat.conversation, message, results);
    const reply = await brain(request(seat.persona.model, seat.system, seat.conversation));
    rec.calls++; rec.ms += reply.ms; rec.cost += reply.cost; rec.usage!.push(reply.usage);
    seat.conversation = withReply(seat.conversation, reply.content);
    const call = chooseCall(reply.content);
    if (call?.input.reasoning && !rec.reasoning) rec.reasoning = call.input.reasoning;
    if (call?.input.say) rec.say = rec.say ? `${rec.say} ${call.input.say}` : call.input.say;
    const said = sayText(reply.content);
    if (said) rec.say = rec.say ? `${rec.say} ${said}` : said;
    // `choose` gets its verdict, `say` a plain "said".
    const answered = (verdict: string) => { results = toolUses(reply.content).map((u) => ({ toolUseId: u.id, result: u.name === 'choose' ? verdict : 'said' })); };
    return { input: call?.input, answered };
  };
  const done = (how: DecisionRecord['how'], choice: Move, answered: (v: string) => void) => {
    rec.how = how; rec.choice = choice; answered('accepted');
    seat.pending = results; seat.records.push(rec);
    return choice;
  };

  let message = text;
  for (let attempt = 0; attempt < 2; attempt++) {
    const { input, answered } = await once(message);
    if (input) rec.answer = input;
    const verdict = input ? check(s, q, input) : { why: 'Answer with the choose tool' };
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
      const { input, answered } = await once(step.ask);
      const why = input ? step.take(input, a) : 'Answer with the choose tool';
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
