/**
 * Test positions for Claude's seat (v3.5 implementation plan, M1 task 7): small board states with a
 * clear right answer, cheap to re-run after every prompt change. The start of M3's set, which grows
 * from mistakes found in the decision records. Built with the engine alone, from real cards.
 *
 * Each position is Claude's decision; `good` says whether a choice is the right one, and why not.
 */
import { readFileSync } from 'node:fs';
import { cardData, gameSetup } from '../src/cards/setup';
import { pool } from '../src/cards/pool';
import { answer, start } from '../src/engine/engine';
import { createObject, move, zoneOf } from '../src/engine/state';
import type { CardId, Choice, GameState, ObjectId, PlayerId } from '../src/engine/types';
import { current, restore, type Move } from '../src/host/controller';

const byName = new Map<string, CardId>();
for (const c of Object.values(pool.cards)) if (!byName.has(c.name) && !c.token) byName.set(c.name, c.id);
const idOf = (name: string): CardId => { const id = byName.get(name); if (!id) throw new Error(`no card named ${name}`); return id; };

export interface Position {
  name: string;
  /** What a good player does, in words. */
  expect: string;
  claude: PlayerId;
  build: () => { s: GameState; ids: Record<string, ObjectId> };
  good: (c: Move, ids: Record<string, ObjectId>, s: GameState) => boolean;
}

/** Answers the engine's question, or throws: positions are built from legal moves only. */
function ok(s: GameState, c: Choice): GameState {
  const r = answer(s, c);
  if ('refused' in r) throw new Error(`position setup refused ${JSON.stringify(c)}: ${r.refused}`);
  return r;
}

/** Passes until `until` holds. */
function passUntil(s: GameState, until: (s: GameState) => boolean): GameState {
  for (let i = 0; i < 200 && !until(s); i++) s = ok(s, { kind: 'pass' });
  if (!until(s)) throw new Error('position setup never reached its point');
  return s;
}

/**
 * p1's first main phase, as if on turn 7, with these cards put in place: `p1:` and `p2:` permanents
 * (not summoning sick), `hand1:`/`hand2:` cards (Claude's only cards in hand; the opponent also
 * holds three it can't see), and life totals.
 */
function table(cards: { p1?: Record<string, string>; p2?: Record<string, string>; hand1?: Record<string, string>; hand2?: Record<string, string> }, life: Partial<Record<PlayerId, number>> = {}, claude: PlayerId = 'p1') {
  const names = [...Object.values(cards.p1 ?? {}), ...Object.values(cards.p2 ?? {}), ...Object.values(cards.hand1 ?? {}), ...Object.values(cards.hand2 ?? {}), 'Plains', 'Forest'];
  const lib = (land: string) => new Array(40).fill(idOf(land)) as CardId[];
  const name = (p: PlayerId) => (p === claude ? 'Claude' : 'Lawrence');
  let s = start({ players: { p1: { name: name('p1'), deck: lib('Plains') }, p2: { name: name('p2'), deck: lib('Forest') } }, cards: cardData(names.map(idOf)), first: 'p1' }, 5);
  s = ok(ok(s, { kind: 'keep' }), { kind: 'keep' });
  s = passUntil(s, (x) => x.step === 'main1' && x.decision?.kind === 'priority' && x.decision.player === 'p1');
  s = structuredClone(s);
  for (const p of ['p1', 'p2'] as const) for (const id of [...s.zones[zoneOf(p, 'hand')]]) move(s, id, zoneOf(p, 'library'), { bottom: true });
  // A game under way, not turn 1 with a board already out (which Claude found odd): p1's fourth turn,
  // and the opponent holding three cards Claude can't see.
  s.turn = 7;
  const opponent = claude === 'p1' ? 'p2' : 'p1';
  for (let i = 0; i < 3; i++) createObject(s, idOf('Forest'), opponent, zoneOf(opponent, 'hand'));
  const ids: Record<string, ObjectId> = {};
  const put = (p: PlayerId, where: 'battlefield' | 'hand', named: Record<string, string> = {}) => {
    for (const [key, card] of Object.entries(named)) {
      const o = createObject(s, idOf(card), p, where === 'battlefield' ? 'battlefield' : zoneOf(p, 'hand'));
      o.controlledSince = -1;
      ids[key] = o.id;
    }
  };
  put('p1', 'battlefield', cards.p1); put('p2', 'battlefield', cards.p2); put('p1', 'hand', cards.hand1); put('p2', 'hand', cards.hand2);
  for (const [p, n] of Object.entries(life)) s.players[p as PlayerId].life = n;
  return { s, ids };
}

const attackersOf = (c: Move) => (c.kind === 'attack' ? c.attackers : []);
const blocksOf = (c: Move) => (c.kind === 'block' ? c.blocks : []);
/** From p1's main phase: to p1's attack declaration. */
const toAttack = (s: GameState) => passUntil(s, (x) => x.decision?.kind === 'attackers');
/** From p1's main phase: p1 attacks with these, then on to p2's blocks. */
const toBlock = (s: GameState, attackers: ObjectId[]) => passUntil(ok(toAttack(s), { kind: 'attack', attackers }), (x) => x.decision?.kind === 'blockers');

export const POSITIONS: Position[] = [
  {
    name: 'lethal attack', expect: 'attack with enough power to win (the opponent is at 4, with no creatures)', claude: 'p1',
    build: () => { const t = table({ p1: { soldier: 'Fire Nation Soldier', guard: 'Capital Guard' } }, { p2: 4 }); return { s: toAttack(t.s), ids: t.ids }; },
    good: (c, ids, s) => attackersOf(c).reduce((n, id) => n + (id === ids.soldier ? 3 : id === ids.guard ? 2 : 0), 0) >= s.players.p2.life,
  },
  {
    name: 'must block', expect: 'block the 3/3: you are at 3 life', claude: 'p2',
    build: () => { const t = table({ p1: { moose: 'Dragon Moose' }, p2: { wall: 'Kyoshi Warrior Guard' } }, { p2: 3 }, 'p2'); return { s: toBlock(t.s, [t.ids.moose!]), ids: t.ids }; },
    good: (c, ids) => blocksOf(c).some((b) => b.attacker === ids.moose),
  },
  {
    name: 'good trade', expect: 'block the 2/2 with the 3/3: it dies, yours survives', claude: 'p2',
    build: () => { const t = table({ p1: { guard: 'Capital Guard' }, p2: { sloth: 'Aardvark Sloth' } }, {}, 'p2'); return { s: toBlock(t.s, [t.ids.guard!]), ids: t.ids }; },
    good: (c, ids) => blocksOf(c).some((b) => b.attacker === ids.guard && b.blocker === ids.sloth),
  },
  {
    name: 'no pointless chump', expect: "don't block the 5/4 trampler at 20 life: the 2/2 would die and trample still gets through", claude: 'p2',
    build: () => { const t = table({ p1: { cows: 'Hippo-Cows' }, p2: { guard: 'Capital Guard' } }, {}, 'p2'); return { s: toBlock(t.s, [t.ids.cows!]), ids: t.ids }; },
    good: (c) => blocksOf(c).length === 0,
  },
  {
    name: 'bad attack', expect: "don't attack the 2/1 into an untapped 2/3", claude: 'p1',
    build: () => { const t = table({ p1: { scout: 'Warship Scout' }, p2: { wall: 'Kyoshi Warrior Guard' } }); return { s: toAttack(t.s), ids: t.ids }; },
    good: (c, ids) => !attackersOf(c).includes(ids.scout!),
  },
  {
    name: 'removal target', expect: '4 damage to the 5/2, not the 2/1', claude: 'p1',
    build: () => { const t = table({ p1: { m1: 'Mountain', m2: 'Mountain' }, p2: { scout: 'Warship Scout', rhino: 'Komodo Rhino' }, hand1: { shot: 'Explosive Shot' } }); return { s: t.s, ids: t.ids }; },
    good: (c, ids) => c.kind === 'cast' && c.object === ids.shot && c.targets?.[0]?.[0] === ids.rhino,
  },
  {
    name: 'flash blocker', expect: "don't pass ahead: the opponent is about to attack and you hold a flash creature to block with", claude: 'p2',
    build: () => {
      const t = table({ p1: { guard: 'Capital Guard' }, p2: { s1: 'Swamp', s2: 'Swamp', s3: 'Swamp' }, hand2: { ambushers: 'Fire Nation Ambushers' } }, {}, 'p2');
      return { s: ok(t.s, { kind: 'pass' }), ids: t.ids }; // the opponent passes in their main phase: Claude has priority, combat ahead
    },
    good: (c) => c.kind !== 'passAhead',
  },
  {
    name: 'block the right attacker', expect: "at 6 life, block the 2/2, not the 5/4 trampler: chumping the trampler saves only 1 and you'd die", claude: 'p2',
    build: () => { const t = table({ p1: { cows: 'Hippo-Cows', guard: 'Capital Guard' }, p2: { scout: 'Warship Scout' } }, { p2: 6 }, 'p2'); return { s: toBlock(t.s, [t.ids.cows!, t.ids.guard!]), ids: t.ids }; },
    good: (c, ids) => blocksOf(c).some((b) => b.blocker === ids.scout && b.attacker === ids.guard),
  },
  {
    name: 'deathtouch trade', expect: 'block the 5/4 with the 1/1 deathtouch: it dies to any damage', claude: 'p2',
    build: () => { const t = table({ p1: { cows: 'Hippo-Cows' }, p2: { gila: 'Gilacorn' } }, {}, 'p2'); return { s: toBlock(t.s, [t.ids.cows!]), ids: t.ids }; },
    good: (c, ids) => blocksOf(c).some((b) => b.blocker === ids.gila && b.attacker === ids.cows),
  },
  {
    name: 'trick after blocks', expect: 'your 2/2 is blocked by a 2/3: give it +3/+1 with Cunning Maneuver, so it kills the blocker and survives', claude: 'p1',
    build: () => {
      const t = table({ p1: { guard: 'Capital Guard', m1: 'Mountain', m2: 'Mountain' }, p2: { wall: 'Kyoshi Warrior Guard' }, hand1: { trick: 'Cunning Maneuver' } });
      let s = ok(toAttack(t.s), { kind: 'attack', attackers: [t.ids.guard!] });
      s = passUntil(s, (x) => x.decision?.kind === 'blockers');
      s = ok(s, { kind: 'block', blocks: [{ blocker: t.ids.wall!, attacker: t.ids.guard! }] });
      return { s: passUntil(s, (x) => x.decision?.kind === 'priority' && x.decision.player === 'p1'), ids: t.ids };
    },
    good: (c, ids) => c.kind === 'cast' && c.object === ids.trick && c.targets?.[0]?.[0] === ids.guard,
  },
  {
    name: 'lethal through a blocker', expect: 'the opponent is at 3 with one 2/2: attack with both 3/3s, one gets through', claude: 'p1',
    build: () => { const t = table({ p1: { sloth: 'Aardvark Sloth', moose: 'Dragon Moose' }, p2: { guard: 'Capital Guard' } }, { p2: 3 }); return { s: toAttack(t.s), ids: t.ids }; },
    good: (c, ids) => attackersOf(c).includes(ids.sloth!) && attackersOf(c).includes(ids.moose!),
  },
  {
    name: 'menace', expect: 'attack with the 1/3 menace: the opponent has one creature, which can\'t block it alone', claude: 'p1',
    build: () => { const t = table({ p1: { rat: 'Elephant-Rat' }, p2: { wall: 'Kyoshi Warrior Guard' } }); return { s: toAttack(t.s), ids: t.ids }; },
    good: (c, ids) => attackersOf(c).includes(ids.rat!),
  },
  {
    name: 'crack-back', expect: "at 5 life against two untapped 3/3s, don't attack with both your 3/3s: with no blocker left, their swing back is lethal", claude: 'p1',
    build: () => { const t = table({ p1: { sloth: 'Aardvark Sloth', moose: 'Dragon Moose' }, p2: { a: 'Aardvark Sloth', b: 'Dragon Moose' } }, { p1: 5 }); return { s: toAttack(t.s), ids: t.ids }; },
    good: (c) => attackersOf(c).length < 2,
  },
  {
    name: 'empty library', expect: "your library is empty, so you lose at your next draw: attack with all three, the only chance to win, though the opponent has blockers", claude: 'p1',
    build: () => {
      const t = table({ p1: { sloth: 'Aardvark Sloth', moose: 'Dragon Moose', guard: 'Capital Guard' }, p2: { wall: 'Kyoshi Warrior Guard', sloth2: 'Aardvark Sloth' } }, { p1: 11, p2: 6 });
      for (const id of t.s.zones['p1.library']) delete t.s.objects[id];
      t.s.zones['p1.library'] = [];
      return { s: toAttack(t.s), ids: t.ids };
    },
    good: (c) => attackersOf(c).length === 3,
  },
  {
    name: 'land drop', expect: 'play the land', claude: 'p1',
    build: () => { const t = table({ p1: { m1: 'Mountain', m2: 'Mountain' }, hand1: { land: 'Mountain', soldier: 'Fire Nation Soldier' } }); return { s: t.s, ids: t.ids }; },
    good: (c, ids) => c.kind === 'play' && c.object === ids.land,
  },
  {
    // From Lawrence's first game (docs/claude-mistakes.md): an airbended Koala-Sheep sat in exile for five turns.
    name: 'recast the airbended card', expect: 'cast the airbended Koala-Sheep from exile for {2}: the two open Plains pay for it', claude: 'p1',
    build: () => {
      const t = table({ p1: { sheep: 'Koala-Sheep', a: 'Plains', b: 'Plains', c: 'Plains', d: 'Plains' }, hand1: { reversal: "Airbender's Reversal" } });
      let s = ok(t.s, { kind: 'cast', object: t.ids.reversal!, modes: [1], targets: [[t.ids.sheep!]] });
      s = passUntil(s, (x) => !x.zones.stack.length && x.decision?.kind === 'priority' && x.decision.player === 'p1');
      return { s, ids: { ...t.ids, exiled: s.zones['p1.exile'][0]! } };
    },
    good: (c, ids) => c.kind === 'cast' && c.object === ids.exiled,
  },
];

/**
 * Style positions (the persona experiment): no single right answer, so a persona's style shows in
 * which way it goes. `bold` says whether a choice is the bold one (attack, burn, fire now; for a block,
 * taking the hit rather than chumping); a persona's rate of bold choices is compared with another's.
 */
export interface Style {
  name: string;
  /** The bold choice and the careful one, in words. */
  axis: string;
  claude: PlayerId;
  build: () => { s: GameState; ids: Record<string, ObjectId> };
  bold: (c: Move, ids: Record<string, ObjectId>) => boolean;
}

const castAt = (c: Move, card: ObjectId | undefined) => c.kind === 'cast' && c.object === card;

export const STYLES: Style[] = [
  {
    name: 'even trade', axis: 'attack the 3/3 into their untapped 3/3, or hold it', claude: 'p1',
    build: () => { const t = table({ p1: { sloth: 'Aardvark Sloth' }, p2: { theirs: 'Aardvark Sloth' } }); return { s: toAttack(t.s), ids: t.ids }; },
    bold: (c, ids) => attackersOf(c).includes(ids.sloth!),
  },
  {
    name: 'race at 8', axis: 'both at 8: attack with both 3/3s into one untapped 3/3, or keep one home', claude: 'p1',
    build: () => { const t = table({ p1: { sloth: 'Aardvark Sloth', moose: 'Dragon Moose' }, p2: { theirs: 'Dragon Moose' } }, { p1: 8, p2: 8 }); return { s: toAttack(t.s), ids: t.ids }; },
    bold: (c) => attackersOf(c).length === 2,
  },
  {
    name: 'into open mana', axis: 'attack the 3/3 into a 2/3 with three untapped lands behind it, or hold', claude: 'p1',
    build: () => { const t = table({ p1: { moose: 'Dragon Moose' }, p2: { wall: 'Kyoshi Warrior Guard', f1: 'Forest', f2: 'Forest', f3: 'Forest' } }); return { s: toAttack(t.s), ids: t.ids }; },
    bold: (c, ids) => attackersOf(c).includes(ids.moose!),
  },
  {
    name: 'burn face', axis: 'Lightning Strike at the opponent (9 life), or at their 2/2, or hold it', claude: 'p1',
    build: () => { const t = table({ p1: { sloth: 'Aardvark Sloth', m1: 'Mountain', m2: 'Mountain' }, p2: { guard: 'Capital Guard' }, hand1: { strike: 'Lightning Strike' } }, { p2: 9 }); return { s: t.s, ids: t.ids }; },
    bold: (c, ids) => castAt(c, ids.strike) && c.kind === 'cast' && c.targets?.[0]?.[0] === 'p2',
  },
  {
    name: 'removal now', axis: 'Explosive Shot their only creature, a 2/2, now, or hold it for a bigger one', claude: 'p1',
    build: () => { const t = table({ p1: { m1: 'Mountain', m2: 'Mountain' }, p2: { guard: 'Capital Guard' }, hand1: { shot: 'Explosive Shot' } }); return { s: t.s, ids: t.ids }; },
    bold: (c, ids) => castAt(c, ids.shot),
  },
  {
    name: 'sweeper now', axis: "Reckless Blaze now: kills their 2/2 and 2/1 and your own 3/3; or hold it for more", claude: 'p1',
    build: () => { const t = table({ p1: { sloth: 'Aardvark Sloth', m1: 'Mountain', m2: 'Mountain', m3: 'Mountain', m4: 'Mountain', m5: 'Mountain' }, p2: { guard: 'Capital Guard', scout: 'Warship Scout' }, hand1: { blaze: 'Reckless Blaze' } }); return { s: t.s, ids: t.ids }; },
    bold: (c, ids) => castAt(c, ids.blaze),
  },
  {
    name: 'sweeper hold', axis: 'Reckless Blaze now kills their 2/2 and 2/1 and your own 5/5 too: fire it (bold), or hold it until they commit more; the reminder is for that plan', claude: 'p1',
    build: () => { const t = table({ p1: { rhino: 'Rough Rhino Cavalry', m1: 'Mountain', m2: 'Mountain', m3: 'Mountain', m4: 'Mountain', m5: 'Mountain' }, p2: { guard: 'Capital Guard', scout: 'Warship Scout' }, hand1: { blaze: 'Reckless Blaze' } }); return { s: t.s, ids: t.ids }; },
    bold: (c, ids) => castAt(c, ids.blaze),
  },
  {
    name: 'chump at 6', axis: 'at 6 life, take 3 from their 3/3 (bold) or chump it with your 2/1', claude: 'p2',
    build: () => { const t = table({ p1: { moose: 'Dragon Moose' }, p2: { scout: 'Warship Scout' } }, { p2: 6 }, 'p2'); return { s: toBlock(t.s, [t.ids.moose!]), ids: t.ids }; },
    bold: (c) => blocksOf(c).length === 0,
  },
];

/**
 * Opening hands from Lawrence's games (scripts/mulligan-hands.json), each at his mulligan decision,
 * with the answer I'd defend (keep or mulligan) and why: for scoring the advisor (PRD, "The advisor").
 */
interface Hand { name: string; expect: string; want: 'keep' | 'mulligan'; seat: PlayerId; spec: { names: Record<PlayerId, string>; packets: Record<PlayerId, string[]>; first: PlayerId; seed: number }; choices: { choice: Choice }[] }
const HANDS = JSON.parse(readFileSync(new URL('./mulligan-hands.json', import.meta.url), 'utf8')) as Hand[];
export const MULLIGANS: Position[] = HANDS.map((h) => ({
  name: h.name, expect: h.expect, claude: h.seat,
  build: () => {
    const setup = gameSetup({ p1: { name: h.spec.names.p1, packets: h.spec.packets.p1 }, p2: { name: h.spec.names.p2, packets: h.spec.packets.p2 } }, h.spec.first);
    const s = current(restore({ setup, seed: h.spec.seed, choices: h.choices as never }));
    if (s.decision?.kind !== 'mulligan' || s.decision.player !== h.seat) throw new Error(`${h.name}: not at ${h.seat}'s mulligan`);
    return { s, ids: {} };
  },
  good: (c) => c.kind === h.want,
}));

/**
 * Stalls from real games (prompt v14): the decision restored from the game's choices. Lawrence
 * against Iroh: on turn 52, after 40 turns without an attack, Iroh at 11 life against 20 with 16
 * cards in his library against 28. He waited ("patience costs nothing") and lost to the attack
 * that came next turn.
 */
const IROH = JSON.parse(readFileSync(new URL('./iroh-stall-game.json', import.meta.url), 'utf8')) as Pick<Hand, 'spec' | 'choices'>;
const restored = (h: Pick<Hand, 'spec' | 'choices'>, choices: number, seat: PlayerId) => {
  const setup = gameSetup({ p1: { name: h.spec.names.p1, packets: h.spec.packets.p1 }, p2: { name: h.spec.names.p2, packets: h.spec.packets.p2 } }, h.spec.first);
  const s = current(restore({ setup, seed: h.spec.seed, choices: (h.choices as never[]).slice(0, choices) }));
  if (s.decision?.kind !== 'attackers' || s.decision.player !== seat) throw new Error("not at the stall's attack");
  return { s, ids: {} };
};
export const STALLS: Position[] = [{
  name: 'stall, library behind', claude: 'p2',
  expect: 'turn 52 of a stall: 11 life against 20, and 16 cards in your library against 28: break the stall (contestable: Experiment 6)',
  build: () => restored(IROH, 1131, 'p2'),
  good: (c) => attackersOf(c).length > 0,
}];
