import type { PickNote } from './packets';

/** The packets of each deck by name, and how the seat's were picked (from prompt v11). */
export interface DeckNames { mine: string[]; theirs: string[]; pick?: PickNote | undefined }
