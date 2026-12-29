/** The board's view model: the numbers it shows and where they came from. */
import { describe, expect, it } from 'vitest';
import { act } from './engine-support';
import { board, lands, passBoth, settle } from './cards/harness';
import { battlefieldRow, beats, blockPairs, damageNeeds, heaps, landsStrip, permanentWords, playerCountersFor, ptBreakdown, siblings, stackItems, stats, tapMark, targetRings } from '../src/ui/model';
import type { GameState } from '../src/engine/types';

describe('the view model', () => {
  it('breaks power and toughness down, and draws an Aura with what it enchants', () => {
    // A breakdown names the printed values, counters and effects with their durations.
    let { s, ids } = board({ p1: ['Komodo Rhino', ...lands(4, 'Forest')], hand1: ['Seismic Tutelage'] });
    s = settle(passBoth(act(s, { kind: 'cast', object: ids.hand1[0]!, targets: [[ids.p1[0]!]] })));
    expect(ptBreakdown(s, ids.p1[0]!)).toMatch(/^\d+\/\d+ = \d+\/\d+ printed, \+1\/\+1 counter$/);
    const row = battlefieldRow(s, 'p1');
    expect(row).toHaveLength(1); // the Aura is drawn with what it enchants
    expect(row[0]!.attached).toHaveLength(1);
    expect(row[0]!.pt?.up).toBe(true);
    expect(landsStrip(s, 'p1').chips).toEqual([expect.objectContaining({ name: 'Forest', pips: expect.any(Array) })]);
  });

  it('shows unspent mana apart: combat mana (until end of combat) marked as such, the rest not', () => {
    const { s } = board({ p1: lands(2, 'Mountain') });
    const t: GameState = { ...s, players: { ...s.players, p1: { ...s.players.p1, pool: { ...s.players.p1.pool, W: 1 }, combatPool: { ...s.players.p1.combatPool, R: 2 } } } };
    expect(landsStrip(t, 'p1').floating).toEqual([{ color: 'W', combat: false }, { color: 'R', combat: true }, { color: 'R', combat: true }]);
    expect(landsStrip(t, 'p1').open).toEqual([['R'], ['R']]);
  });

  it("draws a Thriving land's pip in its two colours once chosen, and a land that makes more kinds colourless", () => {
    let { s, ids } = board({ p1: ['White Lotus Hideout'], hand1: ['Thriving Moor'] });
    s = act(s, { kind: 'play', object: ids.hand1[0]! });
    s = act(s, { kind: 'color', color: 'U' });
    const chips = landsStrip(s, 'p1').chips;
    expect(chips.find((c) => c.name === 'Thriving Moor')?.pips, 'Thriving Moor, blue chosen').toEqual([{ kinds: ['B', 'U'], tapped: true }]);
    expect(chips.find((c) => c.name === 'White Lotus Hideout')?.pips, 'White Lotus Hideout').toEqual([{ kinds: ['C'], tapped: false }]);
  });

  it('names a stack item\'s targets and rings them in the caster\'s colour', () => {
    // A spell on the stack names its target, and the target carries ring 1 in the caster's colour.
    const { s, ids } = board({ p1: lands(2), p2: ['Capital Guard'], hand1: ['Lightning Strike'] });
    const cast = act(s, { kind: 'cast', object: ids.hand1[0]!, targets: [[ids.p2[0]!]] });
    expect(stackItems(cast)[0]).toMatchObject({ n: 1, name: 'Lightning Strike', controller: 'p1', targets: 'Capital Guard', targetsGone: false });
    expect(targetRings(cast).get(ids.p2[0]!)).toEqual([{ n: 1, controller: 'p1' }]);
  });

  it('marks a creature that came under its controller\'s control this turn as summoning sick', () => {
    const { s, ids } = board({ p1: ['Komodo Rhino', ...lands(2)], hand1: ['Capital Guard'] });
    const after = settle(passBoth(act(s, { kind: 'cast', object: ids.hand1[0]! })));
    const row = battlefieldRow(after, 'p1');
    expect(row.find((p) => p.name === 'Capital Guard')?.sick).toBe(true);
    expect(row.find((p) => p.name === 'Komodo Rhino')?.sick).toBe(false);
  });

  it('gathers identical permanents into heaps, and keeps apart any that differ or are marked', () => {
    const { s, ids } = board({ p1: ['Capital Guard', 'Komodo Rhino', 'Capital Guard', 'Capital Guard'] });
    const [g1, rhino, g2, g3] = ids.p1 as [string, string, string, string];
    const shape = (st: GameState, apart?: (id: string) => boolean) => heaps(st, battlefieldRow(st, 'p1'), apart).map((h) => h.ids);
    expect(shape(s)).toEqual([[g1, g2, g3], [rhino]]); // each heap sits where its first card does
    const changed = (f: (st: GameState) => void) => { const st = structuredClone(s); f(st); return st; };
    expect(shape(changed((st) => { st.objects[g2]!.tapped = true; }))).toEqual([[g1, g3], [rhino], [g2]]);
    expect(shape(changed((st) => { st.objects[g3]!.counters['+1/+1'] = 1; }))).toEqual([[g1, g2], [rhino], [g3]]);
    expect(shape(changed((st) => { st.objects[g1]!.damage = 1; }))).toEqual([[g1], [rhino], [g2, g3]]);
    expect(shape(changed((st) => { st.objects[g1]!.attacking = 'p2'; }))).toEqual([[g1], [rhino], [g2, g3]]);
    expect(shape(changed((st) => { st.objects[g1]!.controlledSince = st.turn; }))).toEqual([[g1], [rhino], [g2, g3]]); // summoning sick
    expect(shape(s, (id) => id === g2)).toEqual([[g1, g3], [rhino], [g2]]);
    // How the board marks a card (glowing, pickable) splits a heap too.
    expect(heaps(s, battlefieldRow(s, 'p1'), undefined, (id) => (id === g3 ? 'glow' : '')).map((h) => h.ids)).toEqual([[g1, g2], [rhino], [g3]]);
  });

  it('steps a full view through the row, strip or hand a card sits in, and never into a hidden hand', () => {
    const { s, ids } = board({ p1: ['Komodo Rhino', 'Capital Guard', ...lands(2)], hand1: ['Lightning Strike', 'Capital Guard'] });
    expect(siblings(s, ids.p1[1]!, 'p1')).toEqual([ids.p1[0], ids.p1[1]]);
    expect(siblings(s, ids.p1[2]!, 'p1')).toEqual([ids.p1[2], ids.p1[3]]);
    expect(siblings(s, ids.hand1[0]!, 'p1').slice(-2)).toEqual(ids.hand1);
    expect(siblings(s, ids.hand1[0]!, null)).toEqual([]);
  });

  it('plays back each resolution with what it changed, and skips passes', () => {
    // Seismic Tutelage resolves (the Aura enters), then its trigger resolves (+1/+1 counter on the Rhino).
    const { s, ids } = board({ p1: ['Komodo Rhino', ...lands(4, 'Forest')], hand1: ['Seismic Tutelage'] });
    const states: GameState[] = [s];
    const push = (c: Parameters<typeof act>[1]) => { states.push(act(states[states.length - 1]!, c)); };
    push({ kind: 'cast', object: ids.hand1[0]!, targets: [[ids.p1[0]!]] });
    while (states[states.length - 1]!.zones.stack.length || states[states.length - 1]!.pendingTriggers.length) push({ kind: 'pass' });
    const bs = beats(states, 0, states.length - 1);
    expect(bs.map((b) => b.title)).toEqual(['Seismic Tutelage', "Seismic Tutelage's ability"]);
    expect(bs[1]!.pulses.get(ids.p1[0]!)).toMatchObject({ kind: 'up' });
    expect(bs[1]!.pulses.get(ids.p1[0]!)!.label).toBe('+1/+1 counter'); // named once, as a counter
    expect(bs[1]!.text).toBe('When this Aura enters, put a +1/+1 counter on enchanted creature.');
  });

  it('draws an Aura with what it enchants, whoever controls it, and steps through it in the row', () => {
    // Lawrence casts Path to Redemption on Claire's Capital Guard: it sits in Claire's row, before the Guard.
    const { s, ids } = board({ p1: lands(2, 'Plains'), p2: ['Komodo Rhino', 'Capital Guard'], hand1: ['Path to Redemption'] });
    const after = settle(passBoth(act(s, { kind: 'cast', object: ids.hand1[0]!, targets: [[ids.p2[1]!]] })));
    const aura = after.zones.battlefield.find((id) => after.objects[id]!.attachedTo === ids.p2[1])!;
    expect(battlefieldRow(after, 'p1').map((p) => p.id)).not.toContain(aura);
    const guard = battlefieldRow(after, 'p2').find((p) => p.id === ids.p2[1])!;
    expect(guard.attached.map((a) => [a.id, a.controller])).toEqual([[aura, 'p1']]);
    expect(siblings(after, aura, null)).toEqual([ids.p2[0], aura, ids.p2[1]]);
  });
});

describe('player counters', () => {
  it('the stats bar lists the counters a player has, and a card that counts them says how many its controller has', () => {
    const { s, ids } = board({ p1: ['Toph, Earthbending Master'], p2: ['Forest'] });
    expect(stats(s, 'p1').counters, 'none yet').toEqual([]);
    expect(playerCountersFor(s, ids.p1[0]!)).toEqual([{ player: 'p1', kind: 'experience', n: 0 }]);
    s.players.p1.counters.experience = 3;
    expect(stats(s, 'p1').counters).toEqual([{ kind: 'experience', n: 3 }]);
    expect(stats(s, 'p2').counters, "the opponent's").toEqual([]);
    expect(playerCountersFor(s, ids.p1[0]!)).toEqual([{ player: 'p1', kind: 'experience', n: 3 }]);
    expect(playerCountersFor(s, ids.p2[0]!), 'a card that names none').toEqual([]);
  });
});

describe('tapMark', () => {
  it("shows a land's pip, dimmed when tapped, and the tap symbol on anything else only when tapped (a choice's chips)", () => {
    const { s, ids } = board({ p1: ['Komodo Rhino', 'Forest', 'Mountain', 'Forest'] });
    const tapped = (t: GameState, id: string): GameState => ({ ...t, objects: { ...t.objects, [id]: { ...t.objects[id]!, tapped: true } } });
    const t = tapped(tapped(s, ids.p1[1]!), ids.p1[0]!);
    expect(tapMark(t, ids.p1[1]!)).toEqual({ kind: 'pip', kinds: ['G'], tapped: true });
    expect(tapMark(t, ids.p1[2]!)).toEqual({ kind: 'pip', kinds: ['R'], tapped: false });
    expect(tapMark(t, ids.p1[0]!)).toEqual({ kind: 'tapped' });
    expect(tapMark(s, ids.p1[0]!)).toBeNull();
  });

  it('marks an earthbent land as the creature it is: the tap symbol, not a pip', () => {
    const { s, ids } = board({ p1: [...lands(4, 'Forest'), 'Mountain'], hand1: ['Toph, the Blind Bandit'] });
    let t = passBoth(act(s, { kind: 'cast', object: ids.hand1[0]! }));
    t = settle(act(t, { kind: 'targets', targets: [[ids.p1[3]!]] }));
    expect(tapMark(t, ids.p1[3]!)?.kind).not.toBe('pip');
    expect(tapMark(t, ids.p1[0]!)?.kind).toBe('pip');
  });
});

describe('blockPairs', () => {
  it('draws a line for each blocker still on the battlefield, so one killed by first strike hides none of the others', () => {
    const { s, ids } = board({ p1: ['Komodo Rhino'], p2: ['Forest', 'Mountain'] });
    const [attacker] = ids.p1 as [string];
    const [kept, gone] = ids.p2 as [string, string];
    const fought: GameState = { ...s, objects: { ...s.objects, [attacker]: { ...s.objects[attacker]!, attacking: 'p2', blockedBy: [kept, gone, 'token-gone'] } } };
    const objects = { ...fought.objects, [gone]: { ...fought.objects[gone]!, zone: 'p2.graveyard' as const } };
    const t: GameState = { ...fought, objects };
    expect(blockPairs(t, new Map())).toEqual([[kept, attacker]]);
    expect(blockPairs(t, new Map([[gone, attacker], [kept, attacker]]))).toEqual([[kept, attacker]]);
  });

  it("while an attacker's damage is divided, draws only its lines, and says what each blocker needs", () => {
    const { s, ids } = board({ p1: ['Komodo Rhino', 'Komodo Rhino'], p2: ['Earth Rumble Wrestlers', 'Deer-Dog', 'Purple Pentapus'] });
    const [one, two] = ids.p1 as [string, string];
    const [wrestlers, dog, pentapus] = ids.p2 as [string, string, string];
    const fight = (o: GameState['objects'][string], by: string[]) => ({ ...o, attacking: 'p2' as const, blockedBy: by });
    const objects = { ...s.objects, [one]: fight(s.objects[one]!, [wrestlers, dog]), [two]: fight(s.objects[two]!, [pentapus]), [wrestlers]: { ...s.objects[wrestlers]!, damage: 1 } };
    const t: GameState = { ...s, objects, decision: { kind: 'damage', player: 'p1', attacker: one, blockers: [wrestlers, dog], power: 5, trample: false } };
    expect(blockPairs(t, new Map())).toEqual([[wrestlers, one], [dog, one]]);
    expect(damageNeeds(t)).toEqual({ [wrestlers]: 3, [dog]: 3 });
    expect(blockPairs({ ...t, decision: null }, new Map())).toHaveLength(3);
  });
});

describe('permanentWords', () => {
  it('says what a land has become, so an earthbent Forest stands apart from the plain ones (a target prompt)', () => {
    const { s, ids } = board({ p1: [...lands(4, 'Forest'), 'Mountain'], hand1: ['Toph, the Blind Bandit'] });
    let t = passBoth(act(s, { kind: 'cast', object: ids.hand1[0]! }));
    t = settle(act(t, { kind: 'targets', targets: [[ids.p1[3]!]] }));
    expect(permanentWords(t, ids.p1[3]!)).toMatch(/^Forest · \d+\/\d+ creature$/);
    expect(permanentWords(t, ids.p1[0]!)).toBe('Forest');
  });
});
