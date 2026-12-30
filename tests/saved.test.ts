/** Saved games: at most five in progress, the last twenty finished kept, and an earlier build's single game moved into the list. */
import { beforeEach, describe, expect, it } from 'vitest';
import { act } from './engine-support';
import { begin, canStartGame, deleteGames, GAMES_KEEP, listGames, load, loadClaude, ONGOING_MAX, pastGamesAgainstClaude, recordLog, refusals, rematchOf, save, saveClaude, titleOf, type GameSpec } from '../src/ui/saved';
import type { Session } from '../src/host/session';
import { isBot, people, seatsOf } from '../src/host/seats';
import { printing } from '../src/cards/pool';
import earlier from './saved-3.17.2.json';

class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
  keys() { return [...this.m.keys()]; }
}
const store = new MemoryStorage();
(globalThis as unknown as { localStorage: MemoryStorage }).localStorage = store;

const spec = (id: string, title?: string): GameSpec => ({
  id, names: { p1: 'Lawrence', p2: 'Claire' }, packets: { p1: ['bb-firebending', 'bb-attacking', 'bb-zuko-tutorial'], p2: ['bb-waterbending', 'bb-allies', 'bb-spells'] },
  first: 'p1', seed: 7, ...(title ? { title } : {}),
});

/** The session after Claire resigns: a finished game. */
function finished(x: Session): Session {
  const s = x.game.states[x.game.states.length - 1]!;
  const over = act(s, { kind: 'concede', player: 'p2' });
  return { ...x, game: { ...x.game, states: [...x.game.states, over] } };
}

describe('saved games', () => {
  beforeEach(() => store.clear());

  it('rematches with the same decks, and a fresh draw for a player whose packets were random', () => {
    const last = spec('a');
    expect(rematchOf(last, 8)).toMatchObject({ names: last.names, seed: 8, packets: last.packets });
    expect(rematchOf(last, 8).id).not.toBe('a');
    const mine = rematchOf({ ...last, random: ['p1'] }, 8);
    expect(mine.packets.p2).toEqual(last.packets.p2);
    expect(mine.packets.p1).not.toEqual(last.packets.p1);
    // The next rematch draws again, and both players' draws are their own.
    expect(rematchOf({ ...mine, first: 'p1' }, 9).packets.p1).not.toEqual(mine.packets.p1);
    const both = rematchOf({ ...last, random: ['p1', 'p2'] }, 8).packets;
    for (const p of [both.p1, both.p2]) expect(new Set(p).size).toBe(3);
    expect(both.p1).not.toEqual(both.p2);
    // A game saved before `random` was kept, against a bot on random packets.
    const earlierBot = rematchOf({ ...last, pick: { by: 'random' } }, 8).packets;
    expect(earlierBot.p1).toEqual(last.packets.p1);
    expect(earlierBot.p2).not.toEqual(last.packets.p2);
  });

  it("opens a game saved by 3.17.2, whose pool had other products' printings of some cards, and replays it the same", () => {
    store.setItem(`tt3.game.${earlier.saved.spec.id}`, JSON.stringify(earlier.saved));
    const game = load(earlier.saved.spec.id)!.session.game;
    expect(game.states).toHaveLength(earlier.states);
    const s = game.states[game.states.length - 1]!;
    const names = (zone: (z: string) => boolean) => Object.values(s.objects).filter((o) => zone(o.zone)).map((o) => s.setup.cards[o.card]!.name).sort();
    expect({ turn: s.turn, life: [s.players.p1.life, s.players.p2.life], result: s.result, battlefield: names((z) => z === 'battlefield'), graveyards: names((z) => z.endsWith('graveyard')) })
      .toEqual(earlier.final);
    const thriving = Object.values(s.objects).find((o) => s.setup.cards[o.card]!.name === 'Thriving Bluff')!;
    expect(printing(thriving.card).set).toBe('tle');
  });

  it("keeps Claude's side with the game, and deletes it with the game", () => {
    save(spec('c'), begin(spec('c')));
    expect(loadClaude('c')).toBeNull(); // none yet: a reload rebuilds it from the game's log
    const side = { seats: { p2: { me: 'p2', records: [{ cost: 0.01 }] } }, allowed: 3 } as unknown as Parameters<typeof saveClaude>[1];
    saveClaude('c', side);
    expect(loadClaude('c')).toEqual(side);
    expect(refusals()).toEqual([]);
    saveClaude('c', { ...side, seats: { p2: { me: 'p2', records: [{ turn: 3, kind: 'priority', cost: 0, refusals: ['Not enough mana'] }, { turn: 4, cost: 0 }] } } } as unknown as typeof side);
    expect(refusals()).toEqual([expect.objectContaining({ gameId: 'c', game: 'Lawrence vs Claire', turn: 3, refusals: ['Not enough mana'] })]);
    deleteGames(['c']);
    expect(loadClaude('c')).toBeNull();
  });

  it("lists finished games against Claude for its pick, by seat and not by name, and forgets deleted ones", () => {
    const pick = { by: 'claude' as const, play: true, how: 'asked' as const, reasoning: 'Fliers.', calls: 1, ms: 1, cost: 0.01 };
    const vsClaude = { ...spec('vs'), names: { p1: 'Lawrence', p2: 'Claude' }, seats: { p2: { kind: 'claude' as const, persona: 'expert' } }, pick };
    const named = { ...spec('named'), names: { p1: 'Lawrence', p2: 'Claude' } }; // two people, one called Claude
    const ongoing = { ...vsClaude, id: 'ongoing' };
    save(vsClaude, finished(begin(vsClaude)));
    save(named, finished(begin(named)));
    save(ongoing, begin(ongoing));
    expect(pastGamesAgainstClaude()).toEqual([expect.objectContaining({ claude: 'p2', persona: 'The Quiet Expert', packets: vsClaude.packets, pick, result: expect.objectContaining({ winner: 'p1' }) })]);
    expect(load('vs')!.spec.pick).toEqual(pick);
    deleteGames(['vs']);
    expect(pastGamesAgainstClaude()).toEqual([]);
  });

  it('names a game by its title, or by its players', () => {
    expect(titleOf(spec('a', 'Friday rematch'))).toBe('Friday rematch');
    expect(titleOf(spec('a', '  '))).toBe('Lawrence vs Claire');
  });

  it('lists games in progress and allows at most five', () => {
    for (let i = 0; i < ONGOING_MAX; i++) { expect(canStartGame()).toBe(true); save(spec(`g${i}`), begin(spec(`g${i}`))); }
    expect(listGames()).toHaveLength(ONGOING_MAX);
    expect(canStartGame()).toBe(false);
    expect(load('g0')?.spec.id).toBe('g0');
  });

  it('keeps the last ten games, dropping the oldest finished ones, never one in progress', () => {
    for (let i = 0; i < GAMES_KEEP + 3; i++) save(spec(`f${i}`), finished(begin(spec(`f${i}`))));
    expect(listGames()).toHaveLength(GAMES_KEEP);
    expect(listGames().every((g) => g.result?.winner === 'p1')).toBe(true);
    expect(store.keys().filter((k) => k.startsWith('tt3.game.'))).toHaveLength(GAMES_KEEP);
    // Games in progress count toward the ten, and push out finished ones, not each other.
    for (let i = 0; i < 4; i++) save(spec(`g${i}`), begin(spec(`g${i}`)));
    const games = listGames();
    expect(games).toHaveLength(GAMES_KEEP);
    expect(games.filter((g) => !g.result)).toHaveLength(4);
    expect(games.some((g) => g.id === 'f12') && !games.some((g) => g.id === 'f6')).toBe(true);
    expect(canStartGame()).toBe(true); // finished games don't count toward the five in progress
  });

  it("moves an earlier build's single saved game into the list", () => {
    store.setItem('tt3.game', JSON.stringify({ build: 'x', spec: spec('old'), choices: [], facing: 'p1', revealed: false }));
    expect(listGames().map((g) => g.id)).toEqual(['old']);
    expect(store.getItem('tt3.game')).toBeNull();
    expect(load('old')).not.toBeNull();
  });

  it('keeps who sits where; a game saved without seats is two people', () => {
    save(spec('people'), begin(spec('people')));
    expect(load('people')!.spec.seats).toBeUndefined();
    expect(seatsOf(load('people')!.spec.seats)).toEqual({ p1: { kind: 'human' }, p2: { kind: 'human' } });
    const vsClaude = { ...spec('claude'), seats: { p2: { kind: 'claude' as const, persona: 'teacher' } } };
    save(vsClaude, begin(vsClaude));
    const seats = seatsOf(load('claude')!.spec.seats);
    expect([people(seats), isBot(seats, 'p2'), isBot(seats, 'p1')]).toEqual([1, true, false]);
    // Seats saved by earlier builds: 'person' is a human, 'claude' any bot, with `provider` naming Gemini.
    expect(seatsOf({ p1: { kind: 'person' }, p2: { kind: 'claude', persona: 'toph', provider: 'gemini' } })).toEqual({ p1: { kind: 'human' }, p2: { kind: 'gemini', persona: 'toph' } });
    expect(seatsOf({ p2: { kind: 'claude', persona: 'toph' } }).p2).toEqual({ kind: 'claude', persona: 'toph' });
  });

  it("a record's log is the game's events with Claude's chat, reminders and system lines, each where it happened", () => {
    const events = [{ turn: 1, text: 'Lawrence plays Forest' }, { turn: 1, text: '', seen: { by: 'p2' as const, text: 'Claude scries 1: on top Plains' } }, { turn: 2, text: 'Claude plays Plains' }];
    const seat = {
      chat: [{ from: 'p1', text: 'hi', at: 1, turn: 1 }],
      records: [{ turn: 2, reminder: { text: 'Blaze later', turn: 2, at: 2 } }, { turn: 2, reminder: null, undone: true }],
      systemLines: [{ at: 3, turn: 2, time: 5, text: 'Claude gave no answer' }],
    };
    const log = recordLog(events, { seats: { p2: seat as never }, allowed: 0 });
    expect(log.map((l) => [l.type, l.text])).toEqual([
      ['event', 'Lawrence plays Forest'],
      ['chat', 'hi'],
      ['event', ''],
      ['reminder', 'Blaze later'],
      ['event', 'Claude plays Plains'],
      ['system', 'Claude gave no answer'],
    ]);
    expect(log[2]).toMatchObject({ seen: { by: 'p2', text: 'Claude scries 1: on top Plains' } });
  });
});

