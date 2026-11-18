// Pont de la fenêtre du réticule MEOW/CROSS (voir crosshair.cjs).
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('crossApi', {
  onConfig: (cb) => ipcRenderer.on('cross:config', (_e, c) => cb(c)),
  ready: () => ipcRenderer.send('cross:ready'),
  resize: (w, h) => ipcRenderer.send('cross:size', { w, h }),
})
