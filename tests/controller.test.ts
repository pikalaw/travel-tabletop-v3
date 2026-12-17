/** The controller's player-facing options: passing ahead, and holding priority after a cast. */
import { describe, expect, it, vi } from 'vitest';
import { legalActions } from '../src/engine/engine';
import { combatAhead, current, newGame, passAhead, passEmptyWindow, redo, restore, submit, undo, type Game } from '../src/host/controller';
import { deck, setup } from './engine-support';
import { withShock } from './game-support';
import { board } from './cards/harness';

function ok(g: Game | { refused: string }): Game {
  if ('refused' in g) throw new Error(g.refused);
  return g;
}

/** Both keep; p1 is in their first main phase with a Mountain and a goblin in hand. */
function atMain(): Game {
  for (let seed = 1; ; seed++) {
    let g = newGame(setup(deck('mountain', ['goblin'], 40), deck('forest', ['bear'], 40)), seed);
    g = ok(submit(ok(submit(g, { kind: 'keep' })), { kind: 'keep' }));
    if (legalActions(current(g)).some((c) => c.kind === 'play')) return g;
  }
}

describe('the controller', () => {
  it('passing until end of turn skips the player\'s windows for the rest of the turn only', () => {
    const g = ok(passAhead(withShock(atMain())[0], 'turn'));
    const s = current(g);
    // p1's main 2 window passed by itself: the next stop is p2's, in p1's end step.
    expect(s.step).toBe('end');
    expect(s.decision).toEqual({ kind: 'priority', player: 'p2' });
    // On p2's turn, p1's announcement has run out.
    const next = ok(submit(g, { kind: 'pass' }));
    expect(current(next).turn).toBe(2);
  });

  it('passing this combat stops again in main 2', () => {
    const g = ok(passAhead(withShock(atMain())[0], 'combat'));
    expect(current(g).step).toBe('main2');
    expect(current(g).decision).toEqual({ kind: 'priority', player: 'p1' });
  });

  it('passing this combat is refused once combat is over: from main 2 it would cover nothing', () => {
    const g = ok(passAhead(withShock(atMain())[0], 'combat'));
    expect(combatAhead(current(g))).toBe(false);
    expect(passAhead(g, 'combat')).toEqual({ refused: 'Combat is over this turn' });
    expect('refused' in passAhead(g, 'turn')).toBe(false);
  });

  it('after a cast, the other player gets the window over it; the caster\'s own is passed for them', () => {
    let g = withShock(atMain())[0];
    g = ok(submit(g, legalActions(current(g)).find((c) => c.kind === 'play')!));
    const cast = legalActions(current(g)).find((c) => c.kind === 'cast')!;
    const s = current(ok(submit(g, cast)));
    expect(s.decision).toEqual({ kind: 'priority', player: 'p2' });
    expect(s.zones.stack).toHaveLength(1);
  });

  it('an announcement ends when the other player puts something on the stack', () => {
    // p1 passes until end of turn in their main phase; p2, with a Mountain and a Shock, casts it in p1's end step.
    const [armed, shock] = withShock(withShock(atMain(), 'p1')[0]); // both can respond
    let g = ok(passAhead(armed, 'turn'));
    expect(current(g).step).toBe('end');
    expect(current(g).decision).toEqual({ kind: 'priority', player: 'p2' });
    expect(g.ahead?.p1).toBeDefined();
    g = ok(submit(g, { kind: 'cast', object: shock, targets: [['p1']] }));
    // p1 gets the window to respond, and the announcement is over
    expect(current(g).decision).toEqual({ kind: 'priority', player: 'p1' });
    expect(current(g).zones.stack).toHaveLength(1);
    expect(g.ahead?.p1).toBeUndefined();
  });

  it('keeps the other player\'s windows, even when they can do nothing there', () => {
    // p2 has nothing to cast, but the fixed window in p1's end step still opens: it says nothing about p2's hand.
    const g = ok(submit(ok(submit(atMain(), { kind: 'pass' })), { kind: 'pass' }));
    expect(current(g).step).toBe('end');
    expect(current(g).decision).toEqual({ kind: 'priority', player: 'p2' });
  });

  it('stops in your own main phase even with nothing to do: only a player who has looked is passed for', () => {
    // p1 plays the Mountain and casts the goblin; the goblin resolves and main 1 still stops for p1
    // (principle 3: the controller reads no hand). Once p1 has looked, it passes on: nothing can attack
    // (the goblin is summoning sick), so combat is skipped (principle 5) and main 2 is p1's again.
    let g = atMain();
    g = ok(submit(g, legalActions(current(g)).find((c) => c.kind === 'play')!));
    g = ok(submit(g, legalActions(current(g)).find((c) => c.kind === 'cast')!));
    g = ok(submit(g, { kind: 'pass' })); // p2's window over the goblin
    expect(current(g).step).toBe('main1');
    expect(current(g).decision).toEqual({ kind: 'priority', player: 'p1' });
    g = passEmptyWindow(g);
    expect(current(g).step).toBe('main2');
    expect(current(g).decision).toEqual({ kind: 'priority', player: 'p1' });
    expect(current(g).events.map((e) => e.text)).toContain('Lawrence has no creature that can attack');
    // Main 2 leads to p2's end-step window, so it is not passed for p1 (principle 4).
    expect(passEmptyWindow(g)).toBe(g);
  });
});

describe('a window with nothing to do before the same player\'s next question', () => {
  const attacked = (p2: string[], hand2: string[] = []) => {
    const { s, ids } = board({ p1: ['Capital Guard'], p2, hand2 });
    let g: Game = { record: { setup: s.setup, seed: 0, choices: [] }, states: [s], redo: [] };
    g = ok(submit(g, { kind: 'pass' }));
    g = ok(submit(g, { kind: 'attack', attackers: [ids.p1[0]!] }));
    // The attacker's own window comes first; with the defender's next, it isn't passed for them (principle 4).
    expect(current(g).decision).toEqual({ kind: 'priority', player: 'p1' });
    expect(passEmptyWindow(g)).toBe(g);
    return ok(submit(g, { kind: 'pass' }));
  };

  it('still opens, so the hand-off looks the same whatever the defender holds; once they look, it passes to their blocks', () => {
    const g = attacked(['Capital Guard']);
    expect(current(g).decision).toEqual({ kind: 'priority', player: 'p2' });
    const after = passEmptyWindow(g);
    expect(current(after).decision).toMatchObject({ kind: 'blockers', player: 'p2' });
    expect(after.record.choices.at(-1)).toMatchObject({ choice: { kind: 'pass' }, player: 'p2', auto: true });
  });

  it('stays when the defender has something they could do', () => {
    const g = attacked(['Capital Guard', 'Mountain', 'Mountain'], ['Cunning Maneuver']);
    expect(passEmptyWindow(g)).toBe(g);
  });
});

describe('timestamps', () => {
  it('stamps every logged choice when it is made; a replay keeps them, a redo stamps it anew', () => {
    vi.useFakeTimers({ now: 1_000 });
    try {
      const g = atMain();
      expect(g.record.choices.every((c) => c.at === 1_000)).toBe(true);
      vi.setSystemTime(5_000);
      const played = ok(submit(g, legalActions(current(g)).find((c) => c.kind === 'play')!));
      expect(played.record.choices.at(-1)!.at).toBe(5_000);
      vi.setSystemTime(9_000);
      expect(restore(played.record).record.choices.map((c) => c.at)).toEqual(played.record.choices.map((c) => c.at));
      const again = redo(undo(played));
      expect(again.record.choices.at(-1)!.at).toBe(9_000);
    } finally { vi.useRealTimers(); }
  });
});

