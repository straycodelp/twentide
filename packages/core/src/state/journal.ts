// The DM's journal, kept in the world by id: private entries, each of which can be revealed to the players.
import type { CampaignState } from './types.ts';

export type NoteId = string;

/** What a player reads of an entry. */
export interface NoteText {
  readonly title: string
  /** The day of the session at the table, `YYYY-MM-DD`. */
  readonly date: string
  readonly text: string
}

/** What the world keeps under an entry's id. */
export interface StoredNote extends NoteText {
  /** The players read it as it is now; absent while it is the DM's alone. */
  readonly revealed?: true
}

export interface Note extends StoredNote {
  readonly id: NoteId
}

const PREFIX = 'note_';

/** Only `writeNote` writes under this prefix, and it validates what it writes. */
export function noteOf(state: Pick<CampaignState, 'world'>, id: NoteId): Note | null {
  if (!id.startsWith(PREFIX) || !Object.hasOwn(state.world, id)) return null;
  return { id, ...(state.world[id] as unknown as StoredNote) };
}

/** The latest day first; those of one day by title. */
export const byDay = <T extends NoteText & { readonly id: NoteId }>(notes: readonly T[]): T[] =>
  notes.toSorted((a, b) => (a.date === b.date ? a.title.localeCompare(b.title, undefined, { numeric: true }) || (a.id < b.id ? -1 : 1) : a.date < b.date ? 1 : -1));

export const notesOf = (state: Pick<CampaignState, 'world'>): Note[] => byDay(Object.keys(state.world).flatMap((id) => noteOf(state, id) ?? []));
