// CROSS/VAK : réticule affiché au centre de l'écran principal, par-dessus le
// jeu (fenêtre transparente, jamais active, clics traversants). Dessin :
// crosshair.html (src/crosshair.ts, commun avec l'aperçu de l'interface).
// Visible seulement dans les jeux choisis (section Jeux), sauf réglage contraire.

const path = require('node:path')
const { BrowserWindow, ipcMain, screen } = require('electron')

const BOX = 200 // même valeur que CROSS_BOX (src/crosshair.ts)

/** Réglages gardés tels quels (validés par cleanCross à l'affichage) : seulement des valeurs simples. */
function cleanCrossLoose(v) {
  const out = {}
  if (!v || typeof v !== 'object') return { enabled: false, onlyGames: true }
  for (const k of ['enabled', 'onlyGames', 'style', 'color', 'size', 'thickness', 'gap', 'dot', 'outline', 'opacity']) {
    const x = v[k]
    if (typeof x === 'boolean' || (typeof x === 'number' && Number.isFinite(x)) || (typeof x === 'string' && x.length <= 20)) out[k] = x
  }
  out.enabled = !!out.enabled
  out.onlyGames = out.onlyGames !== false
  return out
}

class CrossOverlay {
  /** @param {{ isGame: () => boolean, onWindow: () => void }} o */
  constructor({ isGame, onWindow }) {
    this.isGame = isGame
    this.onWindow = onWindow // la loupe native doit exclure cette fenêtre
    this.cfg = cleanCrossLoose({})
    this.win = null
    this.testTimer = null
    ipcMain.on('cross:ready', (e) => {
      if (this.win && e.sender === this.win.webContents) this.win.webContents.send('cross:config', this.cfg)
    })
  }

  configure(cfg) {
    this.cfg = cleanCrossLoose(cfg)
    if (this.win) this.win.webContents.send('cross:config', this.cfg)
    this.refresh()
  }

  usable() {
    return this.cfg.enabled && (!this.cfg.onlyGames || this.isGame())
  }

  /** Programme au premier plan ou réglages changés : afficher ou masquer. */
  refresh() {
    if (this.usable() || this.testTimer) this.show()
    else this.hide()
  }

  test() {
    clearTimeout(this.testTimer)
    this.testTimer = setTimeout(() => {
      this.testTimer = null
      this.refresh()
    }, 4000)
    this.show()
  }

  hwnd() {
    if (!this.win || this.win.isDestroyed()) return null
    const b = this.win.getNativeWindowHandle()
    return b.length >= 8 ? b.readBigUInt64LE(0).toString() : String(b.readUInt32LE(0))
  }

  create() {
    const d = screen.getPrimaryDisplay()
    this.win = new BrowserWindow({
      x: Math.round(d.bounds.x + (d.bounds.width - BOX) / 2),
      y: Math.round(d.bounds.y + (d.bounds.height - BOX) / 2),
      width: BOX,
      height: BOX,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      movable: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      webPreferences: {
        preload: path.join(__dirname, 'crosshair-preload.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    })
    this.win.setAlwaysOnTop(true, 'screen-saver')
    this.win.setIgnoreMouseEvents(true)
    this.win.on('closed', () => {
      this.win = null
      this.onWindow()
    })
    this.win.loadURL('app://pulsar-vak/crosshair.html')
    this.onWindow()
  }

  show() {
    if (!this.win || this.win.isDestroyed()) this.create()
    if (!this.win.isVisible()) this.win.showInactive()
    this.win.moveTop()
  }

  hide() {
    if (this.win && !this.win.isDestroyed() && this.win.isVisible()) this.win.hide()
  }

  /** Au-dessus de la loupe quand elle s'ouvre. */
  raise() {
    if (this.win && !this.win.isDestroyed() && this.win.isVisible()) this.win.moveTop()
  }

  dispose() {
    if (this.win && !this.win.isDestroyed()) this.win.destroy()
    this.win = null
  }
}

module.exports = { CrossOverlay, cleanCrossLoose }
