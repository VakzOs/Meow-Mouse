// Gestion des scripts Lua (processus principal) : un script par profil de la
// souris, lancé quand ce profil devient actif (comme les profils G HUB).
// Relie le worker Lua, l'assistant Windows (input-helper.cs) et l'interface.
const { Worker, MessageChannel } = require('node:worker_threads')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { EVENT_BUTTONS } = require('./engine.cjs')
const { hidToKey } = require('./keys.cjs')

const BTN = { L: 4, R: 5, M: 6, X1: 7, X2: 8 }
const BLOCKABLE = ['R', 'M', 'X1', 'X2']
const PROFILES = [1, 2, 3, 4, 5, 6]
const MAX_LOG = 500

class ScriptHost {
  /**
   * @param {{ dir: string, send: (channel: string, payload: unknown) => void, onDpi: (index: number) => void,
   *   onButton?: (button: string, down: boolean) => void, onHelperReady?: () => void, onZoom?: (shown: boolean) => void }} o
   */
  constructor({ dir, send, onDpi, onButton = () => {}, onHelperReady = () => {}, onZoom = () => {} }) {
    this.dir = dir
    this.send = send
    this.onDpi = onDpi
    /** Boutons physiques de la souris (loupe), même sans script en cours. */
    this.onButton = onButton
    /** Assistant (re)lancé : la loupe lui renvoie ses réglages. */
    this.onHelperReady = onHelperReady
    /** Loupe native ouverte / fermée par l'assistant. */
    this.onZoom = onZoom
    /** L'assistant reste lancé sans script (la loupe écoute les boutons). */
    this.helperWanted = false
    this.profile = 0
    this.worker = null
    this.port = null
    this.ctrl = null
    this.primary = false
    this.helper = null
    this.helperReady = false
    this.status = { profile: 0, running: false, error: null }
    this.logLines = []
    /** Touches et boutons laissés appuyés par le script (relâchés à l'arrêt). */
    this.held = new Set()
    /** Changements de script l'un après l'autre (arrêt jusqu'à 1 s). */
    this.queue = Promise.resolve()
    /** Macros de la souris (nom, événements), envoyées par l'interface. */
    this.macros = []
    /** Macros en cours de lecture (PlayMacro / PressMacro), par nom. */
    this.playing = new Map()
    fs.mkdirSync(dir, { recursive: true })
  }

  // ── Réglages et fichiers ──

  settingsFile() {
    return path.join(this.dir, 'scripts.json')
  }
  codeFile(p) {
    return path.join(this.dir, `profil-${p}.lua`)
  }
  readSettings() {
    try {
      return JSON.parse(fs.readFileSync(this.settingsFile(), 'utf8'))
    } catch {
      return {}
    }
  }
  profileConfig(p) {
    const s = this.readSettings()[p] ?? {}
    let code = ''
    try {
      code = fs.readFileSync(this.codeFile(p), 'utf8')
    } catch {
      // pas encore de script
    }
    return { enabled: !!s.enabled, block: (s.block ?? []).filter((b) => BLOCKABLE.includes(b)), code }
  }
  getAll() {
    return {
      profiles: Object.fromEntries(PROFILES.map((p) => [p, this.profileConfig(p)])),
      status: this.status,
      log: this.logLines,
      windows: process.platform === 'win32',
    }
  }
  save(p, cfg) {
    if (!PROFILES.includes(p)) throw new Error('Profil invalide')
    const all = this.readSettings()
    all[p] = { enabled: !!cfg.enabled, block: (cfg.block ?? []).filter((b) => BLOCKABLE.includes(b)) }
    fs.writeFileSync(this.settingsFile(), JSON.stringify(all, null, 2))
    fs.writeFileSync(this.codeFile(p), String(cfg.code ?? ''))
    if (p === this.profile) this.restart()
    return this.profileConfig(p)
  }

  // ── Journal et état ──

  log(kind, text) {
    const line = { t: Date.now(), kind, text: String(text) }
    this.logLines = [...this.logLines.slice(-(MAX_LOG - 1)), line]
    this.send('script-log', line)
  }
  clearLog() {
    this.logLines = []
    this.send('script-log', { t: Date.now(), kind: 'clear', text: '' })
  }
  setStatus(s) {
    this.status = { ...this.status, ...s }
    this.send('script-status', this.status)
  }

  // ── Assistant Windows ──

  ensureHelper() {
    if (this.helper || process.platform !== 'win32') return
    const cs = path.join(this.dir, 'input-helper.cs')
    const ps1 = path.join(this.dir, 'input-helper.ps1')
    fs.writeFileSync(cs, fs.readFileSync(path.join(__dirname, 'input-helper.cs')))
    fs.writeFileSync(ps1, `$ErrorActionPreference = 'Stop'\r\nAdd-Type -Path '${cs.replace(/'/g, "''")}'\r\n[PvInput]::Run()\r\n`)
    const h = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ps1], { windowsHide: true })
    this.helper = h
    this.helperReady = false
    let buf = ''
    h.stdout.on('data', (d) => {
      buf += d.toString()
      let i
      while ((i = buf.indexOf('\n')) >= 0) {
        this.onHelperLine(buf.slice(0, i).trim())
        buf = buf.slice(i + 1)
      }
    })
    h.stderr.on('data', (d) => this.log('error', `Assistant Windows : ${d.toString().trim()}`))
    h.on('exit', (code) => {
      this.helper = null
      this.helperReady = false
      if (!this.stopping) {
        this.log('error', `Assistant Windows arrêté (code ${code}), relance dans 5 s`)
        setTimeout(() => (this.worker || this.helperWanted) && this.ensureHelper(), 5000)
      }
    })
  }

  /** Garde l'assistant lancé même sans script (boutons pour la loupe). */
  keepHelper(on) {
    this.helperWanted = on
    if (on) this.ensureHelper()
  }

  helperSend(line) {
    if (this.helper?.stdin.writable) this.helper.stdin.write(line + '\n')
  }

  onHelperLine(line) {
    if (!line) return
    if (line === 'ready') {
      this.helperReady = true
      this.helperSend(`b ${this.blocked.join(',') || '-'}`)
      this.onHelperReady()
      return
    }
    const [kind, a, b, c] = line.split(' ')
    if (kind === 'Z') return this.onZoom(a === '1')
    if (kind === 'D' || kind === 'U') this.onButton(a, kind === 'D')
    if ((kind === 'D' || kind === 'U') && this.ctrl && BTN[a]) {
      Atomics.store(this.ctrl, BTN[a], kind === 'D' ? 1 : 0)
      if (a === 'L' && !this.primary) return
      this.postEvent(kind === 'D' ? 'MOUSE_BUTTON_PRESSED' : 'MOUSE_BUTTON_RELEASED', EVENT_BUTTONS[a], 'mouse')
    } else if (kind === 'r' && this.ctrl) {
      this.answer(Number(a), Number(b), Number(c))
    } else if (kind === 'err') {
      this.log('error', `Assistant Windows : ${line.slice(4)}`)
    }
  }

  answer(id, a, b) {
    Atomics.store(this.ctrl, 2, a | 0)
    Atomics.store(this.ctrl, 3, b | 0)
    Atomics.store(this.ctrl, 1, id)
    Atomics.notify(this.ctrl, 1)
  }

  // ── Script ──

  get blocked() {
    return this.worker ? this.profileConfig(this.profile).block : []
  }

  postEvent(event, arg, family) {
    if (!this.port) return
    this.port.postMessage({ event, arg, family })
    Atomics.add(this.ctrl, 0, 1)
    Atomics.notify(this.ctrl, 0)
  }

  serial(task) {
    const run = this.queue.then(task, task)
    this.queue = run.catch((e) => this.log('error', e instanceof Error ? e.message : String(e)))
    return run
  }

  setProfile(p) {
    return this.serial(async () => {
      if (p === this.profile) return
      await this.stop()
      this.profile = p
      this.setStatus({ profile: p })
      this.start()
    })
  }

  restart() {
    return this.serial(async () => {
      await this.stop()
      this.start()
    })
  }

  start() {
    const p = this.profile
    if (!PROFILES.includes(p)) return
    const cfg = this.profileConfig(p)
    if (!cfg.enabled || !cfg.code.trim()) {
      this.setStatus({ running: false, error: null })
      return
    }
    this.ensureHelper()
    this.ctrl = new Int32Array(new SharedArrayBuffer(4 * 16))
    this.primary = false
    const { port1, port2 } = new MessageChannel()
    this.port = port1
    const w = new Worker(path.join(__dirname, 'worker.cjs'), {
      workerData: { ctrl: this.ctrl, port: port2, code: cfg.code, name: `profil-${p}.lua` },
      transferList: [port2],
    })
    this.worker = w
    this.setStatus({ running: true, error: null })
    this.log('info', `Script du profil ${p} lancé`)
    if (this.helperReady) this.helperSend(`b ${cfg.block.join(',') || '-'}`)
    w.on('message', (m) => this.onWorker(w, m))
    w.on('error', (e) => {
      this.log('error', `Script : ${e.message}`)
      this.setStatus({ running: false, error: e.message })
    })
    w.on('exit', () => {
      if (this.worker === w) {
        this.worker = null
        this.port = null
        this.setStatus({ running: false })
      }
    })
    this.postEvent('PROFILE_ACTIVATED', 0, '')
  }

  onWorker(w, m) {
    if (this.worker !== w && m.type !== 'deactivated') return
    switch (m.type) {
      case 'log':
        this.log('out', m.text)
        break
      case 'warn':
        this.log('warn', m.text)
        break
      case 'error':
        this.log('error', m.text)
        this.setStatus({ error: m.text })
        break
      case 'clear':
        this.clearLog()
        break
      case 'input': {
        const [kind, dir, a, b] = m.cmd.split(' ')
        if (kind === 'k' || kind === 'm') {
          const id = kind === 'k' ? `k ${a} ${b}` : `m ${a}`
          if (dir === 'd') this.held.add(id)
          else this.held.delete(id)
        }
        this.helperSend(m.cmd)
        break
      }
      case 'query':
        if (this.helperReady) this.helperSend(`q ${m.id} ${m.what} ${m.arg}`)
        else this.answer(m.id, 0, 0)
        break
      case 'primary':
        this.primary = !!m.on
        break
      case 'macro':
        this.onMacro(m.action, m.name)
        break
      case 'dpi':
        this.onDpi(m.index)
        break
      case 'deactivated':
        w.emit('pv-deactivated')
        break
    }
  }

  /** PROFILE_DEACTIVATED (1 s au plus, comme Logitech), puis arrêt du fil. */
  async stop() {
    const w = this.worker
    if (!w) return
    await new Promise((resolve) => {
      const t = setTimeout(resolve, 1000)
      w.once('pv-deactivated', () => {
        clearTimeout(t)
        resolve()
      })
      this.postEvent('PROFILE_DEACTIVATED', 0, '')
    })
    this.worker = null
    this.port = null
    await w.terminate()
    this.abortMacros()
    // Relâcher ce que le script a laissé appuyé, puis débloquer les boutons.
    for (const id of this.held) {
      const [kind, a, b] = id.split(' ')
      this.helperSend(kind === 'k' ? `k u ${a} ${b}` : `m u ${a}`)
    }
    this.held.clear()
    this.helperSend('b -')
    this.helperSend('sr')
    this.log('info', `Script du profil ${this.profile} arrêté`)
    this.setStatus({ running: false })
  }

  // ── Macros de la souris jouées par un script ──

  setMacros(list) {
    this.macros = Array.isArray(list) ? list.filter((m) => m && typeof m.name === 'string' && Array.isArray(m.events)) : []
  }

  /** Envoie une touche et la suit (relâchée si le script s'arrête). */
  sendKey(down, hid) {
    const k = hidToKey(hid)
    if (!k) return false
    const id = `k ${k.scan} ${k.ext ? 1 : 0}`
    if (down) this.held.add(id)
    else this.held.delete(id)
    this.helperSend(`k ${down ? 'd' : 'u'} ${k.scan} ${k.ext ? 1 : 0}`)
    return true
  }

  onMacro(action, name) {
    if (action === 'abort') return this.abortMacros()
    const key = String(name).trim().toLowerCase()
    if (action === 'release') {
      const p = this.playing.get(key)
      if (p) p.loop = false
      return
    }
    const macro = this.macros.find((m) => m.name.trim().toLowerCase() === key)
    if (!macro) {
      const known = this.macros.map((m) => `« ${m.name} »`).join(', ') || 'aucune (ouvre la page Macros)'
      this.log('warn', `Macro « ${name} » introuvable dans la souris. Macros connues : ${known}`)
      return
    }
    if (this.playing.has(key)) return // déjà en cours, comme G HUB
    const p = { loop: action === 'press', aborted: false, timer: null, wake: null }
    this.playing.set(key, p)
    this.playMacro(macro, p).finally(() => this.playing.get(key) === p && this.playing.delete(key))
  }

  async playMacro(macro, p) {
    const pressed = new Set()
    const wait = (ms) => new Promise((r) => {
      p.wake = r
      p.timer = setTimeout(r, ms)
    })
    try {
      do {
        for (const e of macro.events) {
          if (p.aborted) return
          if (e.kind === 'delay') await wait(e.ms)
          else if (this.sendKey(e.kind === 'down', e.key)) {
            if (e.kind === 'down') pressed.add(e.key)
            else pressed.delete(e.key)
          }
        }
      } while (p.loop && !p.aborted)
    } finally {
      for (const k of pressed) this.sendKey(false, k)
    }
  }

  abortMacros() {
    for (const p of this.playing.values()) {
      p.aborted = true
      clearTimeout(p.timer)
      p.wake?.()
    }
    this.playing.clear()
  }

  async dispose() {
    this.stopping = true
    await this.serial(() => this.stop())
    this.helper?.kill()
  }
}

module.exports = { ScriptHost, BLOCKABLE }
