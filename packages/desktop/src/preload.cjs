// The window's only way to the program: the calls of bridge.ts, nothing else of Electron or Node.
const { contextBridge, ipcRenderer } = require('electron');

const CHANNELS = {
  snapshot: 'twentide:snapshot',
  create: 'twentide:create',
  submit: 'twentide:submit',
  refuse: 'twentide:refuse',
  listenOn: 'twentide:listenOn',
  history: 'twentide:history',
  packs: 'twentide:packs',
  update: 'twentide:update',
};

contextBridge.exposeInMainWorld('twentide', {
  snapshot: () => ipcRenderer.invoke(CHANNELS.snapshot),
  create: (input) => ipcRenderer.invoke(CHANNELS.create, input),
  submit: (type, args) => ipcRenderer.invoke(CHANNELS.submit, type, args),
  refuse: (key) => ipcRenderer.invoke(CHANNELS.refuse, key),
  listenOn: (address) => ipcRenderer.invoke(CHANNELS.listenOn, address),
  history: () => ipcRenderer.invoke(CHANNELS.history),
  packs: () => ipcRenderer.invoke(CHANNELS.packs),
  onUpdate: (listener) => {
    const handler = (_event, snapshot) => listener(snapshot);
    ipcRenderer.on(CHANNELS.update, handler);
    return () => ipcRenderer.removeListener(CHANNELS.update, handler);
  },
});
