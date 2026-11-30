/**
 * Claude's seat (v3.5 implementation plan, M1 task 5): turns each of the seat's decisions into a
 * question, asks the brain (the API, or the stand-in in tests), checks the answer with the engine,
 * and keeps a record of every decision. M1's handling of a refused answer: one retry with the
 * engine's reason, then the safe default, both recorded (M2 adds the step-by-step fallback).
 *
 * Questions with a single possible answer (only Pass) are answered without a call; the app will put
 * the timing mask on those (scratchpad D5), and the measurement script simulates it.
 */
import { answer } from '../../engine/engine';
import type { GameState, PlayerId } from '../../engine/types';
import { combatAhead, type Move } from '../controller';
import type { Reply } from './client';
import type { Persona } from './personas';
import { request, system, turnText, withReply, withTurn, type Block, type Conversation, type ToolResult } from './prompt';
import { ask, questionText, safeDefault, toChoice, type Answer, type Question } from './questions';
import { eventsSince, seatView } from './view';

/** Whatever answers a request: the API client, or the stand-in. */
export type Brain = (body: ReturnType<typeof request>) => Promise<Reply>;

/** One decision of Claude's seat, for the decision record (the material for hill-climbing). */
export interface DecisionRecord {
  turn: number;
  step: string;
  kind: string;
  /** asked: Claude answered; skipped: only one answer; default: M1 doesn't ask this kind; retried / fallback: a refusal happened. */
  how: 'asked' | 'skipped' | 'default' | 'retried' | 'fallback';
  question?: string;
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

export function newSeat(s: GameState, me: PlayerId, persona: Persona): Seat {
  return { me, persona, system: system(s.setup, me, persona), conversation: { messages: [] }, eventsSeen: 0, pending: [], records: [] };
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
  const text = turnText({ events: eventsSince(s, seat.eventsSeen), board: seatView(s, seat.me), question });
  seat.eventsSeen = s.events.length;
  const rec: DecisionRecord = { ...base, how: 'asked', question, ...(q.kind === 'priority' || q.kind === 'mulligan' ? { options: q.options.length } : {}), choice: safeDefault(s), calls: 0, ms: 0, cost: 0, usage: [] };
  seat.conversation = withTurn(seat.conversation, text, seat.pending);
  seat.pending = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const reply = await brain(request(seat.persona.model, seat.system, seat.conversation));
    rec.calls++; rec.ms += reply.ms; rec.cost += reply.cost; rec.usage!.push(reply.usage);
    seat.conversation = withReply(seat.conversation, reply.content);
    const call = chooseCall(reply.content);
    const verdict = call ? check(s, q, call.input) : { why: 'Answer with the choose tool' };
    if (call) {
      rec.answer = call.input;
      if (call.input.reasoning) rec.reasoning = call.input.reasoning;
      if (call.input.say) rec.say = call.input.say;
    }
    const said = sayText(reply.content);
    if (said) rec.say = rec.say ? `${rec.say} ${said}` : said;
    // Every tool call gets a result: `choose` its verdict, `say` a plain "said".
    const results = (verdict: string) => toolUses(reply.content).map((t) => ({ toolUseId: t.id, result: t.name === 'choose' ? verdict : 'said' }));
    if ('choice' in verdict) {
      rec.choice = verdict.choice;
      seat.pending = results('accepted');
      seat.records.push(rec);
      return verdict.choice;
    }
    (rec.refusals ??= []).push(verdict.why);
    if (attempt === 0) {
      // Retry once with the reason: as the refused call's result, or as text when there was no call.
      rec.how = 'retried';
      seat.conversation = withTurn(seat.conversation, `Your answer was refused: ${verdict.why}. Answer the same question again.`, results(`refused: ${verdict.why}`));
    } else {
      seat.pending = results(`refused: ${verdict.why}; the app chose for you`);
    }
  }
  rec.how = 'fallback';
  seat.records.push(rec);
  return rec.choice; // the safe default
}

const toolUses = (content: Block[]) => content.filter((b): b is Extract<Block, { type: 'tool_use' }> => b.type === 'tool_use');

/** What Claude said with the `say` tool in a reply, if anything. */
const sayText = (content: Block[]): string => toolUses(content).filter((t) => t.name === 'say').map((t) => (t.input as { text?: string }).text ?? '').join(' ').trim();
