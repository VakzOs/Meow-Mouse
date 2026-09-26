// Pont entre l'interface et l'application de bureau (voir src/desktop.ts).
const { contextBridge, ipcRenderer } = require('electron')

const on = (channel) => (cb) => {
  const h = (_e, v) => cb(v)
  ipcRenderer.on(channel, h)
  return () => ipcRenderer.removeListener(channel, h)
}

contextBridge.exposeInMainWorld('pulsarDesktop', {
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (c) => ipcRenderer.invoke('config:set', c),
  listWindows: () => ipcRenderer.invoke('windows:list'),
  getForeground: () => ipcRenderer.invoke('foreground:get'),
  getAutoStart: () => ipcRenderer.invoke('autostart:get'),
  setAutoStart: (on) => ipcRenderer.invoke('autostart:set', on),
  setStatus: (s) => ipcRenderer.send('status', s),
  onForeground: on('foreground'),
  onTrayProfile: on('tray-profile'),
  onConfig: on('config'),
  scripts: {
    get: () => ipcRenderer.invoke('scripts:get'),
    save: (profile, cfg) => ipcRenderer.invoke('scripts:save', profile, cfg),
    restart: () => ipcRenderer.invoke('scripts:restart'),
    clear: () => ipcRenderer.invoke('scripts:clear'),
    setMacros: (list) => ipcRenderer.send('scripts:macros', list),
    onLog: on('script-log'),
    onStatus: on('script-status'),
    onDpi: on('script-dpi'),
  },
})
