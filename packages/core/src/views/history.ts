// History and command results, filtered per viewer.
import { commandKey } from '../log/command.ts';
import { decidedKey } from '../log/decision.ts';
import type { Fact, Reason } from '../log/types.ts';
import { DECIDE_TYPES, FINAL_TYPES, isUndoOf } from '../pipeline/decide.ts';
import type { CampaignState, Category } from '../state/types.ts';
import type { CommandResult, HistoryEntry, Viewer } from './types.ts';
import { authorPerson, inParty, visibilityNow } from './view.ts';

/** Reasons a player may read as they are: none is computed from data the player cannot see. */
const PLAYER_REASONS: ReadonlySet<string> = new Set([
  'permission', 'rules', 'version', 'conflict', 'invalidArgs', 'denied', 'withdrawn', 'capped', 'superseded',
  'alreadyUndone', 'notApplied', 'final', 'notPending', 'unknownContent', 'invalidHp', 'maxLevel', 'lastLevel',
  'noSuchClass', 'notDue', 'alreadyHeld', 'notGranted', 'levelTooHigh', 'badCharacter',
]);
/** The generic reason that stands for one a player may not read. */
export const NOT_POSSIBLE = 'notPossible';

/** Categories whose commands happen in plain sight at the table: others see that they happened. */
const PUBLIC_CATEGORIES: ReadonlySet<Category | 'campaign'> = new Set(['play', 'inventory', 'acquire', 'combat']);

export function filterReasons(reasons: readonly Reason[], viewer: Viewer): Reason[] {
  if (viewer.isDm) return [...reasons];
  const kept = reasons.map((r) => (PLAYER_REASONS.has(r.code) ? r : { code: NOT_POSSIBLE }));
  return kept.filter((r, i) => r.code !== NOT_POSSIBLE || kept.findIndex((x) => x.code === NOT_POSSIBLE) === i);
}

/** The outcome of a command, as its author receives it. */
export function resultFor(fact: Fact, viewer: Viewer): CommandResult | null {
  if (!fact.command) return null;
  const reasons = fact.reasons ? { reasons: filterReasons(fact.reasons, viewer) } : {};
  return {
    command: commandKey(fact.command),
    status: fact.status,
    ...reasons,
    ...(fact.exceptions ? { exceptions: fact.exceptions } : {}),
    at: { epoch: fact.epoch, seq: fact.seq },
  };
}

const touched = (fact: Fact): string[] => [
  ...new Set(fact.effects.flatMap((e) => (e.path[0] === 'characters' && e.path[1] !== undefined ? [e.path[1]] : []))),
];

/** The person who sent the command of `fact`: a listed device, else the DM (whose devices hold a grant). */
function authorOf(state: CampaignState, fact: Fact): string {
  if (!fact.command) return 'table';
  return authorPerson(state, fact.command) ?? Object.keys(state.members).find((p) => state.members[p]?.role === 'dm') ?? 'table';
}

/** The scalar arguments of a command: what the author or the DM may read again. */
function scalars(args: Readonly<Record<string, unknown>>): Record<string, string | number> {
  return Object.fromEntries(Object.entries(args).filter((e): e is [string, string | number] => typeof e[1] === 'string' || typeof e[1] === 'number'));
}

export interface ViewHistoryOptions {
  readonly categoryOf: (type: string) => Category | 'campaign' | undefined
}

/** One fact as `viewer` sees it in the history, or null when it is not for them. */
export function historyEntry(state: CampaignState, fact: Fact, viewer: Viewer, { categoryOf }: ViewHistoryOptions): HistoryEntry | null {
  const at = { epoch: fact.epoch, seq: fact.seq };
  if (fact.kind === 'system') {
    const type = fact.system?.type ?? 'system';
    if (!viewer.isDm && type !== 'epochStart' && type !== 'epochEnd') return null;
    return { at, time: fact.time, author: 'table', type, summary: {}, status: fact.status, undoable: false };
  }
  const command = fact.command;
  if (!command) return null;
  const author = authorOf(state, fact);
  const own = author === viewer.person;
  const undoable = fact.status === 'accepted' && fact.effects.length > 0 && !FINAL_TYPES.has(command.type) && (command.type === 'approve' ? viewer.isDm : !DECIDE_TYPES.has(command.type)) && (viewer.isDm || own);
  const base = { at, time: fact.time, author, type: command.type, status: fact.status, undoable };
  if (viewer.isDm || own) return { ...base, summary: scalars(command.args) };
  if (fact.status !== 'accepted') return null;

  const characters = touched(fact);
  const owned = characters.filter((id) => state.characters[id]?.owner === viewer.person);
  if (owned.length > 0) return { ...base, summary: Object.fromEntries(owned.map((id, i) => [i === 0 ? 'character' : `character${i + 1}`, id])) };

  // The group's events: a command in plain sight that touched only characters the viewer may see now.
  const category = categoryOf(command.type);
  const plain = category !== undefined && PUBLIC_CATEGORIES.has(category);
  const onlyCharacters = fact.effects.every((e) => e.path[0] === 'characters');
  const party = characters.every((id) => {
    const c = state.characters[id];
    return c !== undefined && inParty(c, viewer);
  });
  if (!plain || !onlyCharacters || !party || characters.length === 0 || visibilityNow(state, viewer) === 'none') return null;
  return { ...base, summary: Object.fromEntries(characters.map((id, i) => [i === 0 ? 'character' : `character${i + 1}`, id])) };
}

/** The command a decision or an undo is about. */
function targetOf(command: Fact['command']): string | null {
  const target = command && DECIDE_TYPES.has(command.type) ? command.args['command'] : undefined;
  return typeof target === 'string' ? target : null;
}

/**
 * The entries of `facts` that `viewer` may see, oldest first. An entry that can be undone names the command to
 * undo; for a decision or an undo the DM also reads what it was about, as `of` and that command's arguments.
 */
export function history(state: CampaignState, facts: readonly Fact[], viewer: Viewer, options: ViewHistoryOptions): HistoryEntry[] {
  const commands = new Map(facts.flatMap((f) => (f.command ? [[commandKey(f.command), f.command] as const] : [])));
  const undone = new Set(facts.flatMap((f) => (f.resolves !== undefined && isUndoOf(f, f.resolves) ? [f.resolves] : [])));
  // A request shows how it was decided; the decision fact records that status.
  const decided = new Map(facts.flatMap((f) => (f.resolves !== undefined && decidedKey(f.command) === f.resolves ? [[f.resolves, f.status] as const] : [])));
  return facts.flatMap((fact) => {
    const entry = historyEntry(state, fact, viewer, options);
    if (!entry || !fact.command) return entry ? [entry] : [];
    const about = targetOf(fact.command);
    const target = viewer.isDm && about !== null ? commands.get(about) : undefined;
    const summary = target ? { ...scalars(target.args), of: target.type } : entry.summary;
    // An approval is undone as the request it approved.
    const key = decidedKey(fact.command) ?? commandKey(fact.command);
    const undoable = entry.undoable && !undone.has(key);
    const status = entry.status === 'pending' ? (decided.get(commandKey(fact.command)) ?? 'pending') : entry.status;
    return [{ ...entry, summary, status, undoable, ...(undoable ? { command: key } : {}) }];
  });
}
