// Errors of the system name files by their whole path, which is not for a browser to know.

/** A path in quotes, which may hold spaces, then one without. */
const QUOTED = /(['"`])(?:file:\/\/)?(?:[A-Za-z]:)?[\\/][^'"`\n]*\1/g;
const BARE = /(?<![\w.…:/\\-])(?:file:\/\/|[A-Za-z]:(?=[\\/]))?[\\/][^\s'"`]+/g;

/** `text` with no path of this machine. What is under `folder` keeps its name there. */
export function withoutPaths(text: string, folder: string): string {
  return (folder === '' ? text : text.replaceAll(folder, '…')).replace(QUOTED, '$1…$1').replace(BARE, '…');
}
