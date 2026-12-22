// Small pieces the desk is made of.
import { statSync } from 'node:fs';
import { commandKey, type CommandKey, type TableClient } from '@twentide/core';
import { savedFormat } from './backup.ts';
import type { OutboxItem } from './bridge.ts';
import { readCampaign } from './campaign.ts';
import { NewerDatabaseError, SqliteStorage } from './storage.ts';

const NAME_MAX = 80;

export function cleanName(value: unknown, what: string): string {
  if (typeof value !== 'string') throw new Error(`${what} is missing`);
  const name = value.trim();
  if (name.length === 0 || name.length > NAME_MAX) throw new Error(`${what} must be 1 to ${NAME_MAX} characters`);
  return name;
}

export const outboxOf = (dm: TableClient): OutboxItem[] =>
  dm.state.outbox.map((e) => ({
    command: commandKey(e.command),
    type: e.command.type,
    status: e.dropped ? 'dropped' : (e.result?.status ?? 'sent'),
    ...(e.result?.reasons ? { reasons: e.result.reasons } : {}),
    ...(e.dropped ? { dropped: e.dropped } : {}),
  }));

export function whenView(dm: TableClient): Promise<void> {
  if (dm.view) return Promise.resolve();
  return new Promise((done) => {
    const stop = dm.onChange(() => {
      if (dm.view) {
        stop();
        done();
      }
    });
  });
}

/** The table's answer to a command of this device. */
export function whenAnswered(dm: TableClient, key: CommandKey): Promise<boolean> {
  const answer = (): boolean | null => {
    const entry = dm.state.outbox.find((e) => commandKey(e.command) === key);
    if (entry?.dropped) return false;
    return entry?.result ? entry.result.status === 'accepted' : null;
  };
  const known = answer();
  if (known !== null) return Promise.resolve(known);
  return new Promise((done) => {
    const stop = dm.onChange(() => {
      const accepted = answer();
      if (accepted === null) return;
      stop();
      done(accepted);
    });
  });
}

export const fileStamp = (): string => new Date().toISOString().slice(0, 19).replaceAll(':', '');

/** The database, or why it cannot be used: `newer` when a newer program wrote it. */
export async function openStorage(path: string): Promise<SqliteStorage | 'damaged' | 'newer'> {
  let storage: SqliteStorage | null = null;
  try {
    storage = new SqliteStorage(path);
    await readCampaign(storage);
    if ((await savedFormat(storage)) !== 'newer') return storage;
    storage.close();
    return 'newer';
  } catch (error) {
    storage?.close();
    return error instanceof NewerDatabaseError ? 'newer' : 'damaged';
  }
}

/** The size of a file the DM picked, for the message about it; 0 when it cannot be read. */
export function fileSize(path: string): number {
  try {
    return statSync(path).size;
  } catch {
    return 0;
  }
}
