/**
 * Saved games, each saved after every decision and resumed after a reload (PRD, "Replay"). A game
 * is its packets, names, first player, seed and decisions; the states are rebuilt by replaying.
 * The device keeps at most GAMES_KEEP games, of them at most ONGOING_MAX in progress: finished ones
 * past that are dropped, oldest first, never a game in progress. Each is under its own key, with an index of them for the home screen.
 */
import { gameSetup } from '../cards/setup';
import type { GameEvent, GameResult, PlayerId } from '../engine/types';
import { newGame, restore, type Game, type LoggedChoice } from '../host/controller';
import { alone, startSession, type Session } from '../host/session';
import { isBot, seatsOf, type SavedSeat } from '../host/seats';
import { playedBy } from '../host/ai/brain';
import type { Seat } from '../host/ai/seat';
import { adviceCost, type AdvisorSave } from '../host/ai/advisor';
import { spent } from '../host/ai/driver';
import { randomDecks, type PastGame, type PickNote } from '../host/ai/packets';
import { persona } from '../host/ai/personas';
import { BUILD_ID } from '../version';

export interface GameSpec {
  /** Names the game in the URL (#game=<id>), so a reload comes back to it. */
  id: string;
  names: Record<PlayerId, string>;
  packets: Record<PlayerId, string[]>;
  first: PlayerId;
  seed: number;
  /** Each player's colour, by palette id (colors.ts); games saved before colours were picked have none. */
  colors?: Record<PlayerId, string>;
  /** The name the players gave the game; without one it's called by the players' names. */
  title?: string;
  /** Who sits where (v3.5): missing, as in every earlier save, means two people. */
  seats?: Partial<Record<PlayerId, SavedSeat>>;
  /** Against Claude: who picked Claude's packets, and Claude's reasons when it did. */
  pick?: PickNote;
  /** The players whose packets were drawn at random: a rematch draws them again. */
  random?: PlayerId[];
}

/** What the home screen lists about a saved game. */
export interface GameEntry {
  id: string;
  title: string;
  names: Record<PlayerId, string>;
  /** When it was last played (ms since 1970). */
  updatedAt: number;
  turn: number;
  /** Set when the game is over. */
  result?: GameResult;
}

export const ONGOING_MAX = 5;
/** Games kept on the device, in progress and finished: a game against a bot takes most of a megabyte. */
export const GAMES_KEEP = 10;

/** A game's name: the one given, or "Lawrence vs Claire". */
export const titleOf = (spec: Pick<GameSpec, 'title' | 'names'>) => spec.title?.trim() || `${spec.names.p1} vs ${spec.names.p2}`;

interface Saved { build: string; spec: GameSpec; choices: LoggedChoice[]; ahead?: Game['ahead']; seen?: Session['seen'] }

/** The one saved game of builds before there were several. */
const LEGACY_KEY = 'tt3.game';
const INDEX_KEY = 'tt3.games';
const gameKey = (id: string) => `tt3.game.${id}`;
const claudeKey = (id: string) => `tt3.game.${id}.claude`;
const SETUP_KEY = 'tt3.setup';

function readIndex(): GameEntry[] {
  try {
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy) {
      // Move the single saved game of earlier builds into the list.
      const saved = JSON.parse(legacy) as Saved;
      saved.spec.id ??= String(saved.spec.seed);
      localStorage.setItem(gameKey(saved.spec.id), legacy);
      localStorage.removeItem(LEGACY_KEY);
      const entry: GameEntry = { id: saved.spec.id, title: titleOf(saved.spec), names: saved.spec.names, updatedAt: Date.now(), turn: 0 };
      localStorage.setItem(INDEX_KEY, JSON.stringify([entry]));
    }
    return JSON.parse(localStorage.getItem(INDEX_KEY) ?? '[]') as GameEntry[];
  } catch { return []; }
}

function writeIndex(entries: GameEntry[]): void {
  try { localStorage.setItem(INDEX_KEY, JSON.stringify(entries)); } catch { /* not saved */ }
}

/** Saved games, most recently played first. */
export const listGames = (): GameEntry[] => readIndex().sort((a, b) => b.updatedAt - a.updatedAt);

/** Whether another game may start: at most ONGOING_MAX in progress. */
export const canStartGame = () => listGames().filter((g) => !g.result).length < ONGOING_MAX;

export function deleteGames(ids: string[]): void {
  try { for (const id of ids) { localStorage.removeItem(gameKey(id)); localStorage.removeItem(claudeKey(id)); } } catch { /* nothing to remove */ }
  writeIndex(readIndex().filter((g) => !ids.includes(g.id)));
}

const setupOf = (spec: GameSpec) => gameSetup({
  p1: { name: spec.names.p1, packets: spec.packets.p1 },
  p2: { name: spec.names.p2, packets: spec.packets.p2 },
}, spec.first);

export function begin(spec: GameSpec): Session {
  return startSession(newGame(setupOf(spec), spec.seed), spec.seats);
}

/** Saves a game and its line in the index; past GAMES_KEEP games, the oldest finished ones go. */
export function save(spec: GameSpec, x: Session): void {
  const saved: Saved = { build: BUILD_ID, spec, choices: x.game.record.choices, ...(x.game.ahead ? { ahead: x.game.ahead } : {}), ...(x.seen ? { seen: x.seen } : {}) };
  try { localStorage.setItem(gameKey(spec.id), JSON.stringify(saved)); } catch { /* storage full or blocked: the game goes on unsaved */ }
  const last = x.game.states[x.game.states.length - 1]!;
  const entry: GameEntry = { id: spec.id, title: titleOf(spec), names: spec.names, updatedAt: Date.now(), turn: last.turn, ...(last.result ? { result: last.result } : {}) };
  const entries = [entry, ...readIndex().filter((g) => g.id !== spec.id)];
  const finished = entries.filter((g) => g.result).sort((a, b) => b.updatedAt - a.updatedAt);
  const dropped = finished.slice(Math.max(0, GAMES_KEEP - (entries.length - finished.length))).map((g) => g.id);
  writeIndex(entries.filter((g) => !dropped.includes(g.id)));
  if (dropped.length) deleteGames(dropped);
}

/** A saved game, resumed blinded; null if there is none or it no longer replays. */
export function load(id: string): { spec: GameSpec; session: Session } | null {
  try {
    readIndex(); // moves an earlier build's saved game into the list
    const raw = localStorage.getItem(gameKey(id));
    if (!raw) return null;
    const saved = JSON.parse(raw) as Saved;
    const game = restore({ setup: setupOf(saved.spec), seed: saved.spec.seed, choices: saved.choices });
    // Announcements saved by builds before they remembered the stack are dropped.
    const ahead = Object.fromEntries(Object.entries(saved.ahead ?? {}).filter(([, a]) => Array.isArray(a?.stack)));
    const resumed: Session = { game: { ...game, ahead }, ...(saved.seen ? { seen: saved.seen } : {}), holder: 'both', ...(saved.spec.seats ? { seats: saved.spec.seats } : {}) };
    // Against Claude nothing is ever blinded, so a reload comes back held by the person (principle 2).
    return { spec: saved.spec, session: { ...resumed, holder: alone(resumed) ?? 'both' } };
  } catch {
    return null;
  }
}

/**
 * The finished games against Claude still on the device, for Claude's packet pick: a game is
 * against Claude when a seat is Claude's, whatever the players are called. Deleting a game forgets it.
 */
export function pastGamesAgainstClaude(): PastGame[] {
  return listGames().flatMap((g) => {
    if (!g.result) return [];
    try {
      const spec = (JSON.parse(localStorage.getItem(gameKey(g.id)) ?? 'null') as Saved | null)?.spec;
      const seats = seatsOf(spec?.seats);
      const claude = (['p1', 'p2'] as const).find((p) => isBot(seats, p));
      const seat = claude && seats[claude];
      if (!spec || !claude || !seat || seat.kind === 'human') return [];
      return [{ at: g.updatedAt, claude, persona: persona(seat.persona, localStorage).name, names: spec.names, packets: spec.packets, ...(spec.pick ? { pick: spec.pick } : {}), result: g.result, turn: g.turn }];
    } catch { return []; }
  });
}

/** Player 2's seat as last set up: a person, or a bot with its persona and how its packets were chosen. */
export interface LastOpponent { bot: boolean; provider: string; persona: string; packets: string }

type LastSetup = Pick<GameSpec, 'names' | 'packets' | 'colors'> & { opponent: LastOpponent; random: Record<PlayerId, boolean> };

/** The last names, packets, colours, Player 2's seat and which people chose random packets, to pre-fill the next setup. */
export function lastSetup(): Partial<LastSetup> {
  try { return JSON.parse(localStorage.getItem(SETUP_KEY) ?? '{}') as Partial<LastSetup>; } catch { return {}; }
}

export function rememberSetup(setup: LastSetup): void {
  const { names, packets, colors, opponent, random } = setup;
  try { localStorage.setItem(SETUP_KEY, JSON.stringify({ names, packets, colors, opponent, random })); } catch { /* not remembered */ }
}

/**
 * A rematch: the same players and decks with a fresh seed, except that a player whose packets were
 * random gets a fresh draw (PRD, "Rules and formats"). Who plays first is still to choose.
 */
export function rematchOf(spec: GameSpec, seed: number): Omit<GameSpec, 'first'> {
  const { first: _first, ...rest } = spec;
  // Games saved before `random` was kept say only that the bot's packets, always Player 2's, were random.
  const random: PlayerId[] = spec.random ?? (spec.pick?.by === 'random' ? ['p2'] : []);
  return { ...rest, id: newGameId(), seed, random, packets: { ...spec.packets, ...randomDecks(seed, random) } };
}

/** A fresh game id, short enough for the address bar. */
export const newGameId = () => crypto.getRandomValues(new Uint32Array(2)).reduce((a, n) => a + n.toString(36), '').slice(0, 10);

/** The game id in the address (#game=<id>), if any. */
export const gameInUrl = (): string | null => new URLSearchParams(location.hash.slice(1)).get('game');

/** Puts the game in the address (a new history entry, so Back goes home), or takes it out. */
export function setGameInUrl(id: string | null): void {
  const base = location.pathname + location.search;
  if (id && gameInUrl() !== id) history.pushState(null, '', `${base}#game=${id}`);
  else if (!id && gameInUrl()) history.pushState(null, '', base);
}

/**
 * Claude's side of a game (D19, D25): its seats (conversation, decision records) and the dollars the
 * person allowed past the per-game limit. Kept beside the game, under its own key, and deleted with it.
 */
export interface ClaudeSave {
  seats: Partial<Record<PlayerId, Seat>>; allowed: number;
  /** The advisor's side (PRD, "The advisor"): its seat, and the advice, the person's private lines. */
  advisor?: AdvisorSave;
}

/** What Claude has cost this game, in dollars: its seats, and the advisor. */
export const sideSpent = (c: ClaudeSave): number => spent(c.seats) + adviceCost(c.advisor);

export function saveClaude(id: string, c: ClaudeSave): void {
  try { localStorage.setItem(claudeKey(id), JSON.stringify(c)); } catch {
    // Storage full: keep the conversation, drop what only the records need (the boards and token counts).
    const lean = Object.fromEntries(Object.entries(c.seats).map(([p, seat]) => [p, { ...seat, records: seat.records.map(({ board: _b, usage: _u, ...r }) => r) }]));
    try { localStorage.setItem(claudeKey(id), JSON.stringify({ ...c, seats: lean })); } catch { /* the game goes on; a reload rebuilds Claude's side from the log */ }
  }
}

/** Claude's side of a game, or null when there is none saved (a reload then rebuilds it from the game's log). */
export function loadClaude(id: string): ClaudeSave | null {
  try {
    const raw = localStorage.getItem(claudeKey(id));
    return raw ? (JSON.parse(raw) as ClaudeSave) : null;
  } catch { return null; }
}

/**
 * A game's record, to hand to Claude Code for analysis (v3.5 M4 task 8, feeding M3's mistakes log):
 * the game as saved (packets, seed, every decision, so any position can be replayed) and Claude's
 * side, with its reasoning, cost and words at each decision. Shared as a file where the device can
 * (iOS: Save to Files, AirDrop), else downloaded.
 */
export async function downloadRecord(spec: GameSpec, x: Session, claude: ClaudeSave | null): Promise<void> {
  const last = x.game.states[x.game.states.length - 1]!;
  // The log whole, private lines and Claude's side included: a record is for after the game (PRD, "Log").
  const record = { build: BUILD_ID, savedAt: new Date().toISOString(), spec, choices: x.game.record.choices, turn: last.turn, ...(last.result ? { result: last.result } : {}), log: recordLog(last.events, claude), ...(claude ? { claude } : {}) };
  await shareFile(`${titleOf(spec).replace(/[^\w-]+/g, '-')}-turn-${last.turn}.json`, JSON.stringify(record));
}

/**
 * One line of a game record's log: a game event (with what one player alone saw), a chat line,
 * a change to Claude's reminder, or a line for debugging that the screen never shows.
 */
export type RecordLine =
  | ({ type: 'event' } & GameEvent)
  | { type: 'chat' | 'reminder' | 'system' | 'advice'; turn: number; from: PlayerId; text: string; time?: number; ask?: string };

/**
 * The game's log as a record carries it: every event, and Claude's chat, reminders and system
 * lines each where it happened (before the event the log had reached then).
 */
export function recordLog(events: GameEvent[], claude: ClaudeSave | null): RecordLine[] {
  type Extra = { at: number; line: RecordLine };
  const extra: Extra[] = Object.entries(claude?.seats ?? {}).flatMap(([p, seat]): Extra[] => [
    ...(seat.chat ?? []).map((l) => ({ at: l.at, line: { type: 'chat' as const, turn: l.turn, from: l.from, text: l.text } })),
    ...seat.records.flatMap((r) => (r.reminder === undefined || r.undone ? [] : [{ at: r.reminder?.at ?? 0, line: { type: 'reminder' as const, turn: r.turn, from: p as PlayerId, text: r.reminder?.text ?? '' } }])),
    ...(seat.systemLines ?? []).map((l) => ({ at: l.at, line: { type: 'system' as const, turn: l.turn, from: p as PlayerId, text: l.text, time: l.time } })),
  ]).concat((claude?.advisor?.lines ?? []).map((l): Extra => ({ at: l.at, line: { type: 'advice' as const, turn: l.turn, from: claude!.advisor!.seat.me, text: l.text, ...(l.ask ? { ask: l.ask } : {}) } })))
    .sort((a, b) => a.at - b.at);
  const out: RecordLine[] = [];
  let k = 0;
  events.forEach((e, i) => {
    while (k < extra.length && extra[k]!.at <= i) out.push(extra[k++]!.line);
    out.push({ type: 'event', ...e });
  });
  while (k < extra.length) out.push(extra[k++]!.line);
  return out;
}

/** Every refused answer of Claude's in the games saved on this device (M5: the Claude errors log, D6), newest game first. */
export function refusals(): object[] {
  return listGames().flatMap((g) => {
    const side = loadClaude(g.id);
    return Object.values(side?.seats ?? {}).flatMap((seat) => seat.records.filter((r) => r.refusals?.length).map((r) => ({
      game: g.title, gameId: g.id, ...(seat.brain ? playedBy(seat.brain) : { provider: 'claude' }), turn: r.turn, step: r.step, kind: r.kind, how: r.how, question: r.question, answer: r.answer, refusals: r.refusals, choice: r.choice,
    })));
  });
}

/**
 * A saved game as it's stored, for when the game can't be opened (PRD, "Home screen": a long press on
 * its row): its setup and every choice, and Claude's side, with nothing replayed or drawn, so a game
 * that breaks on loading can still reach Claude Code. It replays into the full record.
 */
export async function downloadSaved(g: GameEntry): Promise<void> {
  const raw = localStorage.getItem(gameKey(g.id));
  if (!raw) return;
  const claude = loadClaude(g.id);
  const record = { ...(JSON.parse(raw) as Saved), savedAt: new Date().toISOString(), turn: g.turn, ...(g.result ? { result: g.result } : {}), ...(claude ? { claude } : {}) };
  await shareFile(`${g.title.replace(/[^\w-]+/g, '-')}-turn-${g.turn}-saved.json`, JSON.stringify(record));
}

/** Shares a JSON file where the device can (iOS: Save to Files, AirDrop), else downloads it. */
export async function shareFile(name: string, json: string): Promise<void> {
  const file = new File([json], name, { type: 'application/json' });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
  } catch (e) {
    if ((e as Error).name === 'AbortError') return; // the person closed the share sheet
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
