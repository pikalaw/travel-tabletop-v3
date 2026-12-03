/**
 * The persona experiment, part 2: does a persona fade as a game grows long, and does the reminder at
 * each decision (prompt v6, or v7's pointer alone) keep it? Takes attack decisions from recorded
 * games against Claude and asks them again, each persona under each prompt, two ways:
 *   long: with the whole conversation that led up to the decision, as recorded (Claude's earlier
 *         replies are the original persona's, which may pull toward it: the cheapest real long game);
 *   short: with only the decision's own message (what happened since, the board, the question).
 * The system text is rebuilt for the persona and prompt tried, from the game's packets and names; from
 * v6, every message in the conversation ends with the persona's reminder, as in a real v6 game. The
 * recorded thinking is dropped: the API binds it to the conversation it was written in.
 * Scores whether Claude attacked: the personas should differ, and differ as much long as short.
 *
 *   npx vite-node scripts/persona-history.ts --points /tmp/g/game.json:32,/tmp/g/game.json:57 \
 *     --personas trash-talker,expert --prompts v5,v6,v7 --repeats 2 --budget 15
 *
 * A point is a recorded game file and the index of an attack decision in its Claude seat's records.
 * The key comes from ANTHROPIC_API_KEY, or the file .claude-key (git-ignored). Never printed.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gameSetup } from '../src/cards/setup';
import type { PlayerId } from '../src/engine/types';
import { call, ClaudeError, Meter } from '../src/host/claude/client';
import { persona as personaById, type Persona } from '../src/host/claude/personas';
import { request, system, withCache, type Block, type Conversation } from '../src/host/claude/prompt';
import { PROMPTS, type Prompt } from '../src/host/claude/prompts';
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

interface Recorded { spec: { names: Record<PlayerId, string>; packets: Record<PlayerId, string[]>; first: PlayerId }; claude: { seats: Partial<Record<PlayerId, Seat>> } }

interface Point { name: string; me: PlayerId; setup: ReturnType<typeof gameSetup>; conversation: Conversation; record: DecisionRecord }

/** A recorded attack decision: the conversation up to and including the message that asked it. */
function point(file: string, index: number): Point {
  const g = JSON.parse(readFileSync(file, 'utf8')) as Recorded;
  const [me, seat] = Object.entries(g.claude.seats)[0] as [PlayerId, Seat];
  const record = seat.records[index]!;
  if (record.kind !== 'attackers' || !record.question) throw new Error(`${file}:${index} is not an attack decision Claude was asked`);
  const at = seat.conversation!.messages.findIndex((m) => m.role === 'user' && m.content.some((b) => b.type === 'text' && b.text.includes(record.question!)));
  if (at < 0) throw new Error(`${file}:${index}: its message isn't in the conversation (compacted since?)`);
  const setup = gameSetup({ p1: { name: g.spec.names.p1, packets: g.spec.packets.p1 }, p2: { name: g.spec.names.p2, packets: g.spec.packets.p2 } }, g.spec.first);
  // Claude's thinking is bound to the conversation it was written in, and this one's system text differs: it goes.
  const messages = seat.conversation!.messages.slice(0, at + 1).map((m) => ({ ...m, content: m.content.filter((b) => (b as { type: string }).type !== 'thinking') }));
  return { name: `${file.split('/').slice(-2, -1)[0]}:t${record.turn}`, me, setup, conversation: { messages }, record };
}

/** Every user message's text ends with the reminder, as it would in a game played under the prompt. */
function reminded(c: Conversation, reminder: string | undefined): Conversation {
  if (!reminder) return c;
  return {
    messages: c.messages.map((m) => {
      if (m.role !== 'user') return m;
      const last = m.content.length - 1;
      return { ...m, content: m.content.map((b, k) => (k === last && b.type === 'text' ? { ...b, text: `${b.text}\n\n${reminder}` } : b)) };
    }),
  };
}

/** Whether Claude attacked: the choose call's attackers, or null when it gave none. */
function attacked(content: Block[]): boolean | null {
  const t = content.find((b) => b.type === 'tool_use' && b.name === 'choose') as Extract<Block, { type: 'tool_use' }> | undefined;
  const list = (t?.input as { attackers?: unknown } | undefined)?.attackers;
  return Array.isArray(list) ? list.length > 0 : null;
}

async function main() {
  const a = args();
  const points = a.points!.split(',').map((x) => { const [f, i] = x.split(':'); return point(f!, Number(i)); });
  const personas: Persona[] = a.personas!.split(',').map((id) => personaById(id));
  const prompts: Prompt[] = a.prompts!.split(',').map((v) => PROMPTS[v]!);
  const repeats = Number(a.repeats ?? 2);
  const budget = Number(a.budget ?? 15);
  const meter = new Meter(budget);
  const k = key();
  const run = `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-history-${prompts.map((p) => p.VERSION).join('-')}`;
  const lines: string[] = [];
  const rows: string[] = [];
  console.log(`Run ${run}: ${points.length} decisions (${points.map((p) => p.name).join(', ')}) × ${repeats}, long and short, personas ${personas.map((p) => p.id).join(', ')}, prompts ${prompts.map((p) => p.VERSION).join(', ')}, budget $${budget}`);
  outer: for (const prompt of prompts) {
    for (const persona of personas) {
      const tally: Record<'long' | 'short', [number, number]> = { long: [0, 0], short: [0, 0] };
      for (const p of points) {
        const sys = system(p.setup, p.me, persona, prompt);
        const reminder = prompt.PERSONA?.reminder(persona.short);
        const contexts = { long: p.conversation, short: { messages: [{ ...p.conversation.messages.at(-1)!, content: p.conversation.messages.at(-1)!.content.filter((b) => b.type === 'text') }] } };
        for (const [how, c] of Object.entries(contexts) as ['long' | 'short', Conversation][]) {
          for (let r = 0; r < repeats; r++) {
            let reply;
            try { reply = await call(withCache(request(persona.model, sys, reminded(c, reminder)), '5m'), { key: k, meter }); } catch (e) {
              if (!(e instanceof ClaudeError)) throw e;
              console.log(`  stopped: ${e.kind}: ${e.message}`);
              break outer;
            }
            const hit = attacked(reply.content);
            if (hit !== null) { tally[how][0] += hit ? 1 : 0; tally[how][1] += 1; }
            const reasoning = (reply.content.find((b) => b.type === 'tool_use') as { input?: { reasoning?: string; say?: string } } | undefined)?.input;
            lines.push(JSON.stringify({ prompt: prompt.VERSION, persona: persona.id, point: p.name, context: how, messages: c.messages.length, attacked: hit, reasoning: reasoning?.reasoning, say: reasoning?.say, recorded: p.record.reasoning, input: reply.usage.input_tokens + (reply.usage.cache_read_input_tokens ?? 0) + (reply.usage.cache_creation_input_tokens ?? 0), cost: reply.cost }));
          }
        }
      }
      const row = `| ${prompt.VERSION} | ${persona.id} | ${tally.short[0]}/${tally.short[1]} | ${tally.long[0]}/${tally.long[1]} |`;
      rows.push(row);
      console.log(row, `$${meter.spent.toFixed(2)}`);
    }
  }
  const doc = join(root, 'docs', 'claude-styles.md');
  if (!existsSync(doc)) writeFileSync(doc, '# Claude\'s seat: style positions\n');
  appendFileSync(doc, `\n**${run}** (attack decisions from recorded games: ${points.map((p) => p.name).join(', ')}; ${repeats} tries each; attacked / answered)\n\n| Prompt | Persona | Short context | Long context |\n|---|---|---|---|\n${rows.join('\n')}\n`);
  mkdirSync(join(root, 'docs', 'claude-runs'), { recursive: true });
  writeFileSync(join(root, 'docs', 'claude-runs', `${run}.jsonl`), lines.join('\n') + '\n');
  console.log(`\nSpent $${meter.spent.toFixed(3)} of $${budget}. Table added to docs/claude-styles.md; decisions in docs/claude-runs/${run}.jsonl`);
}

void main().catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
