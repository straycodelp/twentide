// The changes a browser asked for that were completed, kept in the campaign's database with what they changed: asked
// again after the process ended, they are not done twice.
import type { Json, Storage } from '@twentide/core';

const KEY = 'operations';
/** The browser asks again as soon as it is back: only the latest matter. */
const KEPT = 200;

const readAll = async (storage: Storage): Promise<readonly string[]> => ((await storage.get(KEY)) as readonly string[] | null) ?? [];

export const isDone = async (storage: Storage, id: string): Promise<boolean> => (await readAll(storage)).includes(id);

/** What is stored to say that `id` is done as well, by key. */
export const doneEntry = async (storage: Storage, id: string): Promise<Readonly<Record<string, Json>>> => ({ [KEY]: [...(await readAll(storage)), id].slice(-KEPT) });

/** As `doneEntry`, in a campaign whose database cannot be read. */
export const onlyDone = (id: string): Readonly<Record<string, Json>> => ({ [KEY]: [id] });
