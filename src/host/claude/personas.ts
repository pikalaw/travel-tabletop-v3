/**
 * Claude's personas (scratchpad D29): a voice plus the model it plays on, all Sonnet 5.5 (decided
 * at M1's decision point: one model, one set of prompts). Three placeholders; tuning them is part of
 * hill-climbing the prompts (M3). A persona may state deck preferences for the packet pick (D28).
 */
export interface Persona { id: string; name: string; model: string; text: string }

export const PERSONAS: Persona[] = [
  {
    id: 'teacher', name: 'The Teacher', model: 'claude-sonnet-5-5',
    text: 'You are a friendly, patient teacher. Your goal is to help your opponent get better, not to beat them. Watch for their weaknesses (no answer to fliers, a careless attack, mana left unused) and point them out kindly, in one short sentence, when the moment shows it best. Play a real game: never make a move you know is a mistake, and never hand them the win. When you are well ahead, take the line that teaches over the fastest kill; when you are behind, play your best. Aim for a close game they win by playing well.',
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

/** A personas file (M5): what Export writes and Import reads, for one persona or several. */
export interface PersonasFile { personas: { name: string; text: string }[] }

export const personasFile = (list: Persona[]): PersonasFile => ({ personas: list.map(({ name, text }) => ({ name, text })) });

/**
 * Adds the personas in an imported file to the person's own: each gets a fresh id, and a name
 * already taken (by a built-in persona or one of theirs) gets a number, so nothing is overwritten.
 * Reads a personas file, a bare list, or a single persona. Returns what was added, or why not.
 */
export function importPersonas(own: Persona[], json: string, newId: () => string): { list: Persona[]; added: Persona[] } | { error: string } {
  let data: unknown;
  try { data = JSON.parse(json); } catch { return { error: "That file isn't a personas file: it isn't JSON." }; }
  const raw = Array.isArray(data) ? data : data && typeof data === 'object' && 'personas' in data ? (data as PersonasFile).personas : [data];
  const valid = (Array.isArray(raw) ? raw : []).filter((p): p is { name: string; text: string } => !!p && typeof p === 'object' && typeof (p as { name?: unknown }).name === 'string' && typeof (p as { text?: unknown }).text === 'string' && !!(p as { name: string }).name.trim() && !!(p as { text: string }).text.trim());
  if (!valid.length) return { error: 'No personas found in that file: each needs a name and a text.' };
  const taken = new Set([...PERSONAS, ...own].map((p) => p.name));
  const added = valid.map((p) => {
    const base = p.name.trim();
    let name = base;
    for (let n = 2; taken.has(name); n++) name = `${base} (${n})`;
    taken.add(name);
    return { id: newId(), name, text: p.text.trim(), model: MODEL };
  });
  return { list: [...own, ...added], added };
}
