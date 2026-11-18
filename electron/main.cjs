// Meow-Mouse : application de bureau (Windows).
// La fenêtre affiche la même interface que la page web (dossier dist/). En plus :
//   - WebHID sans sélecteur : les souris Pulsar sont autorisées d'office ;
//   - l'appli reste dans la zone de notification quand on ferme la fenêtre ;
//   - le programme au premier plan est surveillé pour changer de profil selon le jeu ;
//   - lancement possible au démarrage de Windows (caché).
const { app, BrowserWindow, dialog, globalShortcut, Menu, Notification, Tray, ipcMain, nativeImage, net, protocol, screen, session, shell } = require('electron')
const { spawn, execFile } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { ScriptHost } = require('./lua/scripts.cjs')
const { batteryAlert } = require('./battery.cjs')
const { readBuildInfo, checkUpdate, startUpdate } = require('./update.cjs')
const { dongleVersion, findFusion2 } = require('./firmware.cjs')
const { OSD_HTML, OSD_SIZE } = require('./osd.cjs')
const { ZoomOverlay, cleanZoom } = require('./zoom.cjs')
const { CrossOverlay, cleanCrossLoose } = require('./crosshair.cjs')
const crossImages = require('./cross-images.cjs')

const VENDOR_IDS = [0x3710, 0x3554, 0x373b]
const DIST = path.join(__dirname, '..', 'dist')
const HIDDEN_ARG = '--cache'

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true } }])

// Dossier des réglages inchangé depuis le renommage (ex-Pulsar-Vak) : sinon profils, scripts et historiques seraient perdus.
app.setPath('userData', path.join(app.getPath('appData'), 'pulsar-vak'))

if (!app.requestSingleInstanceLock()) app.quit()

let win = null
let tray = null
let quitting = false
let status = { profile: 0, battery: null, charging: false, remaining: null, names: {} }
/** Loupe à l'écran (type Scope X), voir zoom.cjs. */
let zoom = null
/** Réticule à l'écran MEOW/CROSS, voir crosshair.cjs. */
let cross = null

// ── Réglages du bureau (profils par jeu, démarrage) ──

const configFile = () => path.join(app.getPath('userData'), 'profils-jeux.json')
const DEFAULT_HOTKEYS = [1, 2, 3, 4, 5, 6].map((p) => `CommandOrControl+Alt+${p}`)
const BATTERY_ALERTS = ['bubble', 'notification', 'off']
// Mêmes identifiants que TOOLS (src/desktop.ts).
const TOOLS = ['scripts', 'zoom', 'cross', 'tester']
const toolOff = (c, t) => Array.isArray(c.toolsOff) && c.toolsOff.includes(t)
const DEFAULT_CONFIG = { enabled: false, defaultProfile: 0, rules: [], osd: true, hotkeys: true, hotkeyKeys: DEFAULT_HOTKEYS, batteryAlert: 'bubble', zoom: cleanZoom({}), cross: cleanCrossLoose({}), toolsOff: [] }

function readConfig() {
  try {
    const c = JSON.parse(fs.readFileSync(configFile(), 'utf8'))
    return { ...DEFAULT_CONFIG, ...c, rules: Array.isArray(c.rules) ? c.rules : [] }
  } catch {
    return { ...DEFAULT_CONFIG }
  }
}

function writeConfig(c) {
  const clean = {
    enabled: !!c.enabled,
    toolsOff: TOOLS.filter((t) => toolOff(c, t)),
    osd: c.osd !== false,
    batteryAlert: BATTERY_ALERTS.includes(c.batteryAlert) ? c.batteryAlert : 'bubble',
    zoom: cleanZoom(c.zoom),
    cross: cleanCrossLoose(c.cross),
    hotkeys: c.hotkeys !== false,
    // Même validation que normalizeHotkeys (src/hotkeys.ts) : 6 raccourcis, '' = aucun.
    hotkeyKeys: Array.isArray(c.hotkeyKeys)
      ? DEFAULT_HOTKEYS.map((_, i) => (typeof c.hotkeyKeys[i] === 'string' && /^[\w+\-=[\]\\;',./`]{0,60}$/.test(c.hotkeyKeys[i]) ? c.hotkeyKeys[i] : ''))
      : DEFAULT_HOTKEYS,
    defaultProfile: Number.isInteger(c.defaultProfile) && c.defaultProfile >= 0 && c.defaultProfile <= 6 ? c.defaultProfile : 0,
    rules: (Array.isArray(c.rules) ? c.rules : [])
      .filter((r) => r && typeof r.exe === 'string' && r.exe.trim() && Number.isInteger(r.profile) && r.profile >= 1 && r.profile <= 6)
      .map((r) => ({ exe: r.exe.trim().replace(/\.exe$/i, ''), profile: r.profile, scope: !!r.scope, cross: !!r.cross })),
  }
  fs.mkdirSync(path.dirname(configFile()), { recursive: true })
  fs.writeFileSync(configFile(), JSON.stringify(clean, null, 2))
  if (app.isReady()) applyHotkeys(clean)
  applyTools(clean)
  return clean
}

/** Applique loupe, réticule et scripts ; un outil coupé dans Réglages reste inactif. */
function applyTools(cfg) {
  zoom?.configure({ ...cfg.zoom, enabled: cfg.zoom.enabled && !toolOff(cfg, 'zoom') })
  cross?.configure({ ...cfg.cross, enabled: cfg.cross.enabled && !toolOff(cfg, 'cross') })
  scripts?.setDisabled(toolOff(cfg, 'scripts'))
}

// ── Raccourcis globaux des profils (choisis dans « Jeux », Ctrl + Alt + 1 à 6 par défaut) ──

let hotkeysRegistered = []
let hotkeysFailed = []

function clearHotkeys() {
  for (const a of hotkeysRegistered) globalShortcut.unregister(a)
  hotkeysRegistered = []
}

function applyHotkeys(cfg = readConfig()) {
  clearHotkeys()
  hotkeysFailed = []
  if (!cfg.hotkeys) return
  cfg.hotkeyKeys.forEach((accel, i) => {
    const p = i + 1
    if (!accel) return
    let ok = false
    try {
      // Même chemin que le menu de la zone de notification.
      ok = !hotkeysRegistered.includes(accel) && globalShortcut.register(accel, () => requestProfile(p))
    } catch {
      ok = false // raccourci invalide
    }
    if (ok) hotkeysRegistered.push(accel)
    else hotkeysFailed.push(p)
  })
  if (hotkeysFailed.length) console.warn(`Raccourcis indisponibles (profils ${hotkeysFailed.join(', ')})`)
}

/** Le programme au premier plan est-il un jeu où l'option `flag` est cochée (section Jeux) ? */
function foregroundGameHas(flag) {
  const n = foreground.trim().replace(/\.exe$/i, '').toLowerCase()
  return !!n && readConfig().rules.some((r) => r[flag] && r.exe.toLowerCase() === n)
}
const isScopeGame = () => foregroundGameHas('scope')
const isCrossGame = () => foregroundGameHas('cross')

// ── Programme au premier plan (PowerShell, sans module natif) ──

const FOREGROUND_PS = `
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class PvFg {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
}
"@
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$last = $null
while ($true) {
  $n = ''
  try {
    $p = [uint32]0
    [void][PvFg]::GetWindowThreadProcessId([PvFg]::GetForegroundWindow(), [ref]$p)
    if ($p -ne 0) { $n = (Get-Process -Id $p -ErrorAction Stop).ProcessName }
  } catch {}
  if ($n -ne $last) { $last = $n; [Console]::Out.WriteLine($n); [Console]::Out.Flush() }
  Start-Sleep -Milliseconds 1000
}
`

const encodePs = (s) => Buffer.from(s, 'utf16le').toString('base64')
let watcher = null
let foreground = ''

function startWatcher() {
  if (process.platform !== 'win32' || watcher) return
  watcher = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encodePs(FOREGROUND_PS)], { windowsHide: true })
  let buf = ''
  watcher.stdout.on('data', (d) => {
    buf += d.toString()
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const name = buf.slice(0, i).trim()
      buf = buf.slice(i + 1)
      foreground = name
      win?.webContents.send('foreground', name)
      zoom?.refresh() // la loupe ne capture l'écran qu'en jeu (si « seulement en jeu »)
      cross?.refresh() // réticule seulement dans les jeux choisis
    }
  })
  watcher.on('exit', () => {
    watcher = null
    if (!quitting) setTimeout(startWatcher, 5000)
  })
}

function listWindows() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve([])
    const ps = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-Process | Where-Object { $_.MainWindowTitle } | Select-Object ProcessName, MainWindowTitle | ConvertTo-Json -Compress"
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 15000 }, (err, out) => {
      if (err) return resolve([])
      try {
        const v = JSON.parse(out || '[]')
        const arr = Array.isArray(v) ? v : [v]
        const seen = new Set()
        resolve(
          arr
            .map((p) => ({ name: String(p.ProcessName), title: String(p.MainWindowTitle) }))
            .filter((p) => !seen.has(p.name.toLowerCase()) && seen.add(p.name.toLowerCase()))
            .sort((a, b) => a.name.localeCompare(b.name)),
        )
      } catch {
        resolve([])
      }
    })
  })
}

// ── Alerte batterie (notification Windows sous 20 %, puis sous 10 %) ──

let scripts = null
const batteryAlerted = new Set()

function checkBattery(level, charging) {
  const t = batteryAlert(batteryAlerted, level, charging)
  if (t !== null) showBatteryAlert(level, t === 10)
}

/** Alerte selon le réglage d'Énergie : bulle à l'écran (défaut), notification Windows ou rien. */
function showBatteryAlert(level, critical) {
  const mode = readConfig().batteryAlert
  if (mode === 'off') return
  // Bulle : plus visible en jeu qu'une notification, affichée même appli ouverte.
  if (mode === 'bubble') return showOsd({ kind: 'battery', level, critical }, { force: true, ms: 5000 })
  if (!Notification.isSupported()) return
  const n = new Notification({
    title: critical ? 'Batterie de la souris très faible' : 'Batterie de la souris faible',
    body: `Plus que ${level} % sur la Feinmann F01. Pense à la mettre en charge.`,
    icon: iconPath(),
    urgency: critical ? 'critical' : 'normal',
  })
  n.on('click', showWindow)
  n.show()
}

// ── Mises à jour (depuis le dépôt local, voir update.cjs) ──

const buildInfo = readBuildInfo(__dirname)
let update = null // dernier résultat de checkUpdate
let updateNotified = null // commit distant déjà signalé
let checking = false

async function runUpdateCheck(manual) {
  if (checking) return
  checking = true
  updateTray()
  try {
    update = await checkUpdate(buildInfo)
  } finally {
    checking = false
  }
  updateTray()
  win?.webContents.send('update-state', updateState())
  if (update.error) {
    if (manual) dialog.showMessageBox({ type: 'warning', title: 'MEOW/MOUSE', message: 'Mise à jour', detail: update.error })
    return
  }
  if (!update.available) {
    if (manual) dialog.showMessageBox({ type: 'info', title: 'MEOW/MOUSE', message: `MEOW/MOUSE est à jour (${app.getVersion()}).` })
    return
  }
  if (manual) return askUpdate()
  if (updateNotified === update.remote || !Notification.isSupported()) return
  updateNotified = update.remote
  const n = new Notification({
    title: 'Mise à jour de MEOW/MOUSE disponible',
    body: `Version ${update.version ?? '?'} (${update.behind} changement${update.behind > 1 ? 's' : ''}). Clique pour installer.`,
    icon: iconPath(),
  })
  n.on('click', askUpdate)
  n.show()
}

function updateState() {
  return { available: !!update?.available, version: update?.version ?? null, behind: update?.behind ?? 0 }
}

async function askUpdate() {
  if (!update?.available) return
  const r = await dialog.showMessageBox({
    type: 'question',
    title: 'MEOW/MOUSE',
    message: `Mettre à jour vers la version ${update.version ?? '?'} ?`,
    detail:
      `${update.behind} changement${update.behind > 1 ? 's' : ''} depuis ta version (${app.getVersion()}).\n\n` +
      "Une console va récupérer le code, reconstruire l'appli (quelques minutes), puis la réinstaller et la relancer. " +
      "MEOW/MOUSE se fermera juste avant l'installation.",
    buttons: ['Mettre à jour', 'Plus tard'],
    defaultId: 0,
    cancelId: 1,
  })
  if (r.response !== 0) return
  try {
    startUpdate(buildInfo, process.execPath)
  } catch (e) {
    dialog.showMessageBox({ type: 'error', title: 'MEOW/MOUSE', message: 'Mise à jour impossible', detail: e.message })
  }
}

// ── Affichage à l'écran : palier DPI et profil, en bas de l'écran ──

let osd = null
let osdTimer = null

/**
 * Changement de profil demandé hors de la fenêtre (raccourci, zone de
 * notification) : la bulle s'affiche tout de suite, sans attendre que la
 * souris confirme (plusieurs secondes avec la relecture des réglages).
 */
function requestProfile(p) {
  if (status.profile) showOsd({ kind: 'profile', profile: p, name: profileName(p) })
  win?.webContents.send('tray-profile', p)
}

let lastOsd = { key: '', at: 0 }

/**
 * `force` : alerte batterie, affichée même appli au premier plan et même si
 * les bulles DPI/profil sont désactivées (elle a son propre réglage) ; `ms` : durée.
 */
function showOsd(payload, { force = false, ms = 1800 } = {}) {
  if (!force && !readConfig().osd) return
  // Même bulle déjà affichée à l'instant (demande, puis confirmation par la souris) : on ne la relance pas.
  const key =
    payload.kind === 'profile' ? `profil:${payload.profile}`
    : payload.kind === 'battery' ? `batterie:${payload.level}`
    : payload.kind === 'script' ? `script:${payload.name}:${payload.on}:${Date.now()}` // chaque changement se voit
    : `dpi:${payload.stage}:${payload.dpi}`
  const now = Date.now()
  if (key === lastOsd.key && now - lastOsd.at < 5000) return
  lastOsd = { key, at: now }
  // Inutile quand on regarde déjà l'appli.
  if (!force && win && win.isVisible() && win.isFocused()) return
  if (!osd || osd.isDestroyed()) {
    osd = new BrowserWindow({
      ...OSD_SIZE,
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
    osd.setAlwaysOnTop(true, 'screen-saver')
    osd.setIgnoreMouseEvents(true)
    osd.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(OSD_HTML))
  }
  // Écran où se trouve le curseur, centré en bas au-dessus de la barre des tâches.
  const { workArea: a } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  osd.setBounds({ ...OSD_SIZE, x: Math.round(a.x + (a.width - OSD_SIZE.width) / 2), y: Math.round(a.y + a.height - OSD_SIZE.height - 64) })
  const run = () => osd?.webContents.executeJavaScript(`show(${JSON.stringify({ ...payload, ms })})`).catch(() => {})
  if (osd.webContents.isLoading()) osd.webContents.once('did-finish-load', run)
  else run()
  osd.showInactive()
  clearTimeout(osdTimer)
  osdTimer = setTimeout(() => osd?.hide(), ms)
}

// ── Fenêtre et zone de notification ──

function iconPath() {
  return path.join(__dirname, 'icon.png')
}

function showWindow() {
  if (!win) return createWindow(true)
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

function createWindow(show) {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 640,
    show,
    title: 'MEOW/MOUSE',
    icon: iconPath(),
    backgroundColor: '#F4F4F1',
    autoHideMenuBar: true,
    // Pas de barre de titre Windows : boutons dessinés par l'interface.
    frame: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // La fenêtre cachée doit continuer à changer de profil.
      backgroundThrottling: false,
    },
  })
  win.removeMenu()
  win.loadURL('app://pulsar-vak/index.html')
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('app://')) {
      e.preventDefault()
      if (/^https:\/\//.test(url)) shell.openExternal(url)
    }
  })
  win.on('close', (e) => {
    if (!quitting) {
      e.preventDefault()
      win.hide()
    }
  })
  win.on('closed', () => (win = null))
  win.on('maximize', () => win?.webContents.send('win-maximized', true))
  win.on('unmaximize', () => win?.webContents.send('win-maximized', false))
}

const profileName = (p) => status.names?.[p] || `Profil ${p}`

function updateTray() {
  if (!tray) return
  const cfg = readConfig()
  const bat = status.battery == null ? '' : ` · ${status.battery} %${status.charging ? ' (en charge)' : status.remaining ? ` (~${status.remaining})` : ''}`
  tray.setToolTip(`MEOW/MOUSE${status.profile ? ` · ${profileName(status.profile)}` : ''}${bat}`)
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Ouvrir MEOW/MOUSE', click: showWindow },
      { type: 'separator' },
      ...[1, 2, 3, 4, 5, 6].map((p) => ({
        label: profileName(p),
        type: 'radio',
        checked: status.profile === p,
        enabled: !!status.profile,
        click: () => requestProfile(p),
      })),
      { type: 'separator' },
      {
        label: 'Profils automatiques selon le jeu',
        type: 'checkbox',
        checked: cfg.enabled,
        click: (item) => {
          const c = writeConfig({ ...readConfig(), enabled: item.checked })
          win?.webContents.send('config', c)
        },
      },
      {
        label: 'Lancer au démarrage de Windows',
        type: 'checkbox',
        checked: autoStartEnabled(),
        click: (item) => setAutoStart(item.checked),
      },
      {
        label: 'Raccourcis des profils',
        type: 'checkbox',
        checked: cfg.hotkeys,
        click: (item) => {
          const c = writeConfig({ ...readConfig(), hotkeys: item.checked })
          win?.webContents.send('config', c)
        },
      },
      {
        label: 'Afficher le DPI et le profil à l\'écran',
        type: 'checkbox',
        checked: cfg.osd,
        click: (item) => {
          const c = writeConfig({ ...readConfig(), osd: item.checked })
          win?.webContents.send('config', c)
        },
      },
      { type: 'separator' },
      update?.available
        ? { label: `Mettre à jour vers ${update.version ?? 'la dernière version'}…`, click: askUpdate }
        : {
            label: checking ? 'Recherche de mise à jour…' : 'Rechercher une mise à jour',
            enabled: !checking && app.isPackaged,
            click: () => runUpdateCheck(true),
          },
      { label: `Version ${app.getVersion()}`, enabled: false },
      { type: 'separator' },
      { label: 'Quitter', click: () => { quitting = true; app.quit() } },
    ]),
  )
}

// Windows ne retrouve l'entrée de démarrage que avec le même exécutable ET les mêmes arguments.
const LOGIN_ITEM = { path: process.execPath, args: [HIDDEN_ARG] }

function autoStartEnabled() {
  const s = app.getLoginItemSettings(LOGIN_ITEM)
  // Désactivée dans le Gestionnaire des tâches (onglet Démarrage) : considérée comme non active.
  return s.openAtLogin && s.executableWillLaunchAtLogin !== false
}

function setAutoStart(on) {
  // enabled : réactive aussi l'entrée si elle a été coupée dans le Gestionnaire des tâches.
  app.setLoginItemSettings({ ...LOGIN_ITEM, openAtLogin: on, enabled: on })
  updateTray()
}

// ── WebHID : autoriser les souris Pulsar sans sélecteur ──

function setupHid() {
  const ses = session.defaultSession
  const allowed = (d) => d && VENDOR_IDS.includes(d.vendorId)
  ses.on('select-hid-device', (event, details, callback) => {
    event.preventDefault()
    const d = details.deviceList.find(allowed)
    callback(d ? d.deviceId : '')
  })
  ses.setPermissionCheckHandler((_wc, permission) => permission === 'hid')
  ses.setDevicePermissionHandler((details) => details.deviceType === 'hid' && allowed(details.device))
}

app.on('second-instance', showWindow)

app.setAppUserModelId('fr.vakzos.pulsarvak')

app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '') || 'index.html'
    // Images de réticule importées (MEOW/CROSS), rangées dans les données de l'appli.
    const userCross = rel.startsWith('user-cross/') ? crossImages.filePath(rel.slice('user-cross/'.length)) : undefined
    if (userCross === null) return new Response('interdit', { status: 403 })
    const file = userCross || path.normalize(path.join(DIST, rel))
    if (!userCross && !file.startsWith(DIST)) return new Response('interdit', { status: 403 })
    // Page « isolée » (COOP/COEP) : horodatages des événements à 5 µs au lieu de 0,1 ms,
    // nécessaire pour mesurer une souris 8 kHz (MEOW/TEST). Tout est servi par app://, même origine.
    return net.fetch(pathToFileURL(file).toString()).then((res) => {
      const headers = new Headers(res.headers)
      headers.set('Cross-Origin-Opener-Policy', 'same-origin')
      headers.set('Cross-Origin-Embedder-Policy', 'require-corp')
      return new Response(res.body, { status: res.status, headers })
    })
  })
  setupHid()

  ipcMain.handle('config:get', () => readConfig())
  ipcMain.handle('config:set', (_e, c) => {
    const clean = writeConfig(c)
    updateTray()
    return clean
  })
  ipcMain.handle('windows:list', () => listWindows())
  ipcMain.handle('foreground:get', () => foreground)
  ipcMain.handle('autostart:get', () => autoStartEnabled())
  ipcMain.handle('autostart:set', (_e, on) => setAutoStart(!!on))
  ipcMain.handle('firmware:info', async () => ({ dongle: await dongleVersion(), fusion2: await findFusion2() }))
  ipcMain.handle('firmware:openFusion2', async () => {
    const f = await findFusion2()
    if (!f) return false
    await shell.openPath(f.exe)
    return true
  })
  ipcMain.on('win:minimize', () => win?.minimize())
  ipcMain.on('win:maximize', () => (win?.isMaximized() ? win.unmaximize() : win?.maximize()))
  ipcMain.on('win:close', () => win?.close()) // cache dans la zone de notification
  ipcMain.handle('win:isMaximized', () => !!win?.isMaximized())
  ipcMain.on('osd', (_e, p) => showOsd(p))
  ipcMain.handle('hotkeys:failed', () => hotkeysFailed)
  // Bouton « Essayer » d'Énergie : alerte avec la batterie actuelle, sans attendre 20 %.
  ipcMain.on('battery:test', () => {
    lastOsd = { key: '', at: 0 }
    showBatteryAlert(status.battery ?? 18, (status.battery ?? 18) < 10)
  })
  // Pendant la saisie d'un raccourci dans l'appli : ne pas changer de profil.
  ipcMain.on('hotkeys:pause', (_e, on) => {
    if (on) clearHotkeys()
    else applyHotkeys()
    scripts?.pauseKeys(on) // raccourcis des scripts aussi
  })
  ipcMain.handle('update:get', () => updateState())
  ipcMain.on('update:install', () => (update?.available ? askUpdate() : runUpdateCheck(true)))
  scripts = new ScriptHost({
    dir: path.join(app.getPath('userData'), 'scripts'),
    send: (channel, payload) => win?.webContents.send(channel, payload),
    onDpi: (index) => win?.webContents.send('script-dpi', index),
    onButton: (button, down) => zoom?.onButton(button, down),
    onHelperReady: () => zoom?.sendNative(),
    onZoom: (on) => zoom?.onNativeShown(on),
    onSwitch: (info) => showOsd({ kind: 'script', name: info.name, on: info.on }),
  })
  zoom = new ZoomOverlay({
    isGame: isScopeGame,
    extraWindows: () => [cross?.hwnd()].filter(Boolean),
    onShown: () => cross?.raise(),
    helper: { keep: (on) => scripts.keepHelper(on), send: (l) => scripts.helperSend(l), ready: () => scripts.helperReady },
    log: (m) => console.warn(m),
  })
  ipcMain.on('zoom:test', () => zoom.test())
  cross = new CrossOverlay({ isGame: isCrossGame, onWindow: () => zoom?.sendExclusions() })
  applyTools(readConfig())
  ipcMain.on('cross:test', () => cross.test())
  const tryIpc = (fn) => async (...a) => {
    try {
      return { ok: true, value: await fn(...a) }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }
  ipcMain.handle('cross:images', tryIpc(() => crossImages.list()))
  ipcMain.handle('cross:importFile', tryIpc((e) => crossImages.importFile(BrowserWindow.fromWebContents(e.sender))))
  ipcMain.handle('cross:workshop', tryIpc((_e, url) => crossImages.fromWorkshop(url)))
  ipcMain.handle('cross:replaceImage', tryIpc((_e, file, bytes) => {
    if (!(bytes instanceof Uint8Array)) throw new Error('Données invalides.')
    return crossImages.replace(String(file), Buffer.from(bytes))
  }))
  ipcMain.handle('cross:removeImage', tryIpc((_e, file) => crossImages.remove(String(file))))
  ipcMain.handle('scripts:get', () => scripts.getAll())
  ipcMain.handle('scripts:saveProfile', (_e, p, cfg) => scripts.saveProfile(p, cfg))
  ipcMain.handle('scripts:setKeys', (_e, keys) => scripts.setKeys(keys))
  ipcMain.handle('scripts:activate', (_e, p, id) => scripts.activate(p, id))
  scripts.registerKeys()
  ipcMain.handle('scripts:restart', () => scripts.restart())
  ipcMain.handle('scripts:clear', () => scripts.clearLog())
  ipcMain.on('scripts:macros', (_e, list) => scripts.setMacros(list))

  ipcMain.on('status', (_e, s) => {
    status = { ...status, ...s }
    updateTray()
    checkBattery(status.battery, status.charging)
    if (status.profile) scripts.setProfile(status.profile)
  })

  // Renommage : l'entrée de démarrage de Windows pointait vers Pulsar-Vak.exe (même dossier).
  if (app.getLoginItemSettings({ ...LOGIN_ITEM, path: path.join(path.dirname(process.execPath), 'Pulsar-Vak.exe') }).openAtLogin) setAutoStart(true)

  const hidden = process.argv.includes(HIDDEN_ARG)
  createWindow(!hidden)
  tray = new Tray(nativeImage.createFromPath(iconPath()).resize({ width: 16, height: 16 }))
  tray.on('click', showWindow)
  updateTray()
  startWatcher()
  // Filet de sécurité : remet les boutons d'usine même sans pouvoir cliquer.
  const EMERGENCY = 'CommandOrControl+Alt+Shift+R'
  if (!globalShortcut.register(EMERGENCY, () => {
    showWindow()
    win?.webContents.send('emergency-reset')
    if (Notification.isSupported()) new Notification({ title: 'MEOW/MOUSE', body: "Remise des boutons d'usine en cours…", icon: iconPath() }).show()
  })) console.warn(`Raccourci ${EMERGENCY} déjà pris par une autre application`)
  applyHotkeys()

  // Vérification automatique : 20 s après le lancement, puis toutes les 6 h.
  if (app.isPackaged && buildInfo?.commit) {
    setTimeout(() => runUpdateCheck(false), 20_000)
    setInterval(() => runUpdateCheck(false), 6 * 3600_000)
  }
})

app.on('before-quit', () => {
  quitting = true
  globalShortcut.unregisterAll()
  watcher?.kill()
  scripts?.dispose()
  zoom?.dispose()
  cross?.dispose()
  osd?.destroy()
})
app.on('window-all-closed', () => {
  // Rien : l'appli reste dans la zone de notification.
})
