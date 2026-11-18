import type { CrossConfig } from './crosshair'
import type { MacroEvent } from './fusion/macro'

// Fonctions de l'application de bureau (Electron, electron/preload.cjs).
// Absentes dans le navigateur : `desktop` vaut alors undefined.

export interface GameRule {
  /** Nom du programme, sans « .exe » (ex. « League of Legends »). */
  exe: string
  profile: number
  /** MEOW/SCOPE utilisable dans ce jeu. */
  scope?: boolean
  /** Réticule MEOW/CROSS affiché dans ce jeu. */
  cross?: boolean
}

/** Outils qu'on peut couper dans Réglages (identifiants des sections). */
export const TOOLS = ['scripts', 'zoom', 'cross', 'tester'] as const
export type ToolId = (typeof TOOLS)[number]
export const toolOff = (c: Pick<AutoConfig, 'toolsOff'> | null | undefined, t: string) => !!c?.toolsOff?.includes(t as ToolId)

export interface AutoConfig {
  /** Outils coupés dans Réglages : cachés dans l'appli et inactifs. */
  toolsOff?: ToolId[]
  enabled: boolean
  /** Profil hors jeu (0 = ne rien changer). */
  defaultProfile: number
  rules: GameRule[]
  /** Bulle à l'écran au changement de palier DPI ou de profil. */
  osd?: boolean
  /** Loupe à l'écran (type Scope X). */
  zoom?: ZoomConfig
  /** Réticule à l'écran MEOW/CROSS. */
  cross?: Partial<CrossConfig>
  /** Alerte batterie faible (sous 20 %, puis 10 %) : bulle à l'écran, notification Windows ou rien. */
  batteryAlert?: 'bubble' | 'notification' | 'off'
  /** Raccourcis globaux pour changer de profil. */
  hotkeys?: boolean
  /** Raccourci de chaque profil (format Electron, '' = aucun). */
  hotkeyKeys?: string[]
}

export interface CrossImage {
  file: string
  name: string
  /** « workshop:<id> » pour un objet du Workshop, '' pour un fichier. */
  source: string
}

export type IpcResult<T> = { ok: true; value: T } | { ok: false; error: string }

export interface ZoomConfig {
  enabled: boolean
  /** Bouton de la souris qui déclenche la loupe, ou « key » (raccourci clavier). */
  trigger: 'R' | 'M' | 'X1' | 'X2' | 'key'
  /** Maintenir le bouton, ou un appui pour ouvrir et un pour fermer. */
  mode: 'hold' | 'toggle'
  /** Raccourci (format Electron) si trigger = « key ». */
  key: string
  factor: number
  /** Diamètre (ou côté) en pixels. */
  size: number
  shape: 'circle' | 'square'
  border: boolean
  fps: 30 | 60 | 120 | 144 | 165
  /** Seulement quand un jeu de la liste (section Jeux) est au premier plan. */
  onlyGames: boolean
  /** « native » : loupe de Windows (faible latence) ; « capture » : capture de l'écran (secours). */
  engine: 'native' | 'capture'
  /** Molette pendant la loupe : change le grossissement (moteur Windows). */
  wheel: boolean
}

export const ZOOM_DEFAULT: ZoomConfig = {
  enabled: false, trigger: 'R', mode: 'hold', key: '', factor: 2, size: 320, shape: 'circle', border: true, fps: 60, onlyGames: true, engine: 'native', wheel: true,
}

export type OsdPayload =
  | { kind: 'dpi'; dpi: number; stage: number; count: number; color: string | null }
  | { kind: 'profile'; profile: number; name: string }
  | { kind: 'battery'; level: number; critical: boolean }

export interface UpdateState {
  available: boolean
  version: string | null
  behind: number
}

export interface OpenWindow {
  name: string
  title: string
}

export type ScriptButton = 'R' | 'M' | 'X1' | 'X2'

/** Un script de MEOW/SCRIPT (plusieurs par profil, un seul actif). */
export interface ScriptItem {
  id: string
  name: string
  /** Boutons dont le clic d'origine est bloqué (le script les reçoit quand même). */
  block: ScriptButton[]
  /** Raccourci global qui rend ce script actif ('' = aucun). */
  key: string
  code: string
}

export interface ProfileScripts {
  /** MEOW/SCRIPT actif sur ce profil. */
  enabled: boolean
  /** Script lancé quand le profil est actif. */
  active: string | null
  scripts: ScriptItem[]
}

/** Raccourcis globaux : script suivant, activer / désactiver les scripts du profil en cours. */
export interface ScriptKeys {
  cycle: string
  toggle: string
}

export interface ScriptStatus {
  profile: number
  running: boolean
  error: string | null
  scriptId?: string | null
  scriptName?: string
}

export interface ScriptLogLine {
  t: number
  kind: 'out' | 'info' | 'warn' | 'error' | 'clear'
  text: string
}

export interface ScriptsApi {
  get(): Promise<{
    profiles: Record<number, ProfileScripts>
    keys: ScriptKeys
    keysFailed: string[]
    status: ScriptStatus
    log: ScriptLogLine[]
    windows: boolean
  }>
  saveProfile(profile: number, cfg: ProfileScripts): Promise<ProfileScripts>
  setKeys(keys: ScriptKeys): Promise<ScriptKeys>
  activate(profile: number, id: string): Promise<void>
  /** Script changé ou (dés)activé par raccourci (sans le code). */
  onLibrary(cb: (l: { profiles: Record<number, Omit<ProfileScripts, 'scripts'> & { scripts: Omit<ScriptItem, 'code'>[] }>; keysFailed: string[] }) => void): () => void
  restart(): Promise<void>
  clear(): Promise<void>
  /** Macros de la souris, jouables par PlayMacro("nom"). */
  setMacros(list: { name: string; events: MacroEvent[] }[]): void
  onLog(cb: (l: ScriptLogLine) => void): () => void
  onStatus(cb: (s: ScriptStatus) => void): () => void
  onDpi(cb: (index: number) => void): () => void
}

export interface WindowApi {
  minimize(): void
  toggleMaximize(): void
  /** Ferme la fenêtre : l'appli reste dans la zone de notification. */
  close(): void
  isMaximized(): Promise<boolean>
  onMaximized(cb: (max: boolean) => void): () => void
}

export interface FirmwareInfo {
  /** Version du firmware du dongle (descripteur USB), null si introuvable. */
  dongle: { rev: string; version: string | null } | null
  fusion2: { name: string; version: string | null; exe: string } | null
}

export interface DesktopApi {
  firmware: { info(): Promise<FirmwareInfo>; openFusion2(): Promise<boolean> }
  window: WindowApi
  scripts: ScriptsApi
  getConfig(): Promise<AutoConfig>
  setConfig(c: AutoConfig): Promise<AutoConfig>
  listWindows(): Promise<OpenWindow[]>
  getForeground(): Promise<string>
  getAutoStart(): Promise<boolean>
  setAutoStart(on: boolean): Promise<void>
  setStatus(s: { profile?: number; battery?: number | null; charging?: boolean; remaining?: string | null; names?: Record<number, string> }): void
  onForeground(cb: (exe: string) => void): () => void
  onTrayProfile(cb: (profile: number) => void): () => void
  onConfig(cb: (c: AutoConfig) => void): () => void
  /** Ctrl + Alt + Maj + R : remise d'usine d'urgence des boutons. */
  onEmergencyReset(cb: () => void): () => void
  osd(p: OsdPayload): void
  /** Montre l'alerte batterie telle qu'elle apparaîtra (bouton « Essayer »). */
  testBatteryAlert(): void
  /** Affiche la loupe 4 s (bouton « Essayer »). */
  testZoom(): void
  /** Affiche le réticule 4 s (bouton « Essayer »). */
  testCross(): void
  /** Bibliothèque d'images de réticule (fichiers et Workshop Steam de Crosshair X). */
  crossImages: {
    list(): Promise<IpcResult<CrossImage[]>>
    importFile(): Promise<IpcResult<CrossImage | null>>
    fromWorkshop(url: string): Promise<IpcResult<CrossImage>>
    /** Remplace une image par sa version retouchée (PNG) ; renvoie son nouveau nom. */
    replace(file: string, png: Uint8Array): Promise<IpcResult<CrossImage>>
    remove(file: string): Promise<IpcResult<void>>
  }
  /** Profils dont le raccourci est déjà pris par une autre application. */
  hotkeysFailed(): Promise<number[]>
  /** Suspend les raccourcis pendant qu'on en saisit un nouveau. */
  pauseHotkeys(on: boolean): void
  update: { get(): Promise<UpdateState>; install(): void; onChange(cb: (s: UpdateState) => void): () => void }
}

export const desktop: DesktopApi | undefined = (globalThis as { pulsarDesktop?: DesktopApi }).pulsarDesktop

/** Programmes à ignorer : l'appli elle-même et le bureau Windows (garder le profil en cours). */
const IGNORED = new Set(['', 'meow-mouse', 'pulsar-vak', 'electron', 'explorer', 'shellexperiencehost', 'searchhost', 'startmenuexperiencehost', 'lockapp'])

const norm = (exe: string) => exe.trim().replace(/\.exe$/i, '').toLowerCase()

/**
 * Profil à activer quand `exe` passe au premier plan, ou null pour ne rien
 * changer (mode désactivé, programme ignoré, pas de profil par défaut).
 */
export function profileFor(config: AutoConfig, exe: string): number | null {
  if (!config.enabled) return null
  const n = norm(exe)
  if (IGNORED.has(n)) return null
  const rule = config.rules.find((r) => norm(r.exe) === n)
  if (rule) return rule.profile
  return config.defaultProfile >= 1 && config.defaultProfile <= 6 ? config.defaultProfile : null
}
