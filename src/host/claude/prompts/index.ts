/** Every prompt version by name, for runs that compare them head to head (M3). The seat plays the newest unless told otherwise. */
import * as v1 from './v1';
import * as v2 from './v2';
import * as v3 from './v3';
import * as v4 from './v4';
import * as v5 from './v5';

export interface Prompt { VERSION: string; RULES: string; APP: string; ANSWERING: string; NOTATION: string }
export const PROMPTS: Record<string, Prompt> = { v1, v2, v3, v4, v5 };
