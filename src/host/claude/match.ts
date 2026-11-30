/**
 * A whole game between two players of any kind (a person's stand-in, a scripted player, Claude's
 * seat), through the same controller the app uses, so the same windows open and the same passes are
 * automatic. For tests and the measurement script.
 */
import type { Choice, GameSetup, GameState, PlayerId } from '../../engine/types';
import { current, newGame, submit, type Game } from '../controller';

export type Player = (s: GameState) => Choice | Promise<Choice>;

/** Plays until someone wins or `limit` decisions; a refused choice is a bug in that player, so it throws. */
export async function playMatch(setup: GameSetup, seed: number, players: Record<PlayerId, Player>, limit = 4000): Promise<Game> {
  let g = newGame(setup, seed);
  for (let i = 0; i < limit && !current(g).result; i++) {
    const s = current(g);
    const c = await players[s.decision!.player](s);
    const next = submit(g, c);
    if ('refused' in next) throw new Error(`${s.decision!.player} chose ${JSON.stringify(c)} for ${JSON.stringify(s.decision)}: ${next.refused}`);
    g = next;
  }
  return g;
}
