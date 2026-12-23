// The bridge of the program's window: the calls of the server's bridge, over these Electron channels.
export type { DeskBridge, DeskSnapshot } from '@twentide/server/bridge';

export const CHANNELS = {
  snapshot: 'twentide:snapshot',
  create: 'twentide:create',
  submit: 'twentide:submit',
  refuse: 'twentide:refuse',
  listenOn: 'twentide:listenOn',
  retry: 'twentide:retry',
  history: 'twentide:history',
  devices: 'twentide:devices',
  removedMonsters: 'twentide:removedMonsters',
  packs: 'twentide:packs',
  pickPack: 'twentide:pickPack',
  addPack: 'twentide:addPack',
  removePack: 'twentide:removePack',
  chooseBackupFolder: 'twentide:chooseBackupFolder',
  moveOut: 'twentide:moveOut',
  openHere: 'twentide:openHere',
  backupNow: 'twentide:backupNow',
  pickBackup: 'twentide:pickBackup',
  restoreBackup: 'twentide:restoreBackup',
  update: 'twentide:update',
  open: 'twentide:open',
  setLocale: 'twentide:setLocale',
  trustNetwork: 'twentide:trustNetwork',
} as const;
