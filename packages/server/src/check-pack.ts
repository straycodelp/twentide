// What `npm run check-pack` says of a pack file: the checks of adding it to a campaign, with every mistake named.
import { AddPackError, checkPackFile, idleNames, type PackFile } from './packs.ts';

export interface PackReport {
  readonly ok: boolean
  readonly lines: readonly string[]
}

/** Checks the pack at `path`, after adding those at `others` to the packs in `builtIn`. */
export async function packReport(path: string, others: readonly string[], builtIn: readonly PackFile[]): Promise<PackReport> {
  const ids = new Set(builtIn.map((f) => f.id));
  let at = path;
  try {
    let loaded = builtIn;
    for (const other of others) {
      at = other;
      loaded = [...loaded, (await checkPackFile(other, loaded, ids, Infinity)).file];
    }
    at = path;
    const { pack } = await checkPackFile(path, loaded, ids, Infinity);
    const idle = idleNames(pack, loaded).map((name) => name['en'] ?? Object.values(name)[0] ?? '');
    return {
      ok: true,
      lines: [
        `${pack.id} ${pack.version}: no mistakes. Entries: ${Object.keys(pack.entries).length}.`,
        ...(idle.length > 0 ? [`Entries with an effect the program does not count yet, so their text must say it: ${idle.join(', ')}.`] : []),
      ],
    };
  } catch (error) {
    if (!(error instanceof AddPackError)) throw error;
    return { ok: false, lines: [`${at}: ${error.problem}`, ...error.detail.split('; ').map((mistake) => `  ${mistake}`)] };
  }
}
