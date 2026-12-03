/** What each player knows of their own library, and the private lines that say what they saw. */
import { describe, expect, it } from 'vitest';
import { start } from '../src/engine/engine';
import { knownBottom, knownTop } from '../src/engine/known';
import { draw, shuffleLibrary, zoneOf } from '../src/engine/state';
import type { GameState } from '../src/engine/types';
import { act, setup } from './engine-support';
import { board, passBoth } from './cards/harness';

const scried = () => {
  const { s, ids } = board({ p1: new Array(6).fill('Mountain'), p2: ['Komodo Rhino'], hand1: ["Roku's Mastery"], library1: ['Island', 'Swamp', 'Forest'] });
  let after = passBoth(act(s, { kind: 'cast', object: ids.hand1[0]!, x: 4, targets: [[ids.p2[0]!]] }));
  const [island, swamp] = ids.library1 as [string, string, string];
  expect(knownTop(after, 'p1')).toEqual([]); // nothing seen yet
  after = act(after, { kind: 'arrange', top: [island], away: [swamp] });
  return { s: after, island, swamp };
};

describe('library knowledge', () => {
  it('a scry: the cards kept on top are known there, those sent down known at the bottom; the opponent knows neither', () => {
    const { s, island, swamp } = scried();
    expect(knownTop(s, 'p1')).toEqual([island]);
    expect(knownBottom(s, 'p1')).toEqual([swamp]);
    expect(knownTop(s, 'p2')).toEqual([]);
    const line = s.events.find((e) => e.seen);
    expect(line).toMatchObject({ text: 'Lawrence scries 2: 1 on top, 1 on the bottom', seen: { by: 'p1', text: 'Lawrence scries 2: on top Island; on the bottom Swamp' } });
  });

  it('a draw takes the known top away; a shuffle forgets everything', () => {
    const { s, swamp } = scried();
    const drawn: GameState = structuredClone(s);
    draw(drawn, 'p1');
    expect(knownTop(drawn, 'p1')).toEqual([]);
    expect(knownBottom(drawn, 'p1')).toEqual([swamp]);
    shuffleLibrary(drawn, 'p1');
    expect([knownTop(drawn, 'p1'), knownBottom(drawn, 'p1')]).toEqual([[], []]);
  });

  it('a card put on top unseen hides what was known below it', () => {
    const { s } = scried();
    const n: GameState = structuredClone(s);
    const lib = n.zones[zoneOf('p1', 'library')];
    lib.push(lib.shift()!); // a card from the bottom to the top, by no one's sight
    expect(knownTop(n, 'p1')).toEqual([]);
  });

  it('the cards bottomed after a mulligan: known at the bottom, named only in the private line', () => {
    let s = start(setup(), 7);
    s = act(s, { kind: 'mulligan' });
    s = act(s, { kind: 'keep' });
    expect(s.decision).toMatchObject({ kind: 'bottom', player: 'p1', count: 1 });
    const card = s.zones[zoneOf('p1', 'hand')][0]!;
    s = act(s, { kind: 'bottom', cards: [card] });
    expect(knownBottom(s, 'p1')).toHaveLength(1);
    const line = s.events.at(-1)!;
    expect(line.text).toBe('Lawrence puts 1 card on the bottom of their library');
    expect(line.seen?.by).toBe('p1');
    expect(line.seen?.text).toMatch(/^Lawrence puts 1 card on the bottom of their library: \w/);
  });
});
