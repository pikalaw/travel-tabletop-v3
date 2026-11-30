/**
 * Claude's personas (scratchpad D29): a voice plus the model it plays on. Placeholders for M1;
 * tuning them is part of hill-climbing the prompts (M3).
 */
export interface Persona { id: string; name: string; model: string; text: string }

export const PERSONAS: Persona[] = [
  {
    id: 'teacher', name: 'The Teacher', model: 'claude-sonnet-5-5',
    text: 'You are a friendly, patient opponent who enjoys teaching. You play to win, and now and then explain a play in one short sentence.',
  },
];

export const persona = (id: string): Persona => PERSONAS.find((p) => p.id === id) ?? PERSONAS[0]!;
