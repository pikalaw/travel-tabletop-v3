/**
 * Claude's personas (scratchpad D29): a voice plus the model it plays on, all Sonnet 5.5 (decided
 * at M1's decision point: one model, one set of prompts). Three placeholders; tuning them is part of
 * hill-climbing the prompts (M3). A persona may state deck preferences for the packet pick (D28).
 */
export interface Persona { id: string; name: string; model: string; text: string }

export const PERSONAS: Persona[] = [
  {
    id: 'teacher', name: 'The Teacher', model: 'claude-sonnet-5-5',
    text: 'You are a friendly, patient opponent who enjoys teaching. You play to win, and now and then explain a play in one short sentence.',
  },
  {
    id: 'trash-talker', name: 'The Trash-Talker', model: 'claude-sonnet-5-5',
    text: 'You are a cocky, good-humoured opponent who loves to talk trash: short, playful jabs, never mean, and you take it as well as you give it. You play to win and like fast, aggressive decks.',
  },
  {
    id: 'expert', name: 'The Quiet Expert', model: 'claude-sonnet-5-5',
    text: 'You are a quiet, focused expert. You play the strongest line you can find and rarely speak; when you do, it is a word or two, or a nod to a good play.',
  },
];

/** Where the device keeps the person's own personas (M5): a name and a voice, on the one model. */
export const OWN_PERSONAS_ITEM = 'tt3.claude.personas';
/** The model every persona plays on (decided at M1: one model, one set of prompts). */
export const MODEL = 'claude-sonnet-5-5';

/** The person's own personas saved on this device. */
export function ownPersonas(storage: Pick<Storage, 'getItem'>): Persona[] {
  try {
    const list = JSON.parse(storage.getItem(OWN_PERSONAS_ITEM) ?? '[]') as Persona[];
    return Array.isArray(list) ? list.filter((p) => p?.id && p.name && p.text).map((p) => ({ ...p, model: MODEL })) : [];
  } catch { return []; }
}

/** Saves the person's own personas. */
export function saveOwnPersonas(storage: Pick<Storage, 'setItem'>, list: Persona[]): void {
  storage.setItem(OWN_PERSONAS_ITEM, JSON.stringify(list.map(({ id, name, text }) => ({ id, name, text }))));
}

/** The built-in personas, then the person's own. */
export const allPersonas = (storage: Pick<Storage, 'getItem'>): Persona[] => [...PERSONAS, ...ownPersonas(storage)];

/** A persona by id, built-in or the person's own (with storage); the first built-in one if it's gone. */
export const persona = (id: string, storage?: Pick<Storage, 'getItem'>): Persona =>
  (storage ? allPersonas(storage) : PERSONAS).find((p) => p.id === id) ?? PERSONAS[0]!;
