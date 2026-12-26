// History and command results, filtered per viewer.
import { commandKey } from '../log/command.ts';
import { decidedKey } from '../log/decision.ts';
import type { Command, CommandKey, Fact, Reason } from '../log/types.ts';
import { DECIDE_TYPES, FINAL_TYPES, isUndoOf } from '../pipeline/decide.ts';
import { CONCENTRATION, HOUSE_RULE } from '../pipeline/pipeline.ts';
import type { ConcentrationSave } from '../pipeline/types.ts';
import { madeByAnother } from '../commands/making.ts';
import { isNpc, isNpcId } from '../state/reveal.ts';
import type { CampaignState, Category } from '../state/types.ts';
import type { CommandResult, HistoryEntry, HistoryTarget, HistoryTurn, Viewer } from './types.ts';
import { FightTurns, type Moment } from './fight-turns.ts';
import { authorPerson, inParty, visibilityNow } from './view.ts';

/** Reasons a player may read as they are: none is computed from data the player cannot see. */
const PLAYER_REASONS: ReadonlySet<string> = new Set([
  'permission', 'rules', 'version', 'conflict', 'invalidArgs', 'denied', 'withdrawn', 'capped', 'superseded',
  'alreadyUndone', 'notApplied', 'final', 'notPending', 'unknownContent', 'invalidHp', 'maxLevel', 'lastLevel',
  'noSuchClass', 'dead', 'noCombatant', 'notDue', 'alreadyHeld', 'notGranted', 'levelTooHigh', 'badCharacter',
  'tooManyEffects',
]);
/** The generic reason that stands for one a player may not read. */
export const NOT_POSSIBLE = 'notPossible';

/** Categories whose commands happen in plain sight at the table: others see that they happened. */
const PUBLIC_CATEGORIES: ReadonlySet<Category | 'campaign'> = new Set(['play', 'inventory', 'acquire', 'combat']);

export function filterReasons(reasons: readonly Reason[], viewer: Viewer): Reason[] {
  if (viewer.isDm) return [...reasons];
  // The saves reach the player of each character through the history.
  const kept = reasons.filter((r) => r.code !== CONCENTRATION && r.code !== HOUSE_RULE).map((r) => (PLAYER_REASONS.has(r.code) ? r : { code: NOT_POSSIBLE }));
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

const RESTS: ReadonlySet<string> = new Set(['shortRest', 'longRest']);

/** The fact without the items a rest took from others, made by who rested: no event for who carried them. */
const withoutMade = (fact: Fact): Fact =>
  RESTS.has(fact.command?.type ?? '') ? { ...fact, effects: fact.effects.filter((e) => e.path[0] !== 'stash' && !madeByAnother(e)) } : fact;

const touched = (fact: Fact): string[] => [
  // The giver's numbers that follow a change are no event for who has the effect.
  ...new Set(fact.effects.flatMap((e) => (e.path[0] === 'characters' && e.path[1] !== undefined && e.path[4] !== 'given' ? [e.path[1]] : []))),
];

/** The person who sent the command of `fact`: a listed device, else the DM (whose devices hold a grant). */
function authorOf(state: CampaignState, fact: Fact): string {
  if (!fact.command) return 'table';
  return authorPerson(state, fact.command) ?? Object.keys(state.members).find((p) => state.members[p]?.role === 'dm') ?? 'table';
}

/** A longer text of a player's own command is cut in their history: the sheet holds the whole of it. */
const MAX_TEXT = 200;
const cut = (summary: Readonly<Record<string, string | number>>): Record<string, string | number> =>
  Object.fromEntries(Object.entries(summary).map(([k, value]) => [k, typeof value === 'string' && value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT)}…` : value]));

/** The party's stash in a summary, which holds only words and numbers. */
const IN_STASH = { stash: 1 };

/** The scalar arguments of a command: what the author or the DM may read again. */
function scalars(args: Readonly<Record<string, unknown>>): Record<string, string | number> {
  const plain = Object.fromEntries(Object.entries(args).filter((e): e is [string, string | number] => typeof e[1] === 'string' || typeof e[1] === 'number'));
  return args['stash'] === true ? { ...plain, ...IN_STASH } : plain;
}

export interface ViewHistoryOptions {
  readonly categoryOf: (type: string) => Category | 'campaign' | undefined
}

/** Commands whose amount the player of the only character they touched reads: it is on the sheet already. */
const AMOUNTS: ReadonlySet<string> = new Set(['applyDamage', 'heal', 'setTempHp']);

/** What an effect put on a player's own character says there: the entry it comes from, and who caused it. */
function givenTo(owned: readonly string[], fact: Fact, characters: CampaignState['characters']): Record<string, string> {
  for (const { op, path, ...rest } of fact.effects) {
    if (op !== 'put' || path[0] !== 'characters' || path[2] !== 'effects' || path.length !== 4 || !owned.includes(path[1] ?? '')) continue;
    const { source, cause } = ((rest as { readonly value?: unknown }).value ?? {}) as { readonly source?: { readonly entry?: unknown }, readonly cause?: { readonly character?: unknown } | null };
    if (typeof source?.entry !== 'string') continue;
    return { entry: source.entry, ...(typeof cause?.character === 'string' && cause.character !== path[1] && !isNpcId(characters, cause.character) && { caster: cause.character }) };
  }
  return {};
}

/** Notes in `names` the monsters that `fact` puts in a fight. */
function noteMonsters(names: Map<string, string>, fact: Fact): void {
  const note = (id: string, value: unknown): void => {
    const c = value as { kind?: unknown, name?: unknown } | null;
    if (c !== null && typeof c === 'object' && c.kind === 'monster' && typeof c.name === 'string') names.set(id, c.name);
  };
  if (fact.status !== 'accepted') return;
  for (const e of fact.effects) {
    if (e.op === 'put' && e.path[0] === 'combat' && e.path[1] === 'combatants' && e.path.length === 3 && e.path[2] !== undefined) note(e.path[2], e.value);
    else if (e.op === 'set' && e.path.length === 1 && e.path[0] === 'combat') {
      const combatants = (e.value as { combatants?: Record<string, unknown> } | null)?.combatants ?? {};
      for (const [id, c] of Object.entries(combatants)) note(id, c);
    }
  }
}

/** The targets a command on several creatures names, as it was sent; for the end of a fight, who it gives experience. */
function targetsOf(args: Readonly<Record<string, unknown>>): HistoryTarget[] {
  const list = args['targets'] ?? args['experience'];
  if (!Array.isArray(list)) return [];
  return list.flatMap((t: unknown): HistoryTarget[] => {
    if (t === null || typeof t !== 'object') return [];
    const { target, amount } = t as Record<string, unknown>;
    if (typeof amount !== 'number' || target === null || typeof target !== 'object') return [];
    const ref = target as Record<string, unknown>;
    if (typeof ref['character'] === 'string') return [{ target: { character: ref['character'] }, amount }];
    if (typeof ref['combatant'] === 'string') return [{ target: { combatant: ref['combatant'] }, amount }];
    return [];
  });
}

/** Experience is between a player and the DM: a fact that moves it is out of plain sight for the others. */
const movesExperience = (fact: Fact): boolean => fact.effects.some((e) => e.path[0] === 'characters' && e.path[2] === 'experience');

/** What players see happen to a monster: its hit points and its conditions, never the DM's numbers or reveal. */
const SEEN_ON_MONSTERS: ReadonlySet<string> = new Set(['damage', 'conditions']);
const onMonster = (e: Fact['effects'][number]): boolean =>
  e.path[0] === 'combat' && e.path[1] === 'combatants' && e.path[2] !== undefined && SEEN_ON_MONSTERS.has(e.path[3] ?? '');

/** The monsters of the fight whose hit points or conditions a fact changed. */
const touchedMonsters = (fact: Fact): string[] => [...new Set(fact.effects.flatMap((e) => (onMonster(e) && e.path[2] !== undefined ? [e.path[2]] : [])))];

/** What players see happen to an `npc`, as to a monster. */
const seenOnNpc = (e: Fact['effects'][number]): boolean => (e.path[2] === 'hp' && e.path[3] === 'damage') || e.path[2] === 'conditions';
/** What follows from it by itself, which nobody is told. */
const FOLLOWS: ReadonlySet<string> = new Set(['deathSaves', 'concentration', 'effects', 'rev']);

/**
 * The characters a fact touched, with those marked `npc` apart: of them only those in the fight, not hidden, whose hit points
 * or conditions changed. Null when it changed something else of one, which players are not told.
 */
function splitNpcs(state: CampaignState, fact: Fact, characters: readonly string[]): { readonly group: readonly string[], readonly npcs: readonly string[] } | null {
  const marked = new Set(characters.filter((id) => isNpcId(state.characters, id)));
  const theirs = fact.effects.filter((e) => e.path[0] === 'characters' && marked.has(e.path[1] ?? ''));
  if (!theirs.every((e) => seenOnNpc(e) || FOLLOWS.has(e.path[2] ?? ''))) return null;
  const inSight = new Set(Object.values(state.combat?.combatants ?? {}).flatMap((c) => (c.kind === 'character' && c.reveal !== 'hidden' ? [c.character] : [])));
  const hurt = new Set(theirs.filter(seenOnNpc).map((e) => e.path[1]));
  return { group: characters.filter((id) => !marked.has(id)), npcs: [...marked].filter((id) => inSight.has(id) && hurt.has(id)) };
}

/** A monster players see now: still in the fight, and not hidden. */
function shownMonster(state: CampaignState, id: string): boolean {
  const c = state.combat && Object.hasOwn(state.combat.combatants, id) ? state.combat.combatants[id] : undefined;
  return c?.kind === 'monster' && c.reveal !== 'hidden';
}

const withTargets = (kept: readonly HistoryTarget[]): { targets?: readonly HistoryTarget[] } => (kept.length > 0 ? { targets: kept } : {});

const listed = (key: string, ids: readonly string[]): Record<string, string> =>
  Object.fromEntries(ids.map((id, i) => [i === 0 ? key : `${key}${i + 1}`, id]));

/** The concentration saves a fact asks for, of the characters `mine` accepts. */
function savesOf(fact: Fact, mine: (character: string) => boolean): { saves?: readonly ConcentrationSave[] } {
  const saves = (fact.reasons ?? []).flatMap(({ code, params }) => {
    const character = params?.['character'];
    const dc = params?.['dc'];
    return code === CONCENTRATION && typeof character === 'string' && typeof dc === 'number' && mine(character) ? [{ character, dc }] : [];
  });
  return saves.length > 0 ? { saves } : {};
}

/** One fact as `viewer` sees it in the history, or null when it is not for them. */
export function historyEntry(state: CampaignState, recorded: Fact, viewer: Viewer, { categoryOf }: ViewHistoryOptions): HistoryEntry | null {
  const fact = withoutMade(recorded);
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
  const undoable = fact.status === 'accepted' && recorded.effects.length > 0 && !FINAL_TYPES.has(command.type) && (command.type === 'approve' ? viewer.isDm : !DECIDE_TYPES.has(command.type)) && (viewer.isDm || own);
  const saves = savesOf(fact, (id) => viewer.isDm || state.characters[id]?.owner === viewer.person);
  const waived = viewer.isDm ? (fact.reasons ?? []).flatMap(({ code, params }) => (code === HOUSE_RULE && typeof params?.['rule'] === 'string' ? [params['rule']] : [])) : [];
  const base = { at, time: fact.time, author, type: command.type, status: fact.status, undoable, ...saves, ...(waived.length > 0 && { waived }) };
  const targets = targetsOf(command.args);
  if (viewer.isDm || own) {
    const summary = scalars(command.args);
    return { ...base, summary: viewer.isDm ? summary : cut(summary), ...withTargets(targets) };
  }
  if (fact.status !== 'accepted') return null;

  const characters = touched(fact);
  const owned = characters.filter((id) => state.characters[id]?.owner === viewer.person);
  const split = splitNpcs(state, fact, characters);
  const group = split?.group ?? characters;
  const party = group.every((id) => {
    const c = state.characters[id];
    return c !== undefined && (c.owner === viewer.person || inParty(c, viewer));
  });
  const seesGroup = visibilityNow(state, viewer) !== 'none';
  const category = categoryOf(command.type);
  const plain = category !== undefined && PUBLIC_CATEGORIES.has(category) && !movesExperience(fact);
  // What a command out of plain sight did to the others is not for a player it also touched.
  const seesParty = party && seesGroup && plain;
  const npcs = seesGroup && plain ? (split?.npcs ?? []) : [];
  const monsters = seesGroup ? touchedMonsters(fact).filter((id) => shownMonster(state, id)) : [];
  const sees = (t: HistoryTarget): boolean =>
    'character' in t.target ? owned.includes(t.target.character) || (seesParty && group.includes(t.target.character)) || npcs.includes(t.target.character) : monsters.includes(t.target.combatant);
  const kept = targets.filter(sees);
  if (owned.length > 0) {
    const { amount } = command.args;
    const told = owned.length === 1 && characters.length === 1 && AMOUNTS.has(command.type) && typeof amount === 'number' ? { amount } : {};
    return { ...base, summary: { ...listed('character', owned), ...givenTo(owned, fact, state.characters), ...told }, ...withTargets(kept) };
  }

  // The group's events: a command in plain sight that touched only characters the viewer may see now, the party's stash
  // and monsters of the fight; what it did to a hidden monster is left out, and an event with nothing left is not shown.
  const stash = seesGroup && fact.effects.some((e) => e.path[0] === 'stash');
  const inSight = fact.effects.every((e) => e.path[0] === 'characters' || e.path[0] === 'stash' || onMonster(e));
  if (!plain || !inSight || (group.length > 0 && !seesParty) || (group.length + npcs.length + monsters.length === 0 && !stash)) return null;
  return { ...base, summary: { ...listed('character', [...group, ...npcs]), ...listed('combatant', monsters), ...(stash && IN_STASH) }, ...withTargets(kept) };
}

/** The command a decision or an undo is about. */
function targetOf(command: Fact['command']): string | null {
  const target = command && DECIDE_TYPES.has(command.type) ? command.args['command'] : undefined;
  return typeof target === 'string' ? target : null;
}

/** An entry, with what is needed of its command once the facts after it are read. */
interface Read {
  readonly entry: HistoryEntry
  readonly moment: Moment
  /** Absent for what the table did by itself. */
  readonly command?: {
    readonly key: CommandKey
    /** What an undo of it names: an approval is undone as the request it approved. */
    readonly undoneAs: CommandKey
    /** The command it decides or undoes. */
    readonly about: CommandKey | null
  }
}

/**
 * The history that `viewer` may see, from the facts of the log given one by one, oldest first. It keeps the last `limit`
 * entries, and of the other facts only what later changes how an entry reads.
 */
export class HistoryReader {
  readonly #state: CampaignState;
  readonly #viewer: Viewer;
  readonly #options: ViewHistoryOptions;
  readonly #limit: number;
  #read: Read[] = [];
  #more = false;
  readonly #undone = new Set<CommandKey>();
  /** A request shows how it was decided; the decision fact records that status. */
  readonly #decided = new Map<CommandKey, Fact['status']>();
  readonly #names = new Map<string, string>();
  readonly #turns = new FightTurns();

  constructor(state: CampaignState, viewer: Viewer, options: ViewHistoryOptions, limit = Infinity) {
    this.#state = state;
    this.#viewer = viewer;
    this.#options = options;
    this.#limit = limit;
  }

  /** Whether there are entries before those kept. */
  get more(): boolean {
    return this.#more;
  }

  /** `listed`: whether it may have an entry, besides changing those before it. */
  read(fact: Fact, listed = true): void {
    if (fact.resolves !== undefined && isUndoOf(fact, fact.resolves)) this.#undone.add(fact.resolves);
    if (fact.resolves !== undefined && decidedKey(fact.command) === fact.resolves) this.#decided.set(fact.resolves, fact.status);
    if (this.#viewer.isDm) noteMonsters(this.#names, fact);
    const moment = this.#turns.read(fact);
    const entry = listed ? historyEntry(this.#state, fact, this.#viewer, this.#options) : null;
    if (!entry) return;
    const { command } = fact;
    this.#read.push({ entry, moment, ...(command && { command: { key: commandKey(command), undoneAs: decidedKey(command) ?? commandKey(command), about: targetOf(command) } }) });
    if (this.#read.length > this.#limit) {
      this.#read.shift();
      this.#more = true;
    }
  }

  /** The commands `entries` asks for. */
  get about(): CommandKey[] {
    return this.#viewer.isDm ? [...new Set(this.#read.flatMap(({ command }) => command?.about ?? []))] : [];
  }

  /**
   * The entries, oldest first. One that can be undone names the command to undo; for a decision or an undo the DM also
   * reads what it was about, as `of` and that command's arguments.
   */
  entries(commandOf: (key: CommandKey) => Command | undefined): HistoryEntry[] {
    this.#turns.settle(this.#state);
    return this.#read.map(({ entry: found, moment, command }) => {
      const turn = this.#turnOf(moment);
      const entry = { ...this.#named(found), ...(turn && { turn }) };
      if (!command) return entry;
      const target = this.#viewer.isDm && command.about !== null ? commandOf(command.about) : undefined;
      const summary = target ? { ...scalars(target.args), of: target.type } : entry.summary;
      const undone = this.#undone.has(command.undoneAs);
      const undoable = entry.undoable && !undone;
      // Damage taken back asks for no save.
      const { saves, ...rest } = entry;
      const due = saves && !undone ? { saves } : {};
      const status = entry.status === 'pending' ? (this.#decided.get(command.key) ?? 'pending') : entry.status;
      return { ...rest, ...due, summary, status, undoable, ...(undoable ? { command: command.undoneAs } : {}) };
    });
  }

  #turnOf({ fight, round, turn }: Moment): HistoryTurn | null {
    if (typeof fight !== 'string' || round === undefined) return null;
    const of = turn ? this.#whose(turn) : null;
    return { fight, round, ...(of && { of }) };
  }

  #whose(combatant: string): HistoryTurn['of'] | null {
    const f = this.#turns.fighter(combatant);
    if (f === undefined) return null;
    if (f.kind === 'monster') return f.hidden && !this.#viewer.isDm ? null : { name: f.name };
    const c = this.#state.characters[f.character];
    if (isNpc(c) && f.hidden && !this.#viewer.isDm) return null;
    // As in the fight itself: a character nobody plays is named, another player's only to who may see the group.
    const named = c && (this.#viewer.isDm || c.owner === null || c.owner === this.#viewer.person || visibilityNow(this.#state, this.#viewer) !== 'none');
    return { character: f.character, ...(named && { name: c.name }) };
  }

  /** For the DM, whose fight may be over: a combatant is then nowhere else. */
  #combatantName(id: string): string | undefined {
    if (!this.#viewer.isDm) return undefined;
    const f = this.#turns.fighter(id);
    return this.#names.get(id) ?? (f?.kind === 'character' ? this.#state.characters[f.character]?.name : undefined);
  }

  #named(found: HistoryEntry): HistoryEntry {
    const { combatant } = found.summary;
    const named = typeof combatant === 'string' ? this.#combatantName(combatant) : undefined;
    const entry = named === undefined ? found : { ...found, summary: { ...found.summary, named } };
    const nameOf = (t: HistoryTarget): string | undefined => ('combatant' in t.target ? this.#names.get(t.target.combatant) : undefined);
    if (!entry.targets?.some((t) => nameOf(t) !== undefined)) return entry;
    return {
      ...entry,
      targets: entry.targets.map((t) => {
        const name = nameOf(t);
        return name === undefined ? t : { ...t, name };
      }),
    };
  }
}

/** The entries of `facts` that `viewer` may see, oldest first. */
export function history(state: CampaignState, facts: readonly Fact[], viewer: Viewer, options: ViewHistoryOptions): HistoryEntry[] {
  const reader = new HistoryReader(state, viewer, options);
  for (const fact of facts) reader.read(fact);
  const commands = new Map(facts.flatMap((f) => (f.command ? [[commandKey(f.command), f.command] as const] : [])));
  return reader.entries((key) => commands.get(key));
}
