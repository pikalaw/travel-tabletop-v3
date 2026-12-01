/** The device session: who the board faces, when hands may show, and hand-offs. */
import { describe, expect, it } from 'vitest';
import { attackCandidates, legalActions } from '../src/engine/engine';
import type { Choice } from '../src/engine/types';
import { current, newGame } from '../src/host/controller';
import { acting, alone, choose, chooseFor, handingOff, look, newInHand, playbackFacing, resignGame, startSession, visibleHand, type Session } from '../src/host/session';
import { sharedMoment } from '../src/host/moments';
import { randomAnswer } from './random-player';
import { safeDefault } from '../src/host/claude/questions';
import { deck, setup } from './engine-support';
import { withShock } from './game-support';

/** A plain answer, when a random one is refused as a whole. */
const plain = (s: Parameters<typeof safeDefault>[0]) => safeDefault(s);

function ok(x: Session | { refused: string }): Session {
  if ('refused' in x) throw new Error(x.refused);
  return x;
}

/** Both keep, then p1 is in their first main phase with a Mountain and a goblin in hand; p2 holds a Shock and a Mountain. */
function atMain(): Session {
  for (let seed = 1; ; seed++) {
    let x = startSession(newGame(setup(deck('mountain', ['goblin'], 40), deck('forest', ['bear'], 40)), seed));
    x = { ...x, game: withShock(x.game)[0] }; // p2 can respond, so p2's windows open
    x = ok(choose(look(x), { kind: 'keep' }));
    x = ok(choose(look(x), { kind: 'keep' }));
    const acts = legalActions(current(x.game));
    if (acts.some((c) => c.kind === 'play')) return x;
  }
}

describe('the device session', () => {
  /** Declares no attack or no blocks; passes, from the hand-off bar when the actor isn't holding the device; answers a cleanup discard. */
  const step = (x: Session): Session => {
    const d = current(x.game).decision!;
    if (d.kind === 'attackers' || d.kind === 'blockers') { const y = handingOff(x) ? look(x) : x; return ok(choose(y, d.kind === 'attackers' ? { kind: 'attack', attackers: [] } : { kind: 'block', blocks: [] })); }
    if (d.kind === 'discard') { const y = handingOff(x) ? look(x) : x; return ok(choose(y, { kind: 'discard', cards: current(y.game).zones[`${d.player}.hand`].slice(0, d.count) })); }
    return ok(choose(x, { kind: 'pass' }, { fromBar: handingOff(x) }));
  };

  it('starts blinded, facing the first player; Look shows only the acting hand', () => {
    const x = startSession(newGame(setup(), 1));
    expect(x.facing).toBe('p1');
    expect(handingOff(x)).toBe(true);
    expect(visibleHand(x)).toBeNull();
    const seen = look(x);
    expect(visibleHand(seen)).toBe('p1');
    expect(ok(choose(seen, { kind: 'keep' })).facing).toBe('p1'); // p2's mulligan: a hand-off
    expect(visibleHand(ok(choose(seen, { kind: 'keep' })))).toBeNull();
  });

  it('a new turn faces the active player, blinded', () => {
    const x = atMain();
    expect(x.facing).toBe('p1');
    expect(x.revealed).toBe(false);
    expect(visibleHand(look(x))).toBe('p1');
  });

  it('a pass from the hand-off bar keeps the board blinded: the next player looks again', () => {
    let x = look(atMain());
    const s = current(x.game);
    const land = legalActions(s).find((c) => c.kind === 'play')!;
    x = ok(choose(x, land));
    const cast = legalActions(current(x.game)).find((c): c is Choice & { kind: 'cast' } => c.kind === 'cast')!;
    x = ok(choose(x, cast));
    expect(acting(x)).toBe('p2'); // the stack window
    expect(handingOff(x)).toBe(true);
    expect(visibleHand(x)).toBeNull();
    expect('refused' in choose(x, { kind: 'pass' })).toBe(true); // p2 must Look, or pass from the bar
    x = ok(choose(x, { kind: 'pass' }, { fromBar: true }));
    // The goblin resolves (a shared moment): the board faces p1, blinded, and p1 looks again.
    expect(current(x.game).decision).toEqual({ kind: 'priority', player: 'p1' });
    expect(x.facing).toBe('p1');
    expect(x.revealed).toBe(false);
    expect(handingOff(x)).toBe(true);
    // Looking, with nothing left to do in main 1 and nothing able to attack, goes straight to p1's main 2 (principle 4).
    x = look(x);
    expect(current(x.game).step).toBe('main2');
    expect(visibleHand(x)).toBe('p1');
  });

  it('after the other player looks and acts, the board flips back blinded', () => {
    // Turn 1: p1 plays the Mountain and casts the goblin; then on to p1's turn 3, where it attacks.
    let x = look(atMain());
    x = ok(choose(x, legalActions(current(x.game)).find((c) => c.kind === 'play')!));
    x = ok(choose(x, legalActions(current(x.game)).find((c) => c.kind === 'cast')!));
    while (current(x.game).decision?.kind !== 'attackers' || current(x.game).turn < 3) x = step(x);
    x = { ...x, game: withShock(x.game, 'p1')[0] }; // p1 too can respond, so p1's combat windows open
    x = look(x);
    x = ok(choose(x, { kind: 'attack', attackers: attackCandidates(current(x.game)) }));
    // p2's window after attackers: a hand-off; p2 looks and passes (p2 has nothing to block with)
    x = look(x);
    expect(x.facing).toBe('p2');
    x = ok(choose(x, { kind: 'pass' }));
    // p1 has the next window: the board flips back to p1, blinded, since p2 may still hold the phone
    expect(acting(x)).toBe('p1');
    expect(x.facing).toBe('p1');
    expect(x.revealed).toBe(false);
    expect(visibleHand(x)).toBeNull();
  });

  it('marks the cards new in a hand since the device last left its player, until it leaves again', () => {
    let x = look(atMain());
    expect(newInHand(x, 'p1').size).toBe(0); // on the play: nothing drawn since the mulligan
    // p1 passes the turn: p2 draws, and at Look the drawn card is new
    while (current(x.game).turn === 1) x = step(x);
    x = look(x);
    expect(x.facing).toBe('p2');
    const drawn = newInHand(x, 'p2');
    expect(drawn.size).toBe(1);
    expect(current(x.game).zones['p2.hand']).toContain([...drawn][0]);
    // still new while p2 acts, gone once the device has left p2 and come back
    x = ok(choose(x, { kind: 'pass' }));
    if (x.facing === 'p2' && x.revealed) expect(newInHand(x, 'p2').size).toBe(1);
    while (current(x.game).turn === 2) x = step(x);
    while (current(x.game).turn === 3) x = step(x);
    x = look(x);
    expect(x.facing).toBe('p2');
    expect(newInHand(x, 'p2').size).toBe(1); // the turn-4 draw only
  });

  it('a player may resign at any time, even while the other player acts', () => {
    const x = atMain();
    const r = resignGame(x, 'p2');
    if ('refused' in r) throw new Error(r.refused);
    expect(current(r.game).result).toEqual({ winner: 'p1', reason: 'Claire resigns' });
    expect(current(r.game).decision).toBeNull();
  });

  it('the game\'s end is shared: resigning blinds both hands (principle 2)', () => {
    const x = look(atMain());
    expect(visibleHand(x)).toBe('p1');
    const r = resignGame(x, 'p1');
    if ('refused' in r) throw new Error(r.refused);
    expect(visibleHand(r)).toBeNull();
  });

  it('with one person against Claude, nothing blinds: the board faces the person, their hand shows, Claude answers its own questions', () => {
    for (const seed of [1, 2, 3]) {
      let x = startSession(newGame(setup(deck('mountain', ['goblin', 'ogre'], 40), deck('forest', ['bear', 'rhino'], 40)), seed), { p2: { kind: 'claude', persona: 'teacher' } });
      let claudeAsked = 0, playbacks = 0, markedTurns = 0;
      // The person's hand when their last turn ended (or the mulligans did), and the turn last checked.
      let held: string[] | null = null, checked = -1, lastTurn = 0;
      for (let i = 0; i < 600 && current(x.game).decision; i++) {
        const s = current(x.game);
        expect([alone(x), x.facing, visibleHand(x), handingOff(x), playbackFacing(x, s)]).toEqual(['p1', 'p1', 'p1', false, 'p1']);
        if (s.turn !== lastTurn && (s.active !== 'p1' || lastTurn === 0)) held = [...current(x.game).zones['p1.hand']];
        // The first screen of each of the person's turns marks what reached their hand since their last turn: the draw, at least.
        if (s.active === 'p1' && s.turn !== checked && s.turn > 0 && held) {
          checked = s.turn;
          expect([...newInHand(x, 'p1')].sort(), `turn ${s.turn}`).toEqual(s.zones['p1.hand'].filter((id) => !held!.includes(id)).sort());
          if (newInHand(x, 'p1').size) markedTurns++;
        }
        lastTurn = s.turn;
        const p = acting(x)!;
        const c = randomAnswer(s);
        if (p === 'p2') {
          claudeAsked++;
          expect(choose(x, c), 'the person never answers for Claude').toEqual({ refused: 'Claude is deciding' });
          const tried = chooseFor(x, 'p2', c);
          const next = 'refused' in tried ? ok(chooseFor(x, 'p2', plain(s))) : tried;
          if (sharedMoment(next.game.states, x.game.states.length - 1, next.game.states.length - 1)) playbacks++;
          x = next;
        } else {
          expect(chooseFor(x, 'p1', c)).toEqual({ refused: 'Only for a Claude seat' });
          const next = choose(x, c);
          x = 'refused' in next ? ok(choose(x, plain(s))) : next;
        }
      }
      expect(claudeAsked).toBeGreaterThan(10);
      expect(playbacks).toBeGreaterThan(0);
      expect(markedTurns, 'the draw is marked on the turns it happens').toBeGreaterThan(2);
    }
  }, 120_000);
});
