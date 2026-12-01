/** Personas (D29): the built-in three, and the person's own, kept on the device, all on one model. */
import { describe, expect, it } from 'vitest';
import { allPersonas, MODEL, ownPersonas, persona, PERSONAS, saveOwnPersonas } from '../../src/host/claude/personas';

class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
}

describe('personas', () => {
  it('keeps your own beside the built-in ones, on the one model, and falls back when one is gone', () => {
    const store = new MemoryStorage();
    expect(ownPersonas(store)).toEqual([]);
    saveOwnPersonas(store, [{ id: 'own-a', name: 'Uncle', text: 'Grumpy.', model: 'something-else' }]);
    expect(ownPersonas(store)).toEqual([{ id: 'own-a', name: 'Uncle', text: 'Grumpy.', model: MODEL }]);
    expect(allPersonas(store).map((p) => p.id)).toEqual([...PERSONAS.map((p) => p.id), 'own-a']);
    expect(persona('own-a', store).name).toBe('Uncle');
    expect(persona('own-gone', store)).toBe(PERSONAS[0]);
    store.setItem('tt3.claude.personas', 'not json');
    expect(ownPersonas(store)).toEqual([]);
  });
});
