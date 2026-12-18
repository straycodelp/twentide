// Our packs to the rules engine's packs. A pack that declares an `engine` carries the engine's format: `rules`
// for the effects and `data` as the engine's own `data`. One that does not holds entries of our own, in kinds and
// shapes the engine does not know, so the engine sees none of them, unless a pack with an `engine` extends one with
// `data` or `rules`. The mapping loses nothing the engine reads and adds
// nothing.
import { PackError } from './errors.ts';
import { indexIds } from './ids.ts';
import type { TwentidePack } from './schema.ts';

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

interface Computed {
  readonly data: Readonly<Record<string, unknown>>;
  readonly effects: readonly unknown[];
}

function effectsOf(where: string, rules: Readonly<Record<string, unknown>> | undefined): readonly unknown[] {
  const { effects, ...otherRules } = rules ?? {};
  if (Object.keys(otherRules).length > 0) throw new PackError('unsupported', `${where}: rules other than effects`);
  if (effects !== undefined && !Array.isArray(effects)) throw new PackError('format', `${where}: rules.effects is not a list`);
  return (effects as unknown[] | undefined) ?? [];
}

/**
 * What the extensions of `packs` give the engine, by the live id they extend. They apply in the order of `packs`:
 * effects are added after the entry's own, and a data key may be given once, so no pack changes what another wrote.
 */
function extended(packs: readonly TwentidePack[]): ReadonlyMap<string, Computed> {
  const ids = indexIds(packs);
  const owners = new Map(packs.flatMap((pack) => Object.keys(pack.entries).map((id) => [id, pack] as const)));
  const result = new Map<string, Computed>();
  for (const pack of packs) {
    for (const [key, extension] of Object.entries(pack.extends ?? {})) {
      if (extension.data === undefined && extension.rules === undefined) continue;
      const where = `${pack.id} extends ${key}`;
      if (pack.engine === undefined) throw new PackError('format', `${where}: data and rules need a pack that declares an engine`);
      const id = ids.resolve(key);
      const owner = id === null ? undefined : owners.get(id);
      const entry = id === null ? undefined : owner?.entries[id];
      if (id === null || !owner || !entry) throw new PackError('format', `${where}: no loaded pack has the entry`);
      if (owner === pack) throw new PackError('format', `${where}: the entry is the pack's own`);
      if (extension.kind !== undefined && extension.kind !== entry.kind) throw new PackError('format', `${where}: the entry is a ${entry.kind}`);
      if (extension.parent !== undefined && extension.parent !== entry.parent) throw new PackError('format', `${where}: another parent`);
      const before = result.get(id) ?? (owner.engine === undefined ? { data: {}, effects: [] } : { data: entry.data, effects: effectsOf(id, entry.rules) });
      const data = extension.data ?? {};
      const given = Object.keys(data).filter((k) => Object.hasOwn(before.data, k));
      if (given.length > 0) throw new PackError('format', `${where}: data already given: ${given.join(', ')}`);
      result.set(id, { data: { ...before.data, ...data }, effects: [...before.effects, ...effectsOf(where, extension.rules)] });
    }
  }
  return result;
}

function enginePack(pack: TwentidePack, extensions: ReadonlyMap<string, Computed>): EnginePack {
  const ids = Object.keys(pack.entries).filter((id) => pack.engine !== undefined || extensions.has(id));
  const entries = ids.toSorted().map((id): EngineEntry => {
    const entry = pack.entries[id];
    if (!entry) throw new PackError('format', `${id}: missing`);
    const computed = extensions.get(id) ?? { data: entry.data, effects: effectsOf(id, entry.rules) };
    return {
      id,
      kind: entry.kind,
      ...(entry.parent === undefined ? {} : { parent: entry.parent }),
      effects: computed.effects,
      data: computed.data,
    };
  });
  return {
    manifest: {
      id: pack.id,
      ruleset: pack.id === 'srd52' ? 'srd52' : 'custom',
      version: pack.version,
      license: pack.licence,
      attribution: pack.attribution ?? '',
    },
    entries,
  };
}

/** The engine's packs for packs loaded together, in their order, with every extension applied. Throws PackError. */
export function toEnginePacks(packs: readonly TwentidePack[]): EnginePack[] {
  const extensions = extended(packs);
  return packs.map((pack) => enginePack(pack, extensions));
}

/** The engine's pack for a pack loaded alone. */
export function toEnginePack(pack: TwentidePack): EnginePack {
  const [only] = toEnginePacks([pack]);
  if (!only) throw new PackError('format', `${pack.id}: missing`);
  return only;
}
