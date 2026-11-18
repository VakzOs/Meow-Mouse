// Loupe à l'écran (type Scope X) : une zone au centre de l'écran, grossie,
// affichée par-dessus le jeu tant qu'on maintient un bouton (ou à bascule).
//
// Deux moteurs :
//  - « native » (défaut) : loupe de Windows (Magnification API) dans
//    l'assistant C# (input-helper.cs, PvMag). Le grossissement est fait par la
//    composition de l'écran, image par image au rafraîchissement de l'écran,
//    et l'assistant l'ouvre directement depuis son crochet souris : latence
//    minimale. Le contour est une petite fenêtre fixe à part.
//  - « capture » (secours) : capture de l'écran principal (même technique que le partage
// d'écran de Chrome), recadrée au centre et agrandie dans une fenêtre
// transparente, jamais active, que les clics traversent. La fenêtre est
// exclue de la capture (setContentProtection → WDA_EXCLUDEFROMCAPTURE sur
// Windows 10 2004+), sinon la loupe se filmerait elle-même.
// La capture ne tourne que lorsque la loupe est utilisable (activée, et jeu
// au premier plan si « seulement en jeu »).

const path = require('node:path')
const { BrowserWindow, desktopCapturer, globalShortcut, ipcMain, screen, session } = require('electron')

const ZOOM_DEFAULT = {
  enabled: false,
  /** Bouton de la souris (R, M, X1, X2) ou « key » (raccourci clavier). */
  trigger: 'R',
  /** « hold » : tant que le bouton est maintenu ; « toggle » : un appui ouvre, le suivant ferme. */
  mode: 'hold',
  key: '',
  factor: 2,
  size: 320,
  shape: 'circle',
  border: true,
  fps: 60,
  onlyGames: true,
  engine: 'native',
  /** Molette pendant la loupe : change le grossissement (moteur natif). */
  wheel: true,
}

const TRIGGERS = ['R', 'M', 'X1', 'X2', 'key']
const clamp = (v, min, max, d) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d)

function cleanZoom(z) {
  const c = z && typeof z === 'object' ? z : {}
  return {
    enabled: !!c.enabled,
    trigger: TRIGGERS.includes(c.trigger) ? c.trigger : ZOOM_DEFAULT.trigger,
    mode: c.mode === 'toggle' ? 'toggle' : 'hold',
    key: typeof c.key === 'string' && /^[\w+\-=[\]\\;',./`]{0,60}$/.test(c.key) ? c.key : '',
    factor: Math.round(clamp(c.factor, 1.5, 8, ZOOM_DEFAULT.factor) * 2) / 2,
    size: Math.round(clamp(c.size, 120, 800, ZOOM_DEFAULT.size)),
    shape: c.shape === 'square' ? 'square' : 'circle',
    border: c.border !== false,
    fps: [30, 60, 120, 144, 165].includes(c.fps) ? c.fps : ZOOM_DEFAULT.fps,
    onlyGames: c.onlyGames !== false,
    engine: c.engine === 'capture' ? 'capture' : 'native',
    wheel: c.wheel !== false,
  }
}

/**
 * Débord du contour autour de la loupe native (px). La fenêtre de Windows est
 * découpée sans lissage (bord en escalier) : le contour, lissé, est centré sur
 * ce bord et le recouvre des deux côtés.
 */
const RING_PAD = 4
const RING_HTML = (shape) => `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;height:100%;background:transparent;overflow:hidden}
div{position:absolute;inset:0;box-sizing:border-box;border:${RING_PAD + 2}px solid #e5484d;border-radius:${shape === 'circle' ? '50%' : `${10 + RING_PAD}px`};
box-shadow:inset 0 0 0 1px rgba(0,0,0,.45),0 0 0 1px rgba(0,0,0,.35)}
</style></head><body><div></div></body></html>`

class ZoomOverlay {
  /**
   * @param {{ isGame: () => boolean, helper: { keep: (on: boolean) => void, send: (line: string) => void, ready: () => boolean },
   *   log?: (m: string) => void }} o
   */
  constructor({ isGame, helper, log = () => {}, extraWindows = () => [], onShown = () => {} }) {
    this.isGame = isGame
    /** Autres fenêtres à exclure de la loupe native (réticule MEOW/CROSS). */
    this.extraWindows = extraWindows
    this.onShownCb = onShown
    this.helper = helper
    this.ring = null
    this.log = log
    this.cfg = cleanZoom({})
    this.win = null
    this.shown = false
    this.testTimer = null
    this.key = ''
    this.ready = false
    const ses = session.fromPartition('pulsar-vak-loupe')
    ses.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'media'))
    ses.setPermissionCheckHandler((_wc, perm) => perm === 'media')
    this.session = ses
    ipcMain.handle('zoom:source', async () => this.source())
    ipcMain.on('zoom:ready', () => {
      this.ready = true
    })
  }

  /** Nouveaux réglages (fichier de config). */
  configure(cfg) {
    const old = this.cfg
    this.cfg = cleanZoom(cfg)
    const native = this.cfg.engine === 'native'
    // Moteur natif : l'assistant dessine la loupe. Capture : il ne sert qu'aux boutons.
    this.helper.keep(this.cfg.enabled && (native || this.cfg.trigger !== 'key'))
    this.registerKey()
    if (native) {
      this.close()
      this.syncRing(old)
      if (!this.cfg.enabled) {
        this.helper.send('za 0')
        this.helper.send('zs 0')
      }
      this.sendNative()
      this.refresh()
      return
    }
    this.closeRing()
    this.helper.send('za 0')
    // Taille, forme, capture : on recrée la fenêtre si elle existe.
    if (this.win && JSON.stringify({ ...old, enabled: 0, onlyGames: 0, trigger: 0, mode: 0, key: 0 }) !== JSON.stringify({ ...this.cfg, enabled: 0, onlyGames: 0, trigger: 0, mode: 0, key: 0 })) this.close()
    this.refresh()
  }

  registerKey() {
    if (this.key) globalShortcut.unregister(this.key)
    this.key = ''
    if (!this.cfg.enabled || this.cfg.trigger !== 'key' || !this.cfg.key) return
    try {
      if (globalShortcut.register(this.cfg.key, () => this.toggle())) this.key = this.cfg.key
      else this.log(`Loupe : raccourci ${this.cfg.key} déjà pris`)
    } catch {
      this.log(`Loupe : raccourci ${this.cfg.key} invalide`)
    }
  }

  /** La loupe peut servir maintenant (activée, et jeu au premier plan si demandé) ? */
  usable() {
    return this.cfg.enabled && (!this.cfg.onlyGames || this.isGame())
  }

  get native() {
    return this.cfg.engine === 'native'
  }

  /** Réglages de la loupe native envoyés à l'assistant (aussi quand il redémarre). */
  sendNative() {
    if (!this.native || !this.cfg.enabled || !this.helper.ready()) return
    const d = screen.getPrimaryDisplay()
    const px = Math.round(this.cfg.size * d.scaleFactor)
    const trig = this.cfg.trigger === 'key' ? '-' : this.cfg.trigger
    this.helper.send(`zc ${px} ${this.cfg.factor} ${this.cfg.shape === 'circle' ? 'c' : 's'} ${trig} ${this.cfg.mode} ${this.cfg.wheel ? 1 : 0}`)
    this.sendExclusions()
    this.helper.send(`za ${this.usable() && this.cfg.trigger !== 'key' ? 1 : 0}`)
  }

  /** Fenêtres que la loupe native ne doit pas grossir (contour, réticule). */
  sendExclusions() {
    if (!this.native || !this.cfg.enabled || !this.helper.ready()) return
    const list = [this.ring && !this.ring.isDestroyed() ? this.ringHwnd() : null, ...this.extraWindows()].filter(Boolean)
    this.helper.send(`zr ${list.join(' ')}`.trim())
  }

  /** Contour rouge de la loupe native : fenêtre fixe, exclue du grossissement. */
  syncRing(old) {
    const want = this.cfg.enabled && this.cfg.border
    if (!want) return this.closeRing()
    if (this.ring && !this.ring.isDestroyed() && old.size === this.cfg.size && old.shape === this.cfg.shape) return
    this.closeRing()
    const d = screen.getPrimaryDisplay()
    const s = this.cfg.size + 2 * RING_PAD
    this.ring = new BrowserWindow({
      x: Math.round(d.bounds.x + (d.bounds.width - s) / 2),
      y: Math.round(d.bounds.y + (d.bounds.height - s) / 2),
      width: s,
      height: s,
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
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    })
    this.ring.setAlwaysOnTop(true, 'screen-saver')
    this.ring.setIgnoreMouseEvents(true)
    this.ring.setContentProtection(true)
    this.ring.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(RING_HTML(this.cfg.shape)))
  }

  ringHwnd() {
    const b = this.ring.getNativeWindowHandle()
    return b.length >= 8 ? b.readBigUInt64LE(0).toString() : String(b.readUInt32LE(0))
  }

  closeRing() {
    if (this.ring && !this.ring.isDestroyed()) this.ring.destroy()
    this.ring = null
  }

  /** L'assistant a ouvert ou fermé la loupe native. */
  onNativeShown(on) {
    this.shown = on
    if (this.ring && !this.ring.isDestroyed()) {
      if (on) {
        this.ring.showInactive()
        this.ring.moveTop()
      } else this.ring.hide()
    }
    this.onShownCb(on) // le réticule repasse au-dessus de la loupe
  }

  /** À appeler quand le programme au premier plan change : démarre ou arrête la capture. */
  refresh() {
    if (this.native) {
      if (this.cfg.enabled) this.helper.send(`za ${this.usable() && this.cfg.trigger !== 'key' ? 1 : 0}`)
      return
    }
    if (this.usable() || this.testTimer) this.open()
    else this.close()
  }

  onButton(button, down) {
    // Moteur natif : l'assistant ouvre la loupe lui-même, depuis son crochet souris.
    if (this.native) return
    if (!this.cfg.enabled || this.cfg.trigger !== button || !this.usable()) return
    if (this.cfg.mode === 'hold') this.setShown(down)
    else if (down) this.toggle()
  }

  toggle() {
    if (!this.usable() && !this.shown) return
    if (this.native) return this.helper.send(`zs ${this.shown ? 0 : 1}`)
    this.setShown(!this.shown)
  }

  /** Bouton « Essayer » : 4 s, même hors jeu. */
  test() {
    clearTimeout(this.testTimer)
    if (this.native) {
      this.sendNative()
      this.helper.send('zs 1')
      this.testTimer = setTimeout(() => {
        this.testTimer = null
        this.helper.send('zs 0')
      }, 4000)
      return
    }
    this.testTimer = setTimeout(() => {
      this.testTimer = null
      this.setShown(false)
      this.refresh()
    }, 4000)
    this.open()
    const show = () => this.setShown(true)
    if (this.ready) show()
    else setTimeout(show, 700) // premier démarrage de la capture
  }

  setShown(on) {
    if (on && !this.win) this.open()
    if (!this.win) return
    this.shown = on
    this.win.webContents.send('zoom:shown', on)
    if (on) this.win.showInactive()
    else this.win.hide()
  }

  bounds() {
    const d = screen.getPrimaryDisplay()
    const s = this.cfg.size
    return { x: Math.round(d.bounds.x + (d.bounds.width - s) / 2), y: Math.round(d.bounds.y + (d.bounds.height - s) / 2), width: s, height: s }
  }

  open() {
    if (this.win && !this.win.isDestroyed()) return
    this.ready = false
    this.win = new BrowserWindow({
      ...this.bounds(),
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
        preload: path.join(__dirname, 'zoom-preload.cjs'),
        partition: 'pulsar-vak-loupe',
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        backgroundThrottling: false,
      },
    })
    this.win.setAlwaysOnTop(true, 'screen-saver')
    this.win.setIgnoreMouseEvents(true)
    this.win.setContentProtection(true) // exclue de la capture : pas de loupe dans la loupe
    this.win.on('closed', () => {
      this.win = null
      this.shown = false
      this.ready = false
    })
    this.win.loadFile(path.join(__dirname, 'zoom.html'))
  }

  close() {
    if (this.win && !this.win.isDestroyed()) this.win.destroy()
    this.win = null
    this.shown = false
    this.ready = false
  }

  /** Écran principal à capturer, en pixels physiques, et réglages d'affichage. */
  async source() {
    const d = screen.getPrimaryDisplay()
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 0, height: 0 } })
    const src = sources.find((s) => s.display_id === String(d.id)) ?? sources[0]
    return {
      id: src?.id ?? null,
      width: Math.round(d.size.width * d.scaleFactor),
      height: Math.round(d.size.height * d.scaleFactor),
      scale: d.scaleFactor,
      cfg: this.cfg,
    }
  }

  dispose() {
    if (this.key) globalShortcut.unregister(this.key)
    this.helper.send('zs 0')
    this.close()
    this.closeRing()
  }
}

module.exports = { ZoomOverlay, cleanZoom, ZOOM_DEFAULT }
