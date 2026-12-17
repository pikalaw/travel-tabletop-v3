/**
 * Measures Claude's seat (v3.5 implementation plan, M1 task 6): plays whole games of Claude against a
 * scripted opponent, in the engine alone, and reports cost, cache share, call time, and what a person
 * would wait. Appends a row to docs/claude-measurements.md and writes every decision to
 * docs/claude-runs/<run>.jsonl, the material for hill-climbing the prompts.
 *
 *   npx vite-node scripts/measure-claude.ts --games 3 --opponent simple --model claude-sonnet-5-5 --budget 5
 *   npx vite-node scripts/measure-claude.ts --standin --games 2          (a dry run: no API, no key)
 *   npx vite-node scripts/measure-claude.ts --positions --repeats 3      (the test positions, scored; M1 task 7; --only <name> for one)
 *   npx vite-node scripts/measure-claude.ts --stalls --persona iroh       (stalls from real games: does Claude break one that favours its opponent?)
 *   npx vite-node scripts/measure-claude.ts --advisor                     (the advisor on the positions and Lawrence's opening hands)
 *   npx vite-node scripts/measure-claude.ts --claude-picks ...           (Claude picks its packets, D28)
 *   npx vite-node scripts/measure-claude.ts --prompt v3 --vs v2 --games 4 (head to head, M3; --prompt works in every mode)
 *   npx vite-node scripts/measure-claude.ts --positions --effort low       (Claude at an effort level: low, medium, high)
 *   npx vite-node scripts/measure-claude.ts --positions --provider gemini --thinking low --repeats 3
 *                                                                        (Gemini on the positions, at a thinking level, timed)
 *   npx vite-node scripts/measure-claude.ts --styles --personas trash-talker,expert --prompts v5,v6 --repeats 3
 *                                                                        (the style positions: how bold each persona plays)
 *
 * The key comes from ANTHROPIC_API_KEY, or the file .claude-key (git-ignored); Gemini's from
 * GEMINI_API_KEY or .gemini-key, sent in a header. Never printed.
 *
 * Waiting time, as a person would feel it in the app (scratchpad D5, D21): a real call waits its own
 * duration; a window Claude answers without a call (one possible answer, or a kind M1 doesn't ask)
 * still waits, behind the timing mask, a duration drawn from the real calls so far. The candidate
 * lever "Claude passes ahead out loud" is simulated by counting, in each of the person's turns, only
 * the first window where Claude could only pass. Both are reported.
 */
import { existsSync, mkdirSync, readFileSync, appendFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packetPlayable } from '../src/cards/coverage';
import { pool } from '../src/cards/pool';
import { gameSetup } from '../src/cards/setup';
import type { GameState, PlayerId } from '../src/engine/types';
import { current } from '../src/host/controller';
import { BrainError, type ThinkingLevel } from '../src/host/ai/brain';
import { claudeBrain, type Call } from '../src/host/ai/claude/brain';
import { call, Meter } from '../src/host/ai/claude/client';
import type { Usage } from '../src/host/ai/claude/prices';
import { playMatch, type Player } from '../src/host/ai/match';
import { ADVISOR_PERSONA, brainOf, PERSONAS, persona as personaById, type Persona } from '../src/host/ai/personas';
import { PRICES_AS_OF } from '../src/host/ai/claude/prices';
import { PROMPT } from '../src/host/ai/claude/prompt';
import { PROMPTS, type Prompt } from '../src/host/ai/claude/prompts';
import { decide, newSeat, type DecisionRecord } from '../src/host/ai/seat';
import { standIn } from '../src/host/ai/claude/standin';
import { geminiBrain, GEMINI_MODEL, type GeminiCall } from '../src/host/ai/gemini/brain';
import { call as geminiCall } from '../src/host/ai/gemini/client';
import { geminiStandIn } from '../src/host/ai/gemini/standin';
import { pickPackets, type PacketPick } from '../src/host/ai/packets';
import { randomPlayer, simplePlayer } from './opponents';
import { MULLIGANS, POSITIONS, STALLS, STYLES, type Position } from './positions';
import { VERSION as ADVISOR_VERSION } from '../src/host/ai/claude/prompts/advisor-v1';

/** A persona played on another Claude model. */
const withModel = (p: Persona, model: string): Persona => ({ ...p, brain: { provider: 'claude', model } });

/** Claude's effort for this run, when set: named in the run, beside the model. */
let effortTag = '';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function args(): Record<string, string | true> {
  const out: Record<string, string | true> = {};
  const a = process.argv.slice(2);
  for (let i = 0; i < a.length; i++) {
    if (!a[i]!.startsWith('--')) continue;
    const k = a[i]!.slice(2), v = a[i + 1];
    if (v && !v.startsWith('--')) { out[k] = v; i++; } else out[k] = true;
  }
  return out;
}

const PLAYABLE = pool.packets.filter(packetPlayable);

/** Two random three-packet decks for a seed, the same every time. */
function decksFor(seed: number): Record<PlayerId, string[]> {
  let r = seed >>> 0 || 1;
  const order = [...PLAYABLE].sort(() => { r = (r * 1103515245 + 12345) % 2147483648; return (r % 3) - 1; });
  return { p1: order.slice(0, 3).map((p) => p.id), p2: order.slice(3, 6).map((p) => p.id) };
}

function geminiKey(): string {
  if (process.env.GEMINI_API_KEY) return process.env.GEMINI_API_KEY;
  const f = join(root, '.gemini-key');
  if (existsSync(f)) return readFileSync(f, 'utf8').trim();
  throw new Error('No key: set GEMINI_API_KEY or write it to .gemini-key (git-ignored)');
}

/**
 * Gemini on the positions (step 3 of its provider): its prompt as the app sends it, with the thinking
 * level as the app sends it (Gemini 3's `thinkingLevel`; none = the model's default), each decision timed.
 */
async function geminiPositions(a: Record<string, string | true>, persona: Persona, budget: number) {
  const thinking = typeof a.thinking === 'string' ? (a.thinking as ThinkingLevel) : undefined;
  const model = typeof a.model === 'string' ? a.model : GEMINI_MODEL;
  const meter = new Meter(budget);
  const dry = a.standin === true;
  const send: GeminiCall = dry ? geminiStandIn({ seed: 1, ms: 0 }) : (m, body) => geminiCall(m, body, { key: geminiKey(), meter });
  const brain = () => geminiBrain({ call: send, ...(thinking ? { thinking } : {}) });
  const gp: Persona = { ...persona, brain: { provider: 'gemini', model } };
  const label = `${model}${thinking ? ` thinking ${thinking}` : ' default thinking'}`;
  const run = `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-gemini-v1-${model.replace('gemini-', '')}-${thinking ?? 'default'}-positions${dry ? '-standin' : ''}`;
  const repeats = Number(a.repeats ?? 1);
  const only = typeof a.only === 'string' ? a.only : undefined;
  const lines: string[] = [];
  const missed: string[] = [];
  const ms: number[] = [], thought: number[] = [];
  let right = 0, total = 0, stopped = '';
  console.log(`Run ${run}: ${POSITIONS.length} positions × ${repeats}, ${dry ? 'stand-in' : label}, persona ${persona.id}, budget $${budget}`);
  outer: for (const p of POSITIONS.filter((x) => !only || x.name.includes(only))) {
    let n = 0;
    for (let k = 0; k < repeats; k++) {
      const { s, ids } = p.build();
      const seat = newSeat(s, p.claude, gp, brain());
      let choice;
      try { choice = await decide(seat, s, brain()); } catch (e) {
        if (!(e instanceof BrainError)) throw e;
        stopped = `${e.kind}: ${e.message}`;
        console.log(`  stopped: ${stopped}`);
        break outer;
      }
      const good = p.good(choice, ids, s);
      n += good ? 1 : 0;
      for (const rec of seat.records) {
        if (rec.calls) { ms.push(rec.ms / rec.calls); for (const u of (rec.usage ?? []) as { thoughtsTokenCount?: number }[]) thought.push(u.thoughtsTokenCount ?? 0); }
        lines.push(JSON.stringify({ position: p.name, expect: p.expect, good, ...rec }));
      }
    }
    right += n; total += repeats;
    if (n < repeats) missed.push(`${p.name} ${n}/${repeats}`);
    console.log(`  ${p.name}: ${n}/${repeats} (${p.expect})`);
  }
  const med = (xs: number[]) => (xs.length ? [...xs].sort((x, y) => x - y)[Math.floor(xs.length / 2)]! : 0);
  const doc = join(root, 'docs', 'gemini-positions.md');
  if (!existsSync(doc)) writeFileSync(doc, '# Gemini on the test positions\n\nOne row per run of `measure-claude.ts --positions --provider gemini` (step 3 of the Gemini provider): right answers, the median time per call and its slowest, median thinking tokens, and the cost. Compare with docs/claude-positions.md.\n\n| Run | Model | Thinking | Persona | Right | Median s/call | Slowest s | Median thinking tokens | Cost | Missed |\n|---|---|---|---|---|---|---|---|---|---|\n');
  const row = `| ${run} | ${dry ? `${model} (stand-in)` : model} | ${thinking ?? 'default'} | ${persona.id} | ${right}/${total} | ${(med(ms) / 1000).toFixed(1)} | ${(Math.max(0, ...ms) / 1000).toFixed(1)} | ${med(thought)} | $${meter.spent.toFixed(3)} | ${[...missed, ...(stopped ? [`stopped: ${stopped}`] : [])].join(', ') || 'none'} |`;
  appendFileSync(doc, `${row}\n`);
  const dir = join(root, 'docs', 'claude-runs');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${run}.jsonl`), lines.join('\n') + '\n');
  console.log(`\n${row}\nSpent $${meter.spent.toFixed(3)} of $${budget}. Row added to docs/gemini-positions.md; decisions in docs/claude-runs/${run}.jsonl`);
}

function key(): string {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY;
  const f = join(root, '.claude-key');
  if (existsSync(f)) return readFileSync(f, 'utf8').trim();
  throw new Error('No key: set ANTHROPIC_API_KEY or write it to .claude-key (git-ignored), or run with --standin');
}

interface GameResult { seed: number; winner: string; turns: number; records: DecisionRecord[]; waitMask: number; waitLever: number; error?: string }

/** A person's wait, in seconds, over the game, from Claude's decision records (see the header). */
function waits(records: DecisionRecord[], claude: PlayerId, turnsOf: (r: DecisionRecord) => PlayerId, callMs: number[]): { mask: number; lever: number } {
  const sample = (i: number) => (callMs.length ? callMs[i % callMs.length]! : 3000);
  let mask = 0, lever = 0;
  const leveredTurns = new Set<number>();
  records.forEach((r, i) => {
    const ms = r.calls ? r.ms : sample(i);
    mask += ms;
    // Pass ahead out loud: in the person's turn, after Claude's first pass-only window, the rest cost nothing.
    const passOnly = r.how === 'skipped' && turnsOf(r) !== claude;
    if (passOnly && leveredTurns.has(r.turn)) return;
    if (passOnly) leveredTurns.add(r.turn);
    lever += ms;
  });
  return { mask: mask / 1000, lever: lever / 1000 };
}

async function main() {
  const a = args();
  const games = Number(a.games ?? 2);
  const firstSeed = Number(a.seed ?? 1);
  const opponentName = String(a.opponent ?? 'simple');
  const persona = a.persona ? personaById(String(a.persona)) : PERSONAS[0]!;
  const model = String(a.model ?? brainOf(persona).model);
  const budget = Number(a.budget ?? 5);
  const dry = a.standin === true;
  if (a.provider === 'gemini') {
    if (!a.positions) throw new Error('Gemini is measured on the positions only: add --positions');
    return geminiPositions(a, persona, budget);
  }
  const meter = new Meter(budget);
  // Claude's effort (output_config.effort): none is the model's default, high on Sonnet 5.5.
  const effort = typeof a.effort === 'string' ? a.effort : undefined;
  effortTag = effort ? `-effort-${effort}` : '';
  const brain: Call = dry ? standIn({ seed: firstSeed }) : (body) => call({ ...body, model, ...(effort ? { output_config: { effort } } : {}) } as typeof body, { key: key(), meter });
  const prompt = promptNamed(a.prompt);
  if (a.styles) {
    const list = (k: string, all: string[]) => (typeof a[k] === 'string' ? String(a[k]).split(',') : all);
    return styles(brain, list('personas', [persona.id]).map((id) => withModel(personaById(id), model)), list('prompts', [prompt.VERSION]).map(promptNamed), Number(a.repeats ?? 1), dry, meter, budget, typeof a.only === 'string' ? String(a.only).split(',') : undefined);
  }
  // The advisor (PRD, "The advisor"): the positions and Lawrence's opening hands, advised from the deciding seat.
  if (a.advisor) return positions(brain, withModel(ADVISOR_PERSONA, model), Number(a.repeats ?? 1), dry, meter, budget, prompt, typeof a.only === 'string' ? a.only : undefined, [...POSITIONS, ...MULLIGANS]);
  if (a.stalls) return positions(brain, withModel(persona, model), Number(a.repeats ?? 1), dry, meter, budget, prompt, undefined, STALLS);
  if (a.positions) return positions(brain, withModel(persona, model), Number(a.repeats ?? 1), dry, meter, budget, prompt, typeof a.only === 'string' ? a.only : undefined);
  if (a.vs) return headToHead({ brain, persona: withModel(persona, model), a: prompt, b: promptNamed(a.vs), games, firstSeed, dry, meter, budget });
  const opponent: Player = opponentName === 'random' ? randomPlayer : simplePlayer;
  const run = `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${prompt.VERSION}-${model.replace('claude-', '')}-${opponentName}${dry ? '-standin' : ''}`;
  const results: GameResult[] = [];
  const claudePicks = a['claude-picks'] === true;
  const picks: PacketPick[] = [];
  console.log(`Run ${run}: ${games} game(s), ${dry ? 'stand-in' : model}, persona ${persona.id}, against ${opponentName}, budget $${budget}`);

  for (let k = 0; k < games; k++) {
    const seed = firstSeed + k;
    const claude: PlayerId = seed % 2 ? 'p2' : 'p1'; // alternate seats, and so who plays first
    const decks = decksFor(seed);
    let first: PlayerId = seed % 4 < 2 ? 'p1' : 'p2';
    if (claudePicks) {
      // Claude picks its packets blind (D28); when the coin flip (here, the seed) goes its way, it plays or draws as it said.
      const pick = await pickPackets(withModel(persona, model), claudeBrain({ call: brain }), seed);
      decks[claude] = pick.packets;
      picks.push(pick);
      if (first === claude && !pick.play) first = claude === 'p1' ? 'p2' : 'p1';
      console.log(`  Claude picks ${pick.packets.join(', ')} and would ${pick.play ? 'play' : 'draw'} (${pick.how}, $${pick.cost.toFixed(3)})${pick.say ? `: "${pick.say}"` : ''}`);
    }
    const setup = gameSetup({ p1: { name: claude === 'p1' ? 'Claude' : 'Lawrence', packets: decks.p1 }, p2: { name: claude === 'p2' ? 'Claude' : 'Lawrence', packets: decks.p2 } }, first);
    let seat: ReturnType<typeof newSeat> | null = null;
    const activeAt = new Map<DecisionRecord, PlayerId>();
    const players = {
      [claude]: async (s: GameState) => {
        seat ??= newSeat(s, claude, withModel(persona, model), claudeBrain({ call: brain, prompt }));
        const before = seat.records.length;
        const c = await decide(seat, s, claudeBrain({ call: brain }));
        for (const r of seat.records.slice(before)) activeAt.set(r, s.active);
        return c;
      },
      [claude === 'p1' ? 'p2' : 'p1']: opponent,
    } as Record<PlayerId, Player>;
    let error: string | undefined;
    let g;
    try { g = await playMatch(setup, seed, players, 4000); } catch (e) {
      if (!(e instanceof BrainError)) throw e;
      error = `${e.kind}: ${e.message}`;
    }
    const records = (seat as ReturnType<typeof newSeat> | null)?.records ?? [];
    const end = g ? current(g) : null;
    const callMs = results.flatMap((x) => x.records).concat(records).filter((r) => r.calls).map((r) => r.ms / r.calls);
    const w = waits(records, claude, (r) => activeAt.get(r) ?? claude, callMs);
    const winner = end?.result ? (end.result.winner === claude ? 'Claude' : end.result.winner ? 'opponent' : 'draw') : 'unfinished';
    results.push({ seed, winner, turns: end?.turn ?? 0, records, waitMask: w.mask, waitLever: w.lever, ...(error ? { error } : {}) });
    const cost = records.reduce((n, r) => n + r.cost, 0);
    console.log(`  game ${k + 1} (seed ${seed}, Claude ${claude}): ${winner} after ${end?.turn ?? 0} turns · ${records.filter((r) => r.calls).length} decisions asked · $${cost.toFixed(3)} · wait ${w.mask.toFixed(0)} s (${w.lever.toFixed(0)} s with pass-ahead)${error ? ` · stopped: ${error}` : ''}`);
    if (error) break;
  }
  report(run, results, { model: dry ? `${model} (stand-in)` : model, opponent: opponentName, persona: persona.id, budget, spent: meter.spent });
  if (picks.length) writeFileSync(join(root, 'docs', 'claude-runs', `${run}.picks.jsonl`), picks.map((x) => JSON.stringify(x)).join('\n') + '\n');
}

function report(run: string, results: GameResult[], o: { model: string; opponent: string; persona: string; budget: number; spent: number }) {
  const all = results.flatMap((r) => r.records);
  const asked = all.filter((r) => r.calls);
  const usage = asked.flatMap((r) => (r.usage ?? []) as Usage[]);
  const sum = (f: (u: (typeof usage)[number]) => number) => usage.reduce((n, u) => n + f(u), 0);
  const inTokens = sum((u) => u.input_tokens) + sum((u) => u.cache_read_input_tokens ?? 0) + sum((u) => u.cache_creation_input_tokens ?? 0);
  const cacheShare = inTokens ? sum((u) => u.cache_read_input_tokens ?? 0) / inTokens : 0;
  const cost = all.reduce((n, r) => n + r.cost, 0);
  const calls = asked.reduce((n, r) => n + r.calls, 0);
  const secPerCall = calls ? asked.reduce((n, r) => n + r.ms, 0) / calls / 1000 : 0;
  const turns = results.reduce((n, r) => n + r.turns, 0) || 1;
  const n = results.length || 1;
  const count = (how: DecisionRecord['how']) => all.filter((r) => r.how === how).length;
  const wins = results.filter((r) => r.winner === 'Claude').length;
  const row = `| ${run} | ${o.model} | ${o.persona} | ${o.opponent} | ${results.length} | ${wins}/${results.length} | $${(cost / n).toFixed(3)} | ${(cacheShare * 100).toFixed(0)}% | ${secPerCall.toFixed(1)} s | ${(results.reduce((x, r) => x + r.waitMask, 0) / turns).toFixed(1)} s | ${(results.reduce((x, r) => x + r.waitLever, 0) / turns).toFixed(1)} s | ${(results.reduce((x, r) => x + r.waitMask, 0) / n / 60).toFixed(1)} min | ${count('asked')}/${count('skipped')}/${count('default')}/${count('retried')}/${count('fallback')}${count('stepwise') ? ` (${count('stepwise')} step by step)` : ''} | ${all.filter((r) => r.choice.kind === 'passAhead').length} |`;
  const doc = join(root, 'docs', 'claude-measurements.md');
  if (!existsSync(doc)) writeFileSync(doc, HEADER);
  appendFileSync(doc, `${row}\n`);
  const dir = join(root, 'docs', 'claude-runs');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${run}.jsonl`), results.flatMap((r) => r.records.map((rec) => JSON.stringify({ seed: r.seed, ...rec }))).join('\n') + '\n');
  // The errors log: every decision with a refused answer, with what Claude saw and said.
  const errors = results.flatMap((r) => r.records.filter((rec) => rec.refusals?.length).map((rec) => JSON.stringify({ seed: r.seed, ...rec })));
  if (errors.length) writeFileSync(join(dir, `${run}.errors.jsonl`), errors.join('\n') + '\n');
  console.log(`\n${row}\nSpent $${o.spent.toFixed(3)} of $${o.budget}. Row added to docs/claude-measurements.md; decisions in docs/claude-runs/${run}.jsonl`);
}

/** A prompt version by name ("v3"), or the seat's own when none is given. */
function promptNamed(name: string | true | undefined): Prompt {
  if (name === undefined || name === true) return PROMPT;
  const p = PROMPTS[name];
  if (!p) throw new Error(`No prompt ${name}: ${Object.keys(PROMPTS).join(', ')}`);
  return p;
}

/**
 * Head to head (M3): Claude with prompt A against Claude with prompt B, the same model and persona,
 * on random decks from the seeds, seats swapped every game. The main score for hill-climbing, since
 * beating the scripted players saturates. Appends a row to docs/claude-headtohead.md.
 */
async function headToHead(o: { brain: Call; persona: Persona; a: Prompt; b: Prompt; games: number; firstSeed: number; dry: boolean; meter: Meter; budget: number }) {
  const run = `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${o.a.VERSION}-vs-${o.b.VERSION}-${brainOf(o.persona).model.replace('claude-', '')}${o.dry ? '-standin' : ''}`;
  console.log(`Run ${run}: ${o.games} game(s), ${o.a.VERSION} against ${o.b.VERSION}, ${o.dry ? 'stand-in' : brainOf(o.persona).model}, persona ${o.persona.id}, budget $${o.budget}`);
  let aWins = 0, bWins = 0, other = 0, cost = 0, calls = 0, ms = 0;
  const lines: string[] = [];
  for (let k = 0; k < o.games; k++) {
    const seed = o.firstSeed + k;
    const aSeat: PlayerId = k % 2 ? 'p2' : 'p1'; // seats swapped every game, so neither prompt keeps the play
    const bSeat: PlayerId = aSeat === 'p1' ? 'p2' : 'p1';
    const decks = decksFor(seed);
    const setup = gameSetup({ p1: { name: 'Claude A', packets: decks.p1 }, p2: { name: 'Claude B', packets: decks.p2 } }, seed % 4 < 2 ? 'p1' : 'p2');
    const seats: Partial<Record<PlayerId, ReturnType<typeof newSeat>>> = {};
    const prompts: Record<PlayerId, Prompt> = { [aSeat]: o.a, [bSeat]: o.b } as Record<PlayerId, Prompt>;
    const player = (p: PlayerId) => async (s: GameState) => decide((seats[p] ??= newSeat(s, p, o.persona, claudeBrain({ call: o.brain, prompt: prompts[p] }))), s, claudeBrain({ call: o.brain }));
    let g, error: string | undefined;
    try { g = await playMatch(setup, seed, { p1: player('p1'), p2: player('p2') }, 4000); } catch (e) {
      if (!(e instanceof BrainError)) throw e;
      error = `${e.kind}: ${e.message}`;
    }
    const end = g ? current(g) : null;
    const winner = end?.result?.winner === aSeat ? 'A' : end?.result?.winner === bSeat ? 'B' : 'unfinished';
    if (winner === 'A') aWins++; else if (winner === 'B') bWins++; else other++;
    const recs = (['p1', 'p2'] as const).flatMap((p) => (seats[p]?.records ?? []).map((r) => ({ side: p === aSeat ? 'A' : 'B', ...r })));
    const gameCost = recs.reduce((n, r) => n + r.cost, 0);
    cost += gameCost; calls += recs.reduce((n, r) => n + r.calls, 0); ms += recs.reduce((n, r) => n + r.ms, 0);
    for (const r of recs) lines.push(JSON.stringify({ seed, ...r }));
    console.log(`  game ${k + 1} (seed ${seed}, A ${aSeat}): ${winner === 'unfinished' ? 'unfinished' : `${winner} (${winner === 'A' ? o.a.VERSION : o.b.VERSION}) wins`} after ${end?.turn ?? 0} turns · $${gameCost.toFixed(3)}${error ? ` · stopped: ${error}` : ''}`);
    if (error) break;
  }
  const n = aWins + bWins + other || 1;
  const doc = join(root, 'docs', 'claude-headtohead.md');
  if (!existsSync(doc)) writeFileSync(doc, `# Claude's seat: head to head\n\nRuns of \`scripts/measure-claude.ts --prompt A --vs B\` (v3.5 M3): Claude with prompt A against Claude with prompt B, the same model and persona, on random decks, seats swapped every game. Each game's decisions, both sides, are in \`docs/claude-runs/<run>.jsonl\`.\n\n| Run | Model | Persona | A | B | Games | A won | B won | Unfinished | Cost/game | s/call |\n|---|---|---|---|---|---|---|---|---|---|---|\n`);
  const row = `| ${run} | ${o.dry ? `${brainOf(o.persona).model} (stand-in)` : brainOf(o.persona).model} | ${o.persona.id} | ${o.a.VERSION} | ${o.b.VERSION} | ${n} | ${aWins} | ${bWins} | ${other} | $${(cost / n).toFixed(3)} | ${calls ? (ms / calls / 1000).toFixed(1) : '0'} s |`;
  appendFileSync(doc, `${row}\n`);
  const dir = join(root, 'docs', 'claude-runs');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${run}.jsonl`), lines.join('\n') + '\n');
  console.log(`\n${row}\nSpent $${o.meter.spent.toFixed(3)} of $${o.budget}. Row added to docs/claude-headtohead.md; decisions in docs/claude-runs/${run}.jsonl`);
}

/** Each test position, `repeats` times, each in a fresh seat: how often Claude finds the right answer. */
async function positions(brain: Call, persona: Persona, repeats: number, dry: boolean, meter: Meter, budget: number, prompt: Prompt, only?: string, list: Position[] = POSITIONS) {
  const run = `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${prompt.VERSION}${persona.id === 'advisor' ? `-${ADVISOR_VERSION}` : ''}-${brainOf(persona).model.replace('claude-', '')}${effortTag}-positions${dry ? '-standin' : ''}`;
  const lines: string[] = [];
  const missed: string[] = [];
  let right = 0, total = 0;
  console.log(`Run ${run}: ${list.length} positions × ${repeats}, ${dry ? 'stand-in' : brainOf(persona).model}, persona ${persona.id}, budget $${budget}`);
  for (const p of list.filter((x) => !only || x.name.includes(only))) {
    let n = 0;
    for (let k = 0; k < repeats; k++) {
      const { s, ids } = p.build();
      const seat = newSeat(s, p.claude, persona, claudeBrain({ call: brain, prompt }));
      let choice;
      try { choice = await decide(seat, s, claudeBrain({ call: brain })); } catch (e) {
        if (!(e instanceof BrainError)) throw e;
        console.log(`  stopped: ${e.kind}: ${e.message}`);
        break;
      }
      const good = p.good(choice, ids, s);
      n += good ? 1 : 0;
      if (persona.id === 'advisor') console.log(`    ${good ? '✓' : '✗'} ${seat.records.at(-1)?.say ?? '(said nothing)'}`);
      for (const rec of seat.records) lines.push(JSON.stringify({ position: p.name, expect: p.expect, good, ...rec }));
    }
    right += n; total += repeats;
    if (n < repeats) missed.push(`${p.name} ${n}/${repeats}`);
    console.log(`  ${p.name}: ${n}/${repeats} (${p.expect})`);
  }
  const doc = join(root, 'docs', 'claude-positions.md');
  if (!existsSync(doc)) writeFileSync(doc, positionsHeader());
  const row = `| ${run} | ${dry ? `${brainOf(persona).model} (stand-in)` : `${brainOf(persona).model}${effortTag ? `, effort ${effortTag.slice(8)}` : ''}`} | ${persona.id} | ${right}/${total} | ${missed.join(', ') || 'none'} |`;
  appendFileSync(doc, `${row}\n`);
  const dir = join(root, 'docs', 'claude-runs');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${run}.jsonl`), lines.join('\n') + '\n');
  console.log(`\n${row}\nSpent $${meter.spent.toFixed(3)} of $${budget}. Row added to docs/claude-positions.md; decisions in docs/claude-runs/${run}.jsonl`);
}

/**
 * The style positions (the persona experiment): each persona under each prompt, `repeats` times per
 * position, each in a fresh seat. Reports, per persona and prompt, how often it took the bold choice
 * in each position, overall, and how often it spoke: the personas should differ, and differ more
 * under a prompt that keeps the persona close to the decision.
 */
async function styles(brain: Call, personas: Persona[], prompts: Prompt[], repeats: number, dry: boolean, meter: Meter, budget: number, only?: string[]) {
  const positions = only ? STYLES.filter((p) => only.includes(p.name)) : STYLES;
  const run = `${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}-styles-${prompts.map((p) => p.VERSION).join('-')}${dry ? '-standin' : ''}`;
  const lines: string[] = [];
  const rows: string[] = [];
  console.log(`Run ${run}: ${positions.length} positions × ${repeats}, personas ${personas.map((p) => p.id).join(', ')}, prompts ${prompts.map((p) => p.VERSION).join(', ')}, budget $${budget}`);
  outer: for (const prompt of prompts) {
    for (const persona of personas) {
      const bold: number[] = [];
      let spoke = 0, asked = 0, reminded = 0;
      for (const p of positions) {
        let n = 0;
        for (let k = 0; k < repeats; k++) {
          const { s, ids } = p.build();
          const seat = newSeat(s, p.claude, persona, claudeBrain({ call: brain, prompt }));
          let choice;
          try { choice = await decide(seat, s, claudeBrain({ call: brain })); } catch (e) {
            if (!(e instanceof BrainError)) throw e;
            console.log(`  stopped: ${e.kind}: ${e.message}`);
            break outer;
          }
          const b = p.bold(choice, ids);
          n += b ? 1 : 0;
          for (const rec of seat.records) { asked++; if (rec.say) spoke++; if (rec.reminder) reminded++; lines.push(JSON.stringify({ prompt: prompt.VERSION, persona: persona.id, position: p.name, axis: p.axis, bold: b, ...rec, board: undefined, usage: undefined })); }
        }
        bold.push(n);
      }
      const total = bold.reduce((x, y) => x + y, 0);
      const row = `| ${prompt.VERSION} | ${persona.id} | ${bold.map((n) => `${n}/${repeats}`).join(' | ')} | ${total}/${repeats * positions.length} | ${spoke}/${asked} | ${reminded}/${asked} |`;
      rows.push(row);
      console.log(row);
    }
  }
  const doc = join(root, 'docs', 'claude-styles.md');
  if (!existsSync(doc)) writeFileSync(doc, stylesHeader());
  appendFileSync(doc, `\n**${run}** (${dry ? 'stand-in' : brainOf(personas[0]!).model}, ${repeats} tries each)\n\n| Prompt | Persona | ${positions.map((p) => p.name).join(' | ')} | Bold | Spoke | Reminded |\n|${'---|'.repeat(positions.length + 5)}\n${rows.join('\n')}\n`);
  const dir = join(root, 'docs', 'claude-runs');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${run}.jsonl`), lines.join('\n') + '\n');
  console.log(`\nSpent $${meter.spent.toFixed(3)} of $${budget}. Table added to docs/claude-styles.md; decisions in docs/claude-runs/${run}.jsonl`);
}

const stylesHeader = () => `# Claude's seat: style positions

Runs of \`scripts/measure-claude.ts --styles\` (the persona experiment): positions with no single right answer, defined in \`STYLES\` in \`scripts/positions.ts\`, each tried in a fresh seat. Each cell is how often the persona took the bold choice (attack, burn, fire now; for the block, taking the hit); **Bold** totals them; **Spoke** is how many of its decisions said something. The positions:

${STYLES.map((p) => `- **${p.name}**: ${p.axis}`).join('\n')}
`;

const positionsHeader = () => `# Claude's seat: test positions

Runs of \`scripts/measure-claude.ts --positions\` (v3.5 M1 task 7 onwards): small positions with a clear right answer, defined in \`scripts/positions.ts\`, each tried in a fresh seat. **Total** = right answers / tries; **missed** = the positions not right every time. The set grows (from M3, from mistakes found in the decision records), so totals of different sizes aren't comparable; each try's decision, with Claude's reasoning, is in \`docs/claude-runs/<run>.jsonl\`.

| Run | Model | Persona | Total | Missed |
|---|---|---|---|---|
`;

const HEADER = `# Claude's seat: measurements

Runs of \`scripts/measure-claude.ts\` (v3.5 implementation plan, M1 task 6 onwards). Prices as of ${PRICES_AS_OF}. Each run's decisions, with what Claude saw, its reasoning and its answer, are in \`docs/claude-runs/<run>.jsonl\`.

Columns: **cost** per game; **cache** = share of input tokens read from the cache; **s/call** = average seconds per API call; **wait/turn** = what a person waits per game turn for Claude, timing mask included; **wait/turn, pass-ahead** = the same with passing ahead simulated (meaningful for v1 runs only: from prompt v2, Claude passes ahead for real, so its saving is already in wait/turn); **wait/game** in minutes; **decisions** = asked / skipped (one answer) / default (no question for the kind) / answered on the retry / fallback (the safe default), with any answered step by step after two refusals; **passed ahead** = announcements (from v2). Decisions with a refused answer are also in \`docs/claude-runs/<run>.errors.jsonl\`.

| Run | Model | Persona | Opponent | Games | Claude won | Cost/game | Cache | s/call | Wait/turn | Wait/turn, pass-ahead | Wait/game | Decisions a/s/d/r/f | Passed ahead |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
`;

void main().catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
