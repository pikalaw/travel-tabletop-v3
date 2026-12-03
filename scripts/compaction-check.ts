/**
 * Does compacting a game's history change what Claude does? Takes a recorded game against Claude and
 * asks every decision from a turn on (10 by default) again, under the game's own persona and prompt
 * v5, with three histories:
 *   full:   the whole recorded conversation up to the decision;
 *   log:    turns before the cut replaced by a summary the app builds from the game's log, one line
 *           per turn, and everything from the cut on as recorded;
 *   claude: the same, with a summary Claude writes itself (one call, at the cut), asked to keep the
 *           board's story, what it knows of its opponent, its plans, and what the board won't show;
 *   facts:  Claude's summary asked for facts only: no plans or advice to itself;
 *   persona: Claude's summary with its plans made in its persona's style;
 *   logonly: no conversation at all: the whole game's log so far (the events and chat each message
 *           reported, and what Claude said), then the decision's own message;
 *   notes:  the same, with Claude's one-line reasoning for each of its answers in the log.
 * The log-only histories are built as one block per message, added at the end, with a breakpoint
 * on the last, so each decision's call reads the earlier log from the cache as a game would.
 * `--histories` picks which (full is always run, as the baseline).
 * Each decision is asked `repeats` times in each history. Claude isn't deterministic, so a summary's
 * cost is how much more its answers differ from the full history's than two full-history answers
 * differ from each other. Answers are compared as given (the option, attackers or blocks), without
 * the reasoning or words. Also counted: how often each history passes when it could act (a sign of
 * caution) and how often it attacks when asked to.
 *
 *   npx vite-node scripts/compaction-check.ts --game /tmp/g/game.json --from 10 --repeats 2 --budget 12
 *
 * The key comes from ANTHROPIC_API_KEY, or the file .claude-key (git-ignored). Never printed.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gameSetup } from '../src/cards/setup';
import type { PlayerId } from '../src/engine/types';
import { call, ClaudeError, Meter, type Reply } from '../src/host/claude/client';
import { persona as personaById } from '../src/host/claude/personas';
import { request, system, withCache, type Block, type Conversation } from '../src/host/claude/prompt';
import { PROMPTS } from '../src/host/claude/prompts';
import type { DecisionRecord, Seat } from '../src/host/claude/seat';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function args(): Record<string, string> {
  const out: Record<string, string> = {};
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i += 2) out[a[i]!.replace(/^--/, '')] = a[i + 1] ?? '';
  return out;
}

function key(): string {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY;
  return readFileSync(join(root, '.claude-key'), 'utf8').trim();
}

interface Recorded { spec: { names: Record<PlayerId, string>; packets: Record<PlayerId, string[]>; first: PlayerId; seats: Partial<Record<PlayerId, { kind: string; persona?: string }>> }; claude: { seats: Partial<Record<PlayerId, Seat>> } }
type Message = Conversation['messages'][number];
type History = 'full' | 'log' | 'claude' | 'facts' | 'persona' | 'logonly' | 'notes';
type Written = 'claude' | 'facts' | 'persona';
const WRITTEN: History[] = ['claude', 'facts', 'persona'];

const textOf = (m: Message) => m.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n\n');
/** The turn a message was sent in, from its board ("Turn 7, …"). */
const turnOf = (m: Message) => Number(/^Turn (\d+),/m.exec(textOf(m))?.[1] ?? 0);
/** The events a message reports since Claude's last decision. */
const eventsOf = (m: Message) => (textOf(m).split('\n\n').find((x) => x.startsWith('Since your last decision:'))?.split('\n').slice(1) ?? []).map((l) => l.replace(/^- /, ''));

/** A message without its tool results: at the cut, the calls they answer are gone with the summary. */
const withoutResults = (m: Message): Message => ({ ...m, content: m.content.filter((b) => b.type !== 'tool_result') });

/** The app's summary: one line per turn, from the events each message reported. */
function logSummary(before: Message[]): string {
  const turns = new Map<number, string[]>();
  for (const m of before.filter((x) => x.role === 'user')) {
    const t = turnOf(m);
    turns.set(t, [...(turns.get(t) ?? []), ...eventsOf(m)]);
  }
  return [...turns].filter(([, e]) => e.length).map(([t, e]) => `Turn ${t}: ${e.join('; ')}.`).join('\n');
}

const NOTE = (turn: number, how: string) => `Your conversation so far was compacted to save space. Turns 1 to ${turn - 1}, ${how}:`;

/** The answer as given, without its reasoning or words: what two answers must share to be the same. */
function answerOf(content: Block[]): string {
  const t = content.find((b) => b.type === 'tool_use' && b.name === 'choose') as Extract<Block, { type: 'tool_use' }> | undefined;
  if (!t) return 'none';
  const { reasoning: _r, say: _s, ...rest } = t.input as Record<string, unknown>;
  const norm = (v: unknown): unknown => (Array.isArray(v) ? v.map(norm).map((x) => JSON.stringify(x)).sort() : v);
  return JSON.stringify(Object.fromEntries(Object.entries(rest).sort().map(([k, v]) => [k, norm(v)])));
}

async function main() {
  const a = args();
  const g = JSON.parse(readFileSync(a.game!, 'utf8')) as Recorded;
  const from = Number(a.from ?? 10);
  const repeats = Number(a.repeats ?? 2);
  const meter = new Meter(Number(a.budget ?? 12));
  const k = key();
  const prompt = PROMPTS.v5!;
  const [me, seat] = Object.entries(g.claude.seats)[0] as [PlayerId, Seat];
  const persona = personaById(g.spec.seats[me]?.persona ?? 'teacher');
  const setup = gameSetup({ p1: { name: g.spec.names.p1, packets: g.spec.packets.p1 }, p2: { name: g.spec.names.p2, packets: g.spec.packets.p2 } }, g.spec.first);
  const sys = system(setup, me, persona, prompt);
  // Claude's thinking is bound to the conversation it was written in, and the system text here differs: it goes.
  const messages: Message[] = seat.conversation!.messages.map((m) => ({ ...m, content: m.content.filter((b) => (b as { type: string }).type !== 'thinking') }));
  const cut = messages.findIndex((m) => m.role === 'user' && turnOf(m) >= from);
  if (cut < 0) throw new Error(`the game's conversation never reaches turn ${from}`);
  // Every decision Claude was asked from the cut on, at the message that asked it.
  const decisions = seat.records.flatMap((r: DecisionRecord) => {
    if (!r.question || r.turn < from) return [];
    const at = messages.findIndex((m) => m.role === 'user' && textOf(m).includes(r.question!));
    return at >= cut ? [{ r, at }] : [];
  });
  const run = `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-compaction-${persona.id}`;
  console.log(`Run ${run}: ${decisions.length} decisions from turn ${from}, persona ${persona.id}, prompt v5, ${repeats} tries in each history`);

  // A request with an extra breakpoint on the given block of the last message (the end of the log).
  const ask = async (c: Conversation, logEnd?: number): Promise<Reply> => {
    const body = request(persona.model, sys, c);
    if (logEnd !== undefined) {
      const last = body.messages.at(-1)!;
      last.content = last.content.map((b, k) => (k === logEnd ? { ...b, cache_control: { type: 'ephemeral' as const } } : b));
    }
    return call(withCache(body, '5m'), { key: k, meter });
  };
  const before = messages.slice(0, cut);
  // Claude's own summary, written at the cut, after the last exchange before it.
  const lastCalls = (before.at(-1)!.content.filter((b) => b.type === 'tool_use') as Extract<Block, { type: 'tool_use' }>[]).map((b) => ({ type: 'tool_result' as const, tool_use_id: b.id, content: 'accepted' }));
  const histories = ['full', ...(a.histories ?? 'log,claude').split(',').filter((h) => h !== 'full')] as History[];
  const REQUEST: Record<Written, string> = {
    claude: "how the game has gone (life totals, what's been played and traded), what you know of your opponent's deck and habits, your plans, and anything you know that the board won't show you.",
    facts: "how the game has gone (life totals, what's been played and traded), what you know of your opponent's deck and habits, and anything you know that the board won't show you. Facts only: no plans and no advice to yourself.",
    persona: "how the game has gone (life totals, what's been played and traded), what you know of your opponent's deck and habits, anything you know that the board won't show you, and your plans, made as your persona plays.",
  };
  const written = async (w: Written) => {
    const r = await ask({ messages: [...before, { role: 'user', content: [...lastCalls, { type: 'text', text: `Before the game goes on: your conversation is about to be compacted to save space. Write, in plain text and under 300 words, what you need to keep playing well from here: ${REQUEST[w]} Don't use the tools.` }] }] });
    return r.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n').trim();
  };
  const summaries: Partial<Record<History, string>> = {};
  for (const h of histories) {
    if (h === 'log') summaries.log = `${NOTE(from, 'from the game\'s log')}\n${logSummary(before)}`;
    else if (WRITTEN.includes(h)) summaries[h] = `${NOTE(from, 'in your own summary')}\n${await written(h as Written)}`;
  }
  /** One log entry per message: the events and chat it reported, what Claude said, and with notes its reasoning. */
  const entryOf = (m: Message, notes: boolean): string => {
    if (m.role === 'user') {
      const parts = textOf(m).split('\n\n');
      const events = eventsOf(m);
      const chat = parts.find((x) => x.startsWith('Chat:'))?.split('\n').slice(1) ?? [];
      return [events.length ? `Turn ${turnOf(m)}: ${events.join('; ')}.` : '', ...chat.map((l) => `Chat, ${l}`)].filter(Boolean).join('\n');
    }
    const calls = m.content.filter((b) => b.type === 'tool_use') as Extract<Block, { type: 'tool_use' }>[];
    return calls.flatMap((b) => {
      const input = b.input as { text?: string; reasoning?: string };
      if (b.name === 'say' && input.text) return [`You said: ${input.text}`];
      if (b.name === 'choose' && notes && input.reasoning) return [`Your reasoning then: ${input.reasoning}`];
      return [];
    }).join('\n');
  };
  const LOG_HEAD = 'No conversation is kept between your decisions. The game so far, from its log, in order (what you said, and your past moves, are in it); then this decision.';
  const historyFor = (h: History, at: number): { c: Conversation; logEnd?: number } => {
    if (h === 'full') return { c: { messages: messages.slice(0, at + 1) } };
    if (h === 'logonly' || h === 'notes') {
      const log = messages.slice(0, at).map((m) => entryOf(m, h === 'notes')).filter(Boolean).map((text) => ({ type: 'text' as const, text }));
      const own = messages[at]!.content.filter((b) => b.type === 'text');
      const content: Block[] = [{ type: 'text', text: LOG_HEAD }, ...log, ...own];
      return { c: { messages: [{ role: 'user', content }] }, logEnd: log.length };
    }
    const first = withoutResults(messages[cut]!);
    const opening: Message = { ...first, content: [{ type: 'text', text: summaries[h]! }, ...first.content] };
    return { c: { messages: [opening, ...messages.slice(cut + 1, at + 1)] } };
  };

  const answers = new Map<number, Partial<Record<History, string[]>>>();
  const tokens: Partial<Record<History, number[]>> = {};
  const lines: string[] = [];
  // History by history, decisions in order: each decision's history begins with the last one's, so the cache carries over.
  outer: for (const h of histories) {
    for (const [i, d] of decisions.entries()) {
      for (let r = 0; r < repeats; r++) {
        let reply;
        const { c, logEnd } = historyFor(h, d.at);
        try { reply = await ask(c, logEnd); } catch (e) {
          if (!(e instanceof ClaudeError)) throw e;
          console.log(`  stopped: ${e.kind}: ${e.message}`);
          break outer;
        }
        const ans = answerOf(reply.content);
        const entry = answers.get(i) ?? {};
        (entry[h] ??= []).push(ans);
        answers.set(i, entry);
        const input = reply.usage.input_tokens + (reply.usage.cache_read_input_tokens ?? 0) + (reply.usage.cache_creation_input_tokens ?? 0);
        (tokens[h] ??= []).push(input);
        const said = reply.content.find((b) => b.type === 'tool_use') as { input?: { reasoning?: string } } | undefined;
        lines.push(JSON.stringify({ history: h, turn: d.r.turn, kind: d.r.kind, decision: i, answer: ans, reasoning: said?.input?.reasoning, recorded: d.r.reasoning, input, usage: reply.usage, ms: reply.ms, cost: reply.cost }));
      }
    }
    console.log(`  ${h}: done, $${meter.spent.toFixed(2)} so far`);
  }

  // Agreement: two answers to the same decision, from the same history or two.
  const agree = (x: History, y: History) => {
    let same = 0, pairs = 0;
    for (const e of answers.values()) {
      const xs = e[x] ?? [], ys = e[y] ?? [];
      for (let p = 0; p < xs.length; p++) for (let q = x === y ? p + 1 : 0; q < ys.length; q++) { pairs++; if (xs[p] === ys[q]) same++; }
    }
    return pairs ? `${Math.round((100 * same) / pairs)}% of ${pairs}` : '–';
  };
  const avg = (xs: number[] = []) => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : 0);
  // Caution: of the answers to questions where Claude could act, how many passed; of attack questions, how many attacked.
  const rate = (h: History, kind: string, hit: (ans: string) => boolean) => {
    let n = 0, of = 0;
    for (const [i, e] of answers) if (decisions[i]!.r.kind === kind) for (const ans of e[h] ?? []) { of++; if (hit(ans)) n++; }
    return of ? `${Math.round((100 * n) / of)}% of ${of}` : '–';
  };
  const passed = (ans: string) => /^\{"option":[123]\}$/.test(ans);
  const attackedSome = (ans: string) => /"attackers":\["/.test(ans);
  const NAMES: Record<History, string> = { full: 'Full history', log: 'Log summary', claude: "Claude's summary", facts: "Claude's summary, facts only", persona: "Claude's summary, plans as its persona", logonly: 'Log only, no conversation', notes: 'Log only, with its reasoning' };
  const rows = histories.map((h) => `| ${NAMES[h]} | ${h === 'full' ? agree('full', 'full') : agree(h, 'full')} | ${agree(h, h)} | ${rate(h, 'priority', passed)} | ${rate(h, 'attackers', attackedSome)} | ${avg(tokens[h])} |`);
  const table = `| History | Same answer as the full history (for full: as another full try) | Same answer as itself | Passed when it could act | Attacked when asked | Average input tokens |\n|---|---|---|---|---|---|\n${rows.join('\n')}`;
  console.log(`\n${table}\n\n${Object.entries(summaries).map(([h, t]) => `${h}:\n${t}`).join('\n\n')}\n\nSpent $${meter.spent.toFixed(3)}`);
  const doc = join(root, 'docs', 'claude-styles.md');
  if (existsSync(doc)) appendFileSync(doc, `\n**${run}** (compaction at turn ${from}: ${decisions.length} decisions from a recorded game, ${repeats} tries in each history; $${meter.spent.toFixed(2)})\n\n${table}\n`);
  mkdirSync(join(root, 'docs', 'claude-runs'), { recursive: true });
  writeFileSync(join(root, 'docs', 'claude-runs', `${run}.jsonl`), [JSON.stringify({ summaries }), ...lines].join('\n') + '\n');
}

void main().catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
