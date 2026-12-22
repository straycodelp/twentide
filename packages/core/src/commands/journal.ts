// The DM's journal: writing an entry, revealing it to the players and hiding it again, taking it away.
import * as v from 'valibot';
import type { Handler } from '../pipeline/types.ts';
import { noteOf } from '../state/journal.ts';
import { freeText, name, parseArgs } from './args.ts';
import { done, drop, own, put, refuse, set } from './effects.ts';

const noteId = v.pipe(v.string(), v.regex(/^note_[A-Za-z0-9_-]{4,40}$/));

/** A day that exists, as `YYYY-MM-DD`. */
const day = v.pipe(
  v.string(),
  v.regex(/^\d{4}-\d{2}-\d{2}$/),
  v.check((text) => {
    const at = new Date(`${text}T00:00:00Z`);
    return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(text);
  }, 'no such day'),
);

const writeSchema = v.strictObject({ id: noteId, title: name, date: day, text: freeText });
const namedSchema = v.strictObject({ id: noteId });

const FIELDS = ['title', 'date', 'text'] as const;

/**
 * Creates the entry, private, or changes what differs in it. Each field is an effect of its own, so that undoing a
 * change never reveals an entry hidden since.
 */
const writeNote: Handler['resolve'] = (state, args) => {
  const { id, ...written } = parseArgs(writeSchema, args);
  const before = noteOf(state, id);
  if (before === null) return done(put(['world', id], written, undefined));
  return done(...FIELDS.filter((field) => before[field] !== written[field]).map((field) => set(['world', id, field], written[field], before[field])));
};

const revealNote: Handler['resolve'] = (state, args) => {
  const { id } = parseArgs(namedSchema, args);
  const found = noteOf(state, id);
  if (found === null) return refuse('noNote');
  return found.revealed ? done() : done(put(['world', id, 'revealed'], true, undefined));
};

const hideNote: Handler['resolve'] = (state, args) => {
  const { id } = parseArgs(namedSchema, args);
  const found = noteOf(state, id);
  if (found === null) return refuse('noNote');
  return found.revealed ? done(drop(['world', id, 'revealed'], true)) : done();
};

const removeNote: Handler['resolve'] = (state, args) => {
  const { id } = parseArgs(namedSchema, args);
  const gone = own(state.world, id);
  return gone === undefined ? refuse('noNote') : done(drop(['world', id], gone));
};

export const journalHandlers: Readonly<Record<string, Handler>> = {
  writeNote: { category: 'world', version: 1, resolve: writeNote },
  revealNote: { category: 'world', version: 1, resolve: revealNote },
  hideNote: { category: 'world', version: 1, resolve: hideNote },
  removeNote: { category: 'world', version: 1, resolve: removeNote },
};
