// Our pack to the rules engine's pack, for a pack that declares an `engine`: its entries carry the engine's
// format, `rules` for the effects and `data` as the engine's own `data`. The mapping loses nothing the engine reads and
// adds nothing. A pack without `engine` has nothing for the engine.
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
  // A pack declares `engine` when its entries carry rules in the engine's format. One that does not
  // holds entries of our own, in kinds and shapes the engine does not know: the engine sees none of them.
  const entries = (pack.engine === undefined ? [] : Object.keys(pack.entries))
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
