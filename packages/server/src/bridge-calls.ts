// The calls of bridge.ts that every program answers alike, whatever carries them.
import type { DeskBridge } from './bridge.ts';
import type { Desk } from './desk.ts';

export type Answer = (...args: readonly unknown[]) => unknown;

export type DeskCallName = Exclude<keyof DeskBridge, 'create' | 'submit' | 'listenOn' | 'trustNetwork' | 'chooseBackupFolder' | 'moveOut' | 'openHere' | 'onUpdate' | 'onOpen' | 'setLocale'>;

export const deskCalls = (desk: Desk): Readonly<Record<DeskCallName, Answer>> => ({
  snapshot: () => desk.snapshot(),
  refuse: (key) => desk.refuse(key),
  retry: () => desk.retry(),
  history: () => desk.history(),
  devices: () => desk.devices(),
  removedMonsters: () => desk.removedMonsters(),
  packs: () => desk.packs(),
  pickPack: () => desk.pickPack(),
  addPack: (id) => desk.addPack(id),
  removePack: (id) => desk.removePack(id),
  backupNow: () => desk.backupNow(),
  pickBackup: () => desk.pickBackup(),
  restoreBackup: (id) => desk.restoreBackup(id),
});
