/** AI seats and providers (technical design): the seat sees only `Seen`, and seats saved before providers go on as Claude's. */
import { playedByOf } from '../../src/ui/saved';
import { describe, expect, it } from 'vitest';
import type { GameState } from '../../src/engine/types';
import { persona } from '../../src/host/ai/personas';
import { decide, newSeat, type Seat } from '../../src/host/ai/seat';
import { seen } from '../../src/host/ai/seen';
import { randomGameStates } from './games';
import { standInBrain } from './brains';

/** The states where p2 is asked, in one random game. */
const askedOf = (seed: number): GameState[] => randomGameStates(seed).filter((s) => s.decision?.player === 'p2');

describe('AI seats and providers', () => {
  it('gives a provider no way to the game state: what the seat may know is behind its methods', () => {
    const s = randomGameStates(11, 1)[0]!;
    const view = seen(s, 'p2');
    expect(JSON.parse(JSON.stringify(view))).toEqual({ me: 'p2' });
    // The opponent's hand isn't on the board the seat sees, only its size.
    const hidden = s.zones['p1.hand'].map((id) => `[${id}]`);
    for (const ref of hidden) expect(view.board()).not.toContain(ref);
  });

  it('goes on with a seat saved before providers, as Claude, sending exactly what a seat begun now would', async () => {
    const states = askedOf(21);
    const begun = standInBrain({ seed: 3 });
    const seat = newSeat(states[0]!, 'p2', persona('toph'), begun.brain);
    for (const s of states.slice(0, 4)) await decide(seat, s, begun.brain);
    // The same seat as it was saved before providers: Claude's fields at its top level, the persona naming only its model.
    const { brain, persona: p, ...rest } = JSON.parse(JSON.stringify(seat)) as Seat;
    const { brain: _b, ...plain } = p;
    const old = { ...rest, ...(brain!.data as object), persona: { ...plain, model: 'claude-sonnet-5-5' } } as unknown as Seat;
    delete (old as unknown as { model?: string }).model;
    const a = standInBrain({ seed: 9 }), b = standInBrain({ seed: 9 });
    const now = JSON.parse(JSON.stringify(seat)) as Seat;
    for (const s of states.slice(4, 8)) { await decide(now, s, a.brain); await decide(old, s, b.brain); }
    expect(b.bodies.length).toBeGreaterThan(0);
    expect(JSON.stringify(b.bodies)).toBe(JSON.stringify(a.bodies));
    expect(old.brain).toMatchObject({ provider: 'claude', version: 'unrecorded' });
    expect(playedByOf({ seats: { p2: old }, allowed: 0 } as never).p2).toMatchObject({ provider: 'claude', model: 'claude-sonnet-5-5', prompt: 'unrecorded' });
    expect(Object.keys(old)).not.toContain('system');
  });
});
