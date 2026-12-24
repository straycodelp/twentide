// The folders of campaigns that the service's database does not have: one being made, or one deleted. Such a folder is
// marked before the database is written, so that whenever the service is killed the next start knows what to take away.
// A folder without the mark is never touched.
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MARK = 'making';

/** Marks the folder of a campaign about to be made, or deleted. */
export function mark(folder: string): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, MARK), '');
}

/** The campaign is recorded: one still marked is seen to at the next start. */
export function unmark(folder: string): void {
  try {
    rmSync(join(folder, MARK), { force: true });
  } catch (error) {
    console.error(error);
  }
}

/** Takes the folder away. One that does not go, such as while its process ends, stays marked and is tried again. */
export function takeAway(folder: string): void {
  try {
    rmSync(folder, { recursive: true, force: true });
  } catch (error) {
    console.error(error);
    // The mark may have gone before the file that did not.
    if (existsSync(folder)) mark(folder);
  }
}

const marked = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir).filter((slug) => existsSync(join(dir, slug, MARK))) : []);

/** The campaigns whose folder in `dir` is marked, and that are not recorded. */
export const unrecordedIn = (dir: string, isRecorded: (slug: string) => boolean): string[] => marked(dir).filter((slug) => !isRecorded(slug));

/** At the start, with no campaign open: what a service that was killed left. */
export function clearUnrecorded(dir: string, isRecorded: (slug: string) => boolean): void {
  for (const slug of marked(dir)) {
    if (isRecorded(slug)) unmark(join(dir, slug));
    else takeAway(join(dir, slug));
  }
}
