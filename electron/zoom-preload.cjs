// Pont de la fenêtre de la loupe (voir zoom.cjs).
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('zoomApi', {
  source: () => ipcRenderer.invoke('zoom:source'),
  ready: () => ipcRenderer.send('zoom:ready'),
  onShown: (cb) => ipcRenderer.on('zoom:shown', (_e, on) => cb(on)),
})
