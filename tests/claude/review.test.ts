/** Claude's review of a finished game (prompt v12, the Review button): once per game, both hands open. */
import { describe, expect, it } from 'vitest';
import { current, newGame, type Game } from '../../src/host/controller';
import { persona } from '../../src/host/claude/personas';
import { newSeat, review, type Brain } from '../../src/host/claude/seat';
import { standIn } from '../../src/host/claude/standin';
import { reviewLines } from '../../src/host/claude/view';
import { playOut } from '../random-player';
import { randomGameStates } from './games';

/** A random game played to its end (or `limit` choices), and a brain that keeps what it was sent. */
function game(seed: number, limit = 5000): { g: Game; bodies: Parameters<Brain>[0][]; brain: Brain } {
  const g = playOut(newGame(randomGameStates(seed, 1)[0]!.setup, seed), limit);
  const bodies: Parameters<Brain>[0][] = [];
  const inner = standIn({ seed });
  return { g, bodies, brain: (body) => { bodies.push(body); return inner(body); } };
}
const sent = (body: Parameters<Brain>[0]) => body.messages.at(-1)!.content.map((b) => (b.type === 'text' ? b.text : '')).join('\n');

describe("Claude's review of a finished game", () => {
  it('reads the whole game with both hands open, writes once, and keeps it out of the chat', async () => {
    const { g, bodies, brain } = game(3);
    expect(current(g).result).toBeTruthy();
    const seat = newSeat(g.states[0]!, 'p2', persona('teacher'));
    const text = await review(seat, g.states, ['p1', 'p2'], brain);
    expect(text).toMatch(/^\(stand-in\) review of \d+ lines$/);
    const asked = sent(bodies[0]!);
    expect(asked).toContain('asked you for a review');
    expect(asked).toMatch(/Turn 1 begins: \w+'s hand: /);
    expect(asked).toMatch(/At the end, \w+'s hand: /);
    expect(seat.review?.text).toBe(text);
    expect(seat.chat ?? []).not.toContainEqual(expect.objectContaining({ text })); // one copy: the seat's review, not a chat line
    // Once per game: asking again gives the same review without calling Claude.
    expect(await review(seat, g.states, ['p1', 'p2'], brain)).toBe(text);
    expect(bodies).toHaveLength(1);
  });

  it('writes none before the game has ended', async () => {
    const { g, bodies, brain } = game(4, 40);
    expect(current(g).result).toBeFalsy();
    const seat = newSeat(g.states[0]!, 'p2', persona('teacher'));
    expect(await review(seat, g.states, [], brain)).toBeNull();
    expect(bodies).toHaveLength(0);
    expect(seat.review).toBeUndefined();
  });

  it('shows hands and private lines only for the players it is open to', () => {
    const { g } = game(5);
    const both = reviewLines(g.states, [], ['p1', 'p2']).join('\n');
    const none = reviewLines(g.states, [], []).join('\n');
    expect(both).toContain("'s hand: ");
    expect(none).not.toContain("'s hand: ");
    expect(none).not.toContain(' saw) ');
    const privateLines = current(g).events.filter((e) => e.seen).length;
    if (privateLines) expect(both).toContain(' saw) ');
  });
});
