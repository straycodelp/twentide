// Which pages may call the program. Chromium writes the drive letter of a file address in capitals, while a path
// built from a shell may carry it in lower case (an editor's terminal does): the two name one place, so only the
// drive letter is folded. The rest of the path is compared as written.
const upperDrive = (url: string): string => url.replace(/^file:\/\/\/([a-z]):/, (_, drive: string) => `file:///${drive.toUpperCase()}:`);

/** True for a page inside the app folder (`appUrl`, a file address without a trailing slash) or the program's own data page. */
export function isProgramUrl(url: string, appUrl: string): boolean {
  if (url.startsWith('data:')) return true;
  const base = upperDrive(appUrl);
  const page = upperDrive(url);
  return page === base || page.startsWith(`${base}/`);
}
