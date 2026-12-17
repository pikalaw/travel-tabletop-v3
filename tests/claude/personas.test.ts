/** Personas (D29): the built-in three, and the person's own, kept on the device, all on one model. */
import { describe, expect, it } from 'vitest';
import { allPersonas, importPersonas, MODEL, ownPersonas, persona, personasFile, PERSONAS, saveOwnPersonas } from '../../src/host/ai/personas';

class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
}

describe('personas', () => {
  it('keeps your own beside the built-in ones, on the one model, and falls back when one is gone', () => {
    const store = new MemoryStorage();
    expect(ownPersonas(store)).toEqual([]);
    saveOwnPersonas(store, [{ id: 'own-a', name: 'Uncle', play: 'Grumpy.', short: 'grumble', pick: 'Slow decks.', brain: { provider: 'claude', model: 'something-else' } }]);
    expect(ownPersonas(store)).toEqual([{ id: 'own-a', name: 'Uncle', play: 'Grumpy.', short: 'grumble', pick: 'Slow decks.', brain: { provider: 'claude' as const, model: MODEL } }]);
    expect(allPersonas(store).map((p) => p.id)).toEqual([...PERSONAS.map((p) => p.id), 'own-a']);
    expect(persona('own-a', store).name).toBe('Uncle');
    expect(persona('own-gone', store)).toBe(PERSONAS[0]);
    // One saved before the split: its text plays and picks, its first sentence is the line.
    store.setItem('tt3.claude.personas', JSON.stringify([{ id: 'own-b', name: 'Old', text: 'Grumpy and slow. Hates losing.' }]));
    expect(ownPersonas(store)).toEqual([{ id: 'own-b', name: 'Old', play: 'Grumpy and slow. Hates losing.', short: 'Grumpy and slow.', pick: 'Grumpy and slow. Hates losing.', brain: { provider: 'claude' as const, model: MODEL } }]);
    store.setItem('tt3.claude.personas', 'not json');
    expect(ownPersonas(store)).toEqual([]);
  });
});

describe('importing and exporting personas', () => {
  let n = 0;
  const id = () => `own-${++n}`;
  const own = [{ id: 'own-a', name: 'Uncle', play: 'Grumpy.', short: 'grumble', pick: 'Slow decks.', brain: { provider: 'claude' as const, model: MODEL } }];

  it('reads back what it exports, with fresh ids and a number on a name already taken', () => {
    const r = importPersonas(own, JSON.stringify(personasFile(own)), id);
    if ('error' in r) throw new Error(r.error);
    expect(r.added).toEqual([{ id: 'own-1', name: 'Uncle (2)', play: 'Grumpy.', short: 'grumble', pick: 'Slow decks.', brain: { provider: 'claude' as const, model: MODEL } }]);
    expect(r.list).toHaveLength(2);
    const builtIn = importPersonas([], JSON.stringify({ name: PERSONAS[0]!.name, text: 'Mine.' }), id);
    expect('added' in builtIn && builtIn.added[0]!.name).toBe(`${PERSONAS[0]!.name} (2)`); // never shadows a built-in one
  });

  it('reads a bare list or a single persona, and says why when a file has none', () => {
    const list = importPersonas([], JSON.stringify([{ name: 'A', text: 'a' }, { name: 'B', text: 'b' }, { name: '', text: 'x' }]), id);
    expect('added' in list && list.added.map((p) => p.name)).toEqual(['A', 'B']);
    expect(importPersonas([], 'not json', id)).toEqual({ error: expect.stringContaining("isn't JSON") });
    expect(importPersonas([], '{"hello": 1}', id)).toEqual({ error: expect.stringContaining('No personas') });
  });
});
