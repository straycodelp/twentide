// The window's only way to the program: the calls of bridge.ts, nothing else of Electron or Node.
const { contextBridge, ipcRenderer } = require('electron');

const CHANNELS = {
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
};

contextBridge.exposeInMainWorld('twentide', {
  snapshot: () => ipcRenderer.invoke(CHANNELS.snapshot),
  create: (input) => ipcRenderer.invoke(CHANNELS.create, input),
  submit: (type, args) => ipcRenderer.invoke(CHANNELS.submit, type, args),
  refuse: (key) => ipcRenderer.invoke(CHANNELS.refuse, key),
  listenOn: (address) => ipcRenderer.invoke(CHANNELS.listenOn, address),
  retry: () => ipcRenderer.invoke(CHANNELS.retry),
  history: () => ipcRenderer.invoke(CHANNELS.history),
  devices: () => ipcRenderer.invoke(CHANNELS.devices),
  removedMonsters: () => ipcRenderer.invoke(CHANNELS.removedMonsters),
  packs: () => ipcRenderer.invoke(CHANNELS.packs),
  pickPack: () => ipcRenderer.invoke(CHANNELS.pickPack),
  addPack: (id) => ipcRenderer.invoke(CHANNELS.addPack, id),
  removePack: (id) => ipcRenderer.invoke(CHANNELS.removePack, id),
  chooseBackupFolder: () => ipcRenderer.invoke(CHANNELS.chooseBackupFolder),
  moveOut: () => ipcRenderer.invoke(CHANNELS.moveOut),
  openHere: () => ipcRenderer.invoke(CHANNELS.openHere),
  backupNow: () => ipcRenderer.invoke(CHANNELS.backupNow),
  pickBackup: () => ipcRenderer.invoke(CHANNELS.pickBackup),
  restoreBackup: (id) => ipcRenderer.invoke(CHANNELS.restoreBackup, id),
  onUpdate: (listener) => {
    const handler = (_event, snapshot) => listener(snapshot);
    ipcRenderer.on(CHANNELS.update, handler);
    return () => ipcRenderer.removeListener(CHANNELS.update, handler);
  },
  onOpen: (listener) => {
    const handler = (_event, tab) => listener(tab);
    ipcRenderer.on(CHANNELS.open, handler);
    return () => ipcRenderer.removeListener(CHANNELS.open, handler);
  },
  setLocale: (locale) => ipcRenderer.invoke(CHANNELS.setLocale, locale),
  trustNetwork: () => ipcRenderer.invoke(CHANNELS.trustNetwork),
});
