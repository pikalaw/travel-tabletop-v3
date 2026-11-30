/**
 * Scripted opponents for measuring Claude's seat: the random player the tests use, and a simple
 * player (plays a land, casts its biggest creature, attacks with everything that can, blocks when its
 * blocker survives). Both always give legal answers: a refused random answer becomes the safe default.
 */
import { attackers as attacking } from '../src/engine/combat';
import { characteristics } from '../src/engine/characteristics';
import { answer, attackCandidates, blockCandidates, legalActions } from '../src/engine/engine';
import type { Choice, GameState } from '../src/engine/types';
import { safeDefault } from '../src/host/claude/questions';
import { randomAnswer } from '../tests/random-player';

const legalOr = (s: GameState, c: Choice) => ('refused' in answer(s, c) ? safeDefault(s) : c);

export const randomPlayer = (s: GameState): Choice => legalOr(s, randomAnswer(s));

export function simplePlayer(s: GameState): Choice {
  const d = s.decision!;
  switch (d.kind) {
    case 'priority': {
      const acts = legalActions(s);
      const land = acts.find((c) => c.kind === 'play');
      if (land) return land;
      const creatures = acts.filter((c): c is Extract<Choice, { kind: 'cast' }> => c.kind === 'cast' && characteristics(s, s.objects[c.object]!).types.includes('Creature'));
      creatures.sort((a, b) => characteristics(s, s.objects[b.object]!).power - characteristics(s, s.objects[a.object]!).power);
      for (const c of creatures) if (!('refused' in answer(s, c))) return c;
      return { kind: 'pass' };
    }
    case 'attackers': return legalOr(s, { kind: 'attack', attackers: attackCandidates(s) });
    case 'blockers': {
      const used = new Set<string>();
      const menace = new Set(attacking(s).filter((a) => characteristics(s, a).keywords.includes('menace')).map((a) => a.id));
      const blocks = blockCandidates(s).flatMap(({ blocker, attackers }) => {
        const b = characteristics(s, s.objects[blocker]!);
        const a = attackers.find((id) => !used.has(id) && !menace.has(id) && b.toughness > characteristics(s, s.objects[id]!).power);
        if (!a) return [];
        used.add(a);
        return [{ blocker, attacker: a }];
      });
      return legalOr(s, { kind: 'block', blocks });
    }
    default: return randomPlayer(s);
  }
}
