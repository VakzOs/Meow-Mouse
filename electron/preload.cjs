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
  firmware: {
    info: () => ipcRenderer.invoke('firmware:info'),
    openFusion2: () => ipcRenderer.invoke('firmware:openFusion2'),
  },
  onEmergencyReset: on('emergency-reset'),
  osd: (p) => ipcRenderer.send('osd', p),
  hotkeysFailed: () => ipcRenderer.invoke('hotkeys:failed'),
  testBatteryAlert: () => ipcRenderer.send('battery:test'),
  testZoom: () => ipcRenderer.send('zoom:test'),
  testCross: () => ipcRenderer.send('cross:test'),
  crossImages: {
    list: () => ipcRenderer.invoke('cross:images'),
    importFile: () => ipcRenderer.invoke('cross:importFile'),
    fromWorkshop: (url) => ipcRenderer.invoke('cross:workshop', url),
    replace: (file, bytes) => ipcRenderer.invoke('cross:replaceImage', file, bytes),
    remove: (file) => ipcRenderer.invoke('cross:removeImage', file),
  },
  pauseHotkeys: (on) => ipcRenderer.send('hotkeys:pause', !!on),
  update: {
    get: () => ipcRenderer.invoke('update:get'),
    install: () => ipcRenderer.send('update:install'),
    onChange: on('update-state'),
  },
  window: {
    minimize: () => ipcRenderer.send('win:minimize'),
    toggleMaximize: () => ipcRenderer.send('win:maximize'),
    close: () => ipcRenderer.send('win:close'),
    isMaximized: () => ipcRenderer.invoke('win:isMaximized'),
    onMaximized: on('win-maximized'),
  },
  scripts: {
    get: () => ipcRenderer.invoke('scripts:get'),
    saveProfile: (profile, cfg) => ipcRenderer.invoke('scripts:saveProfile', profile, cfg),
    setKeys: (keys) => ipcRenderer.invoke('scripts:setKeys', keys),
    activate: (profile, id) => ipcRenderer.invoke('scripts:activate', profile, id),
    onLibrary: on('script-library'),
    restart: () => ipcRenderer.invoke('scripts:restart'),
    clear: () => ipcRenderer.invoke('scripts:clear'),
    setMacros: (list) => ipcRenderer.send('scripts:macros', list),
    onLog: on('script-log'),
    onStatus: on('script-status'),
    onDpi: on('script-dpi'),
  },
})
