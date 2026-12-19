// The loaded packs put together, for the rules engine and for our play: each entry with what other packs' `extends`
// add to it. A format 1 pack that declares an `engine` carries the engine's format; one that does not holds entries of our
// own, which the engine does not see unless a pack extends one. A format 2 pack is translated.
//
// Accepted packs always load: what no longer leads anywhere, because another pack changed, is skipped and listed. Only a
// mistake of the file itself is refused.
import type { AnyPack } from './any.ts';
import { PackError } from './errors.ts';
import { indexIds } from './ids.ts';
import { playOfData, type CounterFacts, type PlayFacts } from './play-facts.ts';
import { kindOf, type TwentidePack } from './schema.ts';
import type { Effect } from './v2/effects.ts';
import { lostNames } from './v2/references.ts';
import { isComputed, type ContentExtension, type ContentPack, type Use } from './v2/schema.ts';
import { countersOf, toEngineData, toEngineEffects } from './v2/to-engine.ts';
import { isContentId } from './v2/vocabulary.ts';

export interface EngineEntry {
  readonly id: string;
  readonly kind: string;
  readonly parent?: string;
  readonly effects: readonly unknown[];
  readonly data: Readonly<Record<string, unknown>>;
}

export interface EnginePack {
  readonly manifest: {
    readonly id: string;
    readonly ruleset: 'srd52' | 'custom';
    readonly version: string;
    readonly license: string;
    readonly attribution: string;
  };
  readonly entries: readonly EngineEntry[];
}

/** Something of a loaded pack that does not count. */
export interface Skipped {
  readonly pack: string;
  /** The entry it is written in, or that it extends. */
  readonly entry: string;
  /** `missing`: no loaded pack has `what`. `given`: the entry already has it. */
  readonly problem: 'missing' | 'given';
  readonly what: string;
}

/** An entry our play knows of. */
export interface LoadedEntry {
  readonly id: string;
  readonly kind: string;
  readonly parent?: string;
  readonly play: PlayFacts;
}

export interface Composed {
  readonly engine: readonly EnginePack[];
  readonly entries: readonly LoadedEntry[];
  readonly skipped: readonly Skipped[];
}

type Facts = Readonly<Record<string, unknown>>;
type Resolve = (id: string) => string | null;

/** What an entry, or an extension of one, says to the engine and to our play. */
interface Part {
  readonly data: Facts;
  readonly effects: readonly unknown[];
  readonly use: Use;
  readonly counters: readonly CounterFacts[];
  readonly incapacitates: boolean;
}

interface Built extends Part {
  readonly id: string;
  readonly pack: AnyPack;
  readonly kind: string;
  readonly parent?: string;
  /** Whether the engine sees it. */
  readonly computed: boolean;
  /** The pack that gave a data key or a field of `use`, when it is not the entry's own. */
  readonly from: Readonly<Record<string, string>>;
}

const NOTHING: Part = { data: {}, effects: [], use: {}, counters: [], incapacitates: false };

function effectsOf(where: string, rules: Facts | undefined): readonly unknown[] {
  const { effects, ...otherRules } = rules ?? {};
  if (Object.keys(otherRules).length > 0) throw new PackError('unsupported', `${where}: rules other than effects`);
  if (effects !== undefined && !Array.isArray(effects)) throw new PackError('format', `${where}: rules.effects is not a list`);
  return (effects as unknown[] | undefined) ?? [];
}

/** `value` with every content id in it as the live one. */
function live<T>(value: T, resolve: Resolve): T {
  const of = (x: unknown): unknown => {
    if (typeof x === 'string') return isContentId(x) ? (resolve(x) ?? x) : x;
    if (Array.isArray(x)) return x.map(of);
    return typeof x === 'object' && x !== null ? Object.fromEntries(Object.entries(x).map(([key, held]) => [key, of(held)])) : x;
  };
  return of(value) as T;
}

/** The data of the reserves of every pack, by id. */
const reservesOf = (packs: readonly AnyPack[]): ReadonlyMap<string, Facts> =>
  new Map(packs.flatMap((pack) => Object.entries(pack.entries).flatMap(([id, e]) => (e.kind === 'reserve' ? [[id, e.data ?? {}] as const] : []))));

type ReadPart = (pack: ContentPack, id: string, e: ContentExtension) => Part;

/** Reads what a format 2 entry, or extension, says of the entry `id`. */
function partReader(packs: readonly AnyPack[], resolve: Resolve): ReadPart {
  const reserves = reservesOf(packs);
  const recharge = (id: string): 'short' | 'long' | null => {
    const reserve = reserves.get(id);
    return reserve === undefined ? null : reserve['recharge'] === 'short' ? 'short' : 'long';
  };
  return (pack, id, e) => {
    const effects: readonly Effect[] = live(e.effects ?? [], resolve);
    return {
      data: toEngineData(kindOf(id), live(e.data ?? {}, resolve)),
      effects: toEngineEffects(effects, recharge),
      use: live(e.use ?? {}, resolve),
      counters: countersOf(id, effects, pack.id, (reserve) => reserves.get(reserve)?.['fills'] === 'play'),
      incapacitates: e.data?.['incapacitates'] === true,
    };
  };
}

function builtEntries(pack: AnyPack, resolve: Resolve, read: ReadPart): Built[] {
  if (pack.format === 1) {
    return Object.entries(pack.entries).map(([id, e]) => ({
      ...NOTHING,
      ...(pack.engine === undefined ? {} : { data: e.data, effects: effectsOf(id, e.rules) }),
      id,
      pack,
      kind: e.kind,
      ...(e.parent === undefined ? {} : { parent: e.parent }),
      computed: pack.engine !== undefined,
      from: {},
    }));
  }
  return Object.entries(pack.entries).map(([id, e]) => ({
    ...read(pack, id, e),
    id,
    pack,
    kind: e.kind,
    ...(e.parent === undefined ? {} : { parent: resolve(e.parent) ?? e.parent }),
    computed: isComputed(e),
    from: {},
  }));
}

/** What `pack` adds to another pack's entry, or null when it is only text. */
function addedPart(pack: AnyPack, key: string, id: string, read: ReadPart): Part | null {
  if (pack.format === 2) {
    const extension = pack.extends?.[key];
    return extension && isComputed(extension) ? read(pack, id, extension) : null;
  }
  const extension: NonNullable<TwentidePack['extends']>[string] | undefined = pack.extends?.[key];
  if (extension === undefined || (extension.data === undefined && extension.rules === undefined)) return null;
  const where = `${pack.id} extends ${key}`;
  if (pack.engine === undefined) throw new PackError('format', `${where}: data and rules need a pack that declares an engine`);
  if (extension.kind !== undefined && extension.kind !== kindOf(id)) throw new PackError('format', `${where}: the entry is a ${kindOf(id)}`);
  return { ...NOTHING, data: extension.data ?? {}, effects: effectsOf(where, extension.rules) };
}

const without = <T extends object>(value: T, keys: readonly string[]): T => Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key))) as T;

/** `entry` with `part` after it: effects are added, and what the entry already has stays as it is. */
function extended(entry: Built, part: Part, by: string): { readonly entry: Built, readonly given: readonly string[] } {
  const data = Object.keys(part.data).filter((key) => Object.hasOwn(entry.data, key));
  const use = Object.keys(part.use).filter((key) => Object.hasOwn(entry.use, key));
  const added = { data: without(part.data, data), use: without(part.use, use) };
  return {
    entry: {
      ...entry,
      computed: true,
      data: { ...entry.data, ...added.data },
      use: { ...entry.use, ...added.use },
      effects: [...entry.effects, ...part.effects],
      counters: [...entry.counters, ...part.counters],
      incapacitates: entry.incapacitates || part.incapacitates,
      from: { ...entry.from, ...Object.fromEntries([...Object.keys(added.data), ...Object.keys(added.use)].map((key) => [key, by])) },
    },
    given: [...data.map((key) => `data.${key}`), ...use.map((key) => `use.${key}`)],
  };
}

function playOf({ id, kind, data, effects, use, counters, incapacitates, from, pack }: Built): PlayFacts {
  const by = (key: string): string => from[key] ?? pack.id;
  const ofData = playOfData(id, kind, data, effects, by);
  return {
    modes: use.modes === undefined ? ofData.modes : { ...use.modes, by: by('modes') },
    withSpell: use.withSpell === true || ofData.withSpell,
    inspiration: use.inspiration ?? ofData.inspiration,
    incapacitates: incapacitates || ofData.incapacitates,
    counters: [...counters, ...ofData.counters],
  };
}

function enginePack(pack: AnyPack, entries: readonly Built[]): EnginePack {
  return {
    manifest: {
      id: pack.id,
      ruleset: pack.id === 'srd52' ? 'srd52' : 'custom',
      version: pack.version,
      license: pack.licence,
      attribution: pack.attribution ?? '',
    },
    entries: entries
      .filter((e) => e.computed && (pack.format === 1 || e.kind !== 'monster'))
      .toSorted((a, b) => (a.id < b.id ? -1 : 1))
      .map(({ id, kind, parent, effects, data }) => ({ id, kind, ...(parent === undefined ? {} : { parent }), effects, data })),
  };
}

/** Packs loaded together, in their order, with every extension applied. Throws PackError on a malformed one. */
export function composePacks(packs: readonly AnyPack[]): Composed {
  const ids = indexIds(packs);
  const resolve: Resolve = (id) => ids.resolve(id);
  const read = partReader(packs, resolve);
  const built = new Map(packs.flatMap((pack) => builtEntries(pack, resolve, read).map((e) => [e.id, e] as const)));
  const skipped: Skipped[] = [];
  for (const pack of packs) {
    for (const key of Object.keys(pack.extends ?? {})) {
      const id = resolve(key);
      const part = addedPart(pack, key, id ?? key, read);
      if (part === null) continue;
      const entry = id === null ? undefined : built.get(id);
      if (!entry) {
        skipped.push({ pack: pack.id, entry: key, problem: 'missing', what: key });
        continue;
      }
      if (entry.pack === pack) throw new PackError('format', `${pack.id} extends ${key}: the entry is the pack's own`);
      const next = extended(entry, part, pack.id);
      built.set(entry.id, next.entry);
      const parent = pack.extends?.[key]?.parent;
      const given = [...next.given, ...(parent !== undefined && (resolve(parent) ?? parent) !== entry.parent ? ['parent'] : [])];
      skipped.push(...given.map((what): Skipped => ({ pack: pack.id, entry: entry.id, problem: 'given', what })));
    }
  }
  const entries = [...built.values()];
  return {
    engine: packs.map((pack) => enginePack(pack, entries.filter((e) => e.pack === pack))),
    entries: entries
      .filter((e) => e.computed || e.pack.format === 2)
      .map((e) => ({ id: e.id, kind: e.kind, ...(e.parent === undefined ? {} : { parent: e.parent }), play: playOf(e) })),
    skipped: [
      ...skipped,
      ...lostNames(packs).map(({ pack, entry, name }): Skipped => ({ pack, entry: resolve(entry) ?? entry, problem: 'missing', what: name })),
    ],
  };
}

/** The engine's packs for packs loaded together. Throws PackError. */
export const toEnginePacks = (packs: readonly AnyPack[]): readonly EnginePack[] => composePacks(packs).engine;

/** The engine's pack for a pack loaded alone. */
export function toEnginePack(pack: AnyPack): EnginePack {
  const [only] = toEnginePacks([pack]);
  if (!only) throw new PackError('format', `${pack.id}: missing`);
  return only;
}
