/** Every prompt version by name, for runs that compare them head to head (M3). The seat plays the newest unless told otherwise. */
import * as v1 from './v1';
import * as v2 from './v2';
import * as v3 from './v3';
import * as v4 from './v4';
import * as v5 from './v5';
import * as v6 from './v6';
import * as v7 from './v7';
import * as v8 from './v8';
import * as v9 from './v9';
import * as v10 from './v10';

/**
 * `PERSONA`, from v6: where the persona goes, last in the system text and a line at the end of each
 * decision. Without it (v1 to v5) the play text opens the system text and nothing is restated.
 */
export interface Prompt {
  VERSION: string; RULES: string; APP: string; ANSWERING: string; NOTATION: string;
  PERSONA?: { system: (play: string, who: string) => string; reminder: (short: string) => string };
}
export const PROMPTS: Record<string, Prompt> = { v1, v2, v3, v4, v5, v6, v7, v8, v9, v10 };
