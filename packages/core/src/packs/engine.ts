// Our pack to the rules engine's pack. Entries the engine computes carry its format in `rules`;
// `data` is the engine's own `data`. The mapping loses nothing the engine reads and adds nothing.
import { PackError } from './errors.ts';
import type { TwentidePack } from './schema.ts';

export interface EnginePack {
  readonly manifest: {
    readonly id: string;
    readonly ruleset: 'srd52' | 'custom';
    readonly version: string;
    readonly license: string;
    readonly attribution: string;
  };
  readonly entries: readonly {
    readonly id: string;
    readonly kind: string;
    readonly parent?: string;
    readonly effects: readonly unknown[];
    readonly data: Readonly<Record<string, unknown>>;
  }[];
}

export function toEnginePack(pack: TwentidePack): EnginePack {
  for (const [id, extension] of Object.entries(pack.extends ?? {})) {
    if (extension.data !== undefined || extension.rules !== undefined) {
      throw new PackError('unsupported', `${id}: extends with data or rules is not applied yet`);
    }
  }
  const entries = Object.keys(pack.entries)
    .toSorted()
    .map((id) => {
      const entry = pack.entries[id];
      if (!entry) throw new PackError('format', `${id}: missing`);
      const { effects, ...otherRules } = entry.rules ?? {};
      if (Object.keys(otherRules).length > 0) throw new PackError('unsupported', `${id}: rules other than effects`);
      if (effects !== undefined && !Array.isArray(effects)) throw new PackError('format', `${id}: rules.effects is not a list`);
      return {
        id,
        kind: entry.kind,
        ...(entry.parent === undefined ? {} : { parent: entry.parent }),
        effects: (effects as unknown[] | undefined) ?? [],
        data: entry.data,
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
