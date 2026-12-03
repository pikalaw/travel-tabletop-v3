/**
 * Does compacting a game's history change what Claude does? Takes a recorded game against Claude and
 * asks every decision from a turn on (10 by default) again, under the game's own persona and prompt
 * v5, with three histories:
 *   full:   the whole recorded conversation up to the decision;
 *   log:    turns before the cut replaced by a summary the app builds from the game's log, one line
 *           per turn, and everything from the cut on as recorded;
 *   claude: the same, with a summary Claude writes itself (one call, at the cut), asked to keep the
 *           board's story, what it knows of its opponent, its plans, and what the board won't show.
 * Each decision is asked `repeats` times in each history. Claude isn't deterministic, so a summary's
 * cost is how much more its answers differ from the full history's than two full-history answers
 * differ from each other. Answers are compared as given (the option, attackers or blocks), without
 * the reasoning or words.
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
type History = 'full' | 'log' | 'claude';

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
  const messages: Message[] = seat.conversation.messages.map((m) => ({ ...m, content: m.content.filter((b) => (b as { type: string }).type !== 'thinking') }));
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

  const ask = async (c: Conversation): Promise<Reply> => call(withCache(request(persona.model, sys, c), '5m'), { key: k, meter });
  const before = messages.slice(0, cut);
  // Claude's own summary, written at the cut, after the last exchange before it.
  const lastCalls = (before.at(-1)!.content.filter((b) => b.type === 'tool_use') as Extract<Block, { type: 'tool_use' }>[]).map((b) => ({ type: 'tool_result' as const, tool_use_id: b.id, content: 'accepted' }));
  const asked = await ask({ messages: [...before, { role: 'user', content: [...lastCalls, { type: 'text', text: `Before the game goes on: your conversation is about to be compacted to save space. Write, in plain text and under 300 words, what you need to keep playing well from here: how the game has gone (life totals, what's been played and traded), what you know of your opponent's deck and habits, your plans, and anything you know that the board won't show you. Don't use the tools.` }] }] });
  const claudeSummary = asked.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('\n').trim();
  const summaries: Record<Exclude<History, 'full'>, string> = { log: `${NOTE(from, 'from the game\'s log')}\n${logSummary(before)}`, claude: `${NOTE(from, 'in your own summary')}\n${claudeSummary}` };
  const historyFor = (h: History, at: number): Conversation => {
    if (h === 'full') return { messages: messages.slice(0, at + 1) };
    const first = withoutResults(messages[cut]!);
    const opening: Message = { ...first, content: [{ type: 'text', text: summaries[h] }, ...first.content] };
    return { messages: [opening, ...messages.slice(cut + 1, at + 1)] };
  };

  const answers = new Map<number, Record<History, string[]>>();
  const tokens: Record<History, number[]> = { full: [], log: [], claude: [] };
  const lines: string[] = [];
  const histories: History[] = ['full', 'log', 'claude'];
  // History by history, decisions in order: each decision's history begins with the last one's, so the cache carries over.
  outer: for (const h of histories) {
    for (const [i, d] of decisions.entries()) {
      for (let r = 0; r < repeats; r++) {
        let reply;
        try { reply = await ask(historyFor(h, d.at)); } catch (e) {
          if (!(e instanceof ClaudeError)) throw e;
          console.log(`  stopped: ${e.kind}: ${e.message}`);
          break outer;
        }
        const ans = answerOf(reply.content);
        const entry = answers.get(i) ?? { full: [], log: [], claude: [] };
        entry[h].push(ans);
        answers.set(i, entry);
        const input = reply.usage.input_tokens + (reply.usage.cache_read_input_tokens ?? 0) + (reply.usage.cache_creation_input_tokens ?? 0);
        tokens[h].push(input);
        const said = reply.content.find((b) => b.type === 'tool_use') as { input?: { reasoning?: string } } | undefined;
        lines.push(JSON.stringify({ history: h, turn: d.r.turn, kind: d.r.kind, decision: i, answer: ans, reasoning: said?.input?.reasoning, recorded: d.r.reasoning, input, cost: reply.cost }));
      }
    }
    console.log(`  ${h}: done, $${meter.spent.toFixed(2)} so far`);
  }

  // Agreement: two answers to the same decision, from the same history or two.
  const agree = (x: History, y: History, kinds?: (kind: string) => boolean) => {
    let same = 0, pairs = 0;
    for (const [i, e] of answers) {
      if (kinds && !kinds(decisions[i]!.r.kind)) continue;
      const xs = e[x], ys = e[y];
      for (let p = 0; p < xs.length; p++) for (let q = x === y ? p + 1 : 0; q < ys.length; q++) { pairs++; if (xs[p] === ys[q]) same++; }
    }
    return pairs ? `${Math.round((100 * same) / pairs)}% of ${pairs}` : '–';
  };
  const combat = (kind: string) => kind === 'attackers' || kind === 'blockers';
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : 0);
  const rows = [
    `| Full with full (Claude's own variation) | ${agree('full', 'full')} | ${agree('full', 'full', combat)} | ${avg(tokens.full)} |`,
    `| Log summary with full | ${agree('log', 'full')} | ${agree('log', 'full', combat)} | ${avg(tokens.log)} |`,
    `| Claude's summary with full | ${agree('claude', 'full')} | ${agree('claude', 'full', combat)} | ${avg(tokens.claude)} |`,
    `| Log summary with itself | ${agree('log', 'log')} | ${agree('log', 'log', combat)} | |`,
    `| Claude's summary with itself | ${agree('claude', 'claude')} | ${agree('claude', 'claude', combat)} | |`,
  ];
  const table = `| Answers compared | Same answer, all decisions | Same answer, attacks and blocks | Average input tokens |\n|---|---|---|---|\n${rows.join('\n')}`;
  console.log(`\n${table}\n\nClaude's summary:\n${claudeSummary}\n\nSpent $${meter.spent.toFixed(3)}`);
  const doc = join(root, 'docs', 'claude-styles.md');
  if (existsSync(doc)) appendFileSync(doc, `\n**${run}** (compaction at turn ${from}: ${decisions.length} decisions from a recorded game, ${repeats} tries in each history; $${meter.spent.toFixed(2)})\n\n${table}\n`);
  mkdirSync(join(root, 'docs', 'claude-runs'), { recursive: true });
  writeFileSync(join(root, 'docs', 'claude-runs', `${run}.jsonl`), [JSON.stringify({ summaries }), ...lines].join('\n') + '\n');
}

void main().catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
