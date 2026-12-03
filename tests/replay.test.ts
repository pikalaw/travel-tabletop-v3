import { describe, expect, it } from 'vitest';
import type { GameEvent, GameState } from '../src/engine/types';
import { stops, turnJump } from '../src/ui/Replay';

// A game's states, as far as the replay reads them: each state's turn and its log so far.
const game = (steps: { turn: number; add: GameEvent[] }[]): GameState[] => {
  const log: GameEvent[] = [];
  return steps.map((x) => { log.push(...x.add); return { turn: x.turn, events: [...log] } as unknown as GameState; });
};
const line = (turn: number, text: string, seen?: GameEvent['seen']): GameEvent => ({ turn, text, ...(seen ? { seen } : {}) });

describe('replay stops', () => {
  const states = game([
    { turn: 0, add: [] },
    { turn: 0, add: [line(0, 'Lawrence keeps 7 cards')] },
    { turn: 1, add: [] }, // a pass: no stop
    { turn: 1, add: [line(1, 'Lawrence plays Forest')] },
    { turn: 1, add: [line(1, 'Lawrence scries 1', { by: 'p1', text: 'Lawrence scries 1: on top Momo' })] },
    { turn: 2, add: [line(2, 'Claude draws a card'), line(2, 'Claude plays Island')] },
    { turn: 3, add: [line(3, 'Lawrence attacks with Momo')] },
  ]);
  const list = stops(states);

  it('stops at the start and where the log grew, skipping the passes between', () => {
    expect(list.map((x) => x.at)).toEqual([0, 1, 3, 4, 5, 6]);
    expect(list[4]!.lines).toEqual(['Claude draws a card', 'Claude plays Island']);
  });

  it('shows the private words of a line one player alone saw: nothing is hidden after the game', () => {
    expect(list[3]!.lines).toEqual(['Lawrence scries 1: on top Momo']);
  });

  it('« goes to the start of this turn, or from there to the turn before; » to the next turn', () => {
    expect(turnJump(list, 3, -1)).toBe(2); // inside turn 1 → its first stop
    expect(turnJump(list, 2, -1)).toBe(0); // at turn 1's start → turn 0's first stop, the opening hands
    expect(turnJump(list, 0, -1)).toBe(0);
    expect(turnJump(list, 2, 1)).toBe(4);
    expect(turnJump(list, 5, 1)).toBe(5); // the last turn: stays at the end
  });
});
