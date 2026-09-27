import type { FeinmannF01, FusionSnapshot } from './device'
import { BUTTONS, LED_EFFECTS, LIMITS, LOCKED_BUTTON, POLLING_TO_BYTE, buttonTitle, describe, isValidBinding, type Binding } from './protocol'

// Sauvegarde des réglages d'un profil dans un fichier JSON, et restauration
// avec aperçu des différences (réglages, LED, couleurs et boutons).

export const BACKUP_FORMAT = 'pulsar-vak/f01-profil'
export const BACKUP_VERSION = 1

export interface BackupSettings {
  pollingHz: number
  dpi: { active: number; stages: number[] }
  lodMm: number
  debounceMs: number
  motionSync: boolean
  angleSnap: boolean
  ripple: boolean
  powerSavingSeconds: number
  lowPowerThreshold: number
}

export interface Backup {
  format: typeof BACKUP_FORMAT
  version: number
  app: string
  date: string
  device: string
  profile: number
  settings: BackupSettings
  /** LED, couleurs et boutons. */
  extra?: {
    colors: (string | null)[]
    led: FusionSnapshot['led']
    buttons: { id: number; label: string; raw: Binding }[]
  }
}

export function toBackup(s: FusionSnapshot, app: string, date = new Date()): Backup {
  if (s.pollingHz === null) throw new Error('Polling non lu : sauvegarde impossible')
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    app,
    date: date.toISOString(),
    device: 'Feinmann F01',
    profile: s.activeProfile,
    settings: {
      pollingHz: s.pollingHz,
      dpi: { active: s.dpi.active, stages: s.dpi.stages.map((d) => d.x) },
      lodMm: s.lodMm,
      debounceMs: s.debounceMs,
      motionSync: s.motionSync,
      angleSnap: s.angleSnap,
      ripple: s.ripple,
      powerSavingSeconds: s.powerSavingSeconds,
      lowPowerThreshold: s.lowPowerThreshold,
    },
    extra: {
      colors: s.dpi.stages.map((d) => d.color),
      led: s.led,
      buttons: s.buttons.map((b) => ({ id: b.id, label: b.label, raw: b.raw })),
    },
  }
}

export class BackupError extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function int(v: unknown, label: string, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max)
    throw new BackupError(`${label} invalide : ${JSON.stringify(v)} (attendu : entier de ${min} à ${max})`)
  return v
}

function bool(v: unknown, label: string): boolean {
  if (typeof v !== 'boolean') throw new BackupError(`${label} invalide : ${JSON.stringify(v)}`)
  return v
}

/** Lit et valide un fichier de sauvegarde. Refuse tout ce qui sort des plages connues. */
export function parseBackup(text: string): Backup {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new BackupError("Ce fichier n'est pas du JSON valide")
  }
  if (!isObj(data) || data.format !== BACKUP_FORMAT)
    throw new BackupError("Ce fichier n'est pas une sauvegarde PULSAR/VAK (champ « format » absent ou différent)")
  if (data.version !== BACKUP_VERSION) throw new BackupError(`Version de sauvegarde non gérée : ${JSON.stringify(data.version)}`)
  const s = data.settings
  if (!isObj(s)) throw new BackupError('Section « settings » absente')

  const pollingHz = s.pollingHz
  if (typeof pollingHz !== 'number' || POLLING_TO_BYTE[pollingHz] === undefined)
    throw new BackupError(`Polling invalide : ${JSON.stringify(pollingHz)}`)

  if (!isObj(s.dpi) || !Array.isArray(s.dpi.stages)) throw new BackupError('Section « dpi » invalide')
  const stages = s.dpi.stages.map((d, i) => {
    const v = int(d, `DPI du palier ${i + 1}`, LIMITS.dpi.min, LIMITS.dpi.max)
    if (v % LIMITS.dpi.step) throw new BackupError(`DPI du palier ${i + 1} : ${v} n'est pas un multiple de ${LIMITS.dpi.step}`)
    return v
  })
  int(stages.length, 'Nombre de paliers', LIMITS.stages.min, LIMITS.stages.max)
  const active = int(s.dpi.active, 'Palier actif', 1, stages.length)

  const lodRaw = typeof s.lodMm === 'number' ? Math.round(s.lodMm * 10) : NaN
  int(lodRaw, 'LOD (dixièmes de mm)', LIMITS.lod.min * 10, LIMITS.lod.max * 10)

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    app: String(data.app ?? ''),
    date: String(data.date ?? ''),
    device: String(data.device ?? ''),
    profile: typeof data.profile === 'number' ? data.profile : 0,
    settings: {
      pollingHz,
      dpi: { active, stages },
      lodMm: lodRaw / 10,
      debounceMs: int(s.debounceMs, 'Debounce', LIMITS.debounce.min, LIMITS.debounce.max),
      motionSync: bool(s.motionSync, 'Motion Sync'),
      angleSnap: bool(s.angleSnap, 'Angle snapping'),
      ripple: bool(s.ripple, 'Ripple'),
      powerSavingSeconds: int(s.powerSavingSeconds, 'Veille', LIMITS.powerSaving.min, LIMITS.powerSaving.max),
      lowPowerThreshold: int(s.lowPowerThreshold, 'Mode économie', LIMITS.lowPower.min, LIMITS.lowPower.max),
    },
    extra: parseExtra(data.extra),
  }
}

const EFFECT_BY_NAME: Record<string, number> = Object.fromEntries(Object.entries(LED_EFFECTS).map(([k, v]) => [v, Number(k)]))

function parseExtra(extra: unknown): Backup['extra'] {
  if (extra === undefined) return undefined
  if (!isObj(extra)) throw new BackupError('Section « extra » invalide')
  const colors = Array.isArray(extra.colors) ? extra.colors : []
  colors.forEach((c, i) => {
    if (c !== null && (typeof c !== 'string' || !/^#[0-9a-f]{6}$/i.test(c)))
      throw new BackupError(`Couleur du palier ${i + 1} invalide : ${JSON.stringify(c)}`)
  })
  let led: FusionSnapshot['led'] | undefined
  if (isObj(extra.led)) {
    const l = extra.led
    // Les sauvegardes v0.4 n'ont que le nom de l'effet.
    const effectCode = typeof l.effectCode === 'number' ? l.effectCode : EFFECT_BY_NAME[String(l.effect)]
    led = {
      effect: String(l.effect ?? ''),
      effectCode: int(effectCode, 'Effet LED', 0, 2),
      brightness: int(l.brightness, 'Luminosité LED', LIMITS.brightness.min, LIMITS.brightness.max),
      breatheSpeed: int(l.breatheSpeed, 'Vitesse de respiration', LIMITS.breatheSpeed.min, LIMITS.breatheSpeed.max),
    }
  }
  const buttons = (Array.isArray(extra.buttons) ? extra.buttons : []).map((b, i) => {
    if (!isObj(b) || typeof b.id !== 'number' || !Array.isArray(b.raw) || b.raw.length !== 3)
      throw new BackupError(`Bouton n° ${i + 1} invalide dans la sauvegarde`)
    const raw = b.raw as Binding
    if (!isValidBinding(raw)) throw new BackupError(`Affectation non reconnue pour le bouton ${b.id} : ${raw.join(':')}`)
    return { id: b.id, label: String(b.label ?? ''), raw }
  })
  return {
    colors: colors as (string | null)[],
    led: led as FusionSnapshot['led'],
    buttons,
  }
}

export interface Change {
  label: string
  from: string
  to: string
  apply: (mouse: FeinmannF01, profile: number) => Promise<unknown>
  update: (s: FusionSnapshot) => FusionSnapshot
}

const onOff = (v: boolean) => (v ? 'activé' : 'désactivé')

/** Liste des écritures nécessaires pour passer de l'état actuel à la sauvegarde. */
export function diffBackup(cur: FusionSnapshot, b: Backup): Change[] {
  const t = b.settings
  const changes: Change[] = []
  if (cur.pollingHz !== t.pollingHz)
    changes.push({
      label: 'Polling', from: `${cur.pollingHz} Hz`, to: `${t.pollingHz} Hz`,
      apply: (m) => m.setPolling(t.pollingHz), update: (s) => ({ ...s, pollingHz: t.pollingHz }),
    })
  const curDpis = cur.dpi.stages.map((d) => d.x)
  const dpisChanged = curDpis.length !== t.dpi.stages.length || curDpis.some((d, i) => d !== t.dpi.stages[i])
  if (dpisChanged || cur.dpi.active !== t.dpi.active)
    changes.push({
      label: 'Paliers DPI',
      from: `${curDpis.join(' / ')} (actif n° ${cur.dpi.active})`,
      to: `${t.dpi.stages.join(' / ')} (actif n° ${t.dpi.active})`,
      apply: (m, p) => (dpisChanged ? m.setDpiStages(t.dpi.stages, t.dpi.active, p) : m.setActiveStage(t.dpi.active, p)),
      update: (s) => ({
        ...s,
        dpi: {
          active: t.dpi.active,
          count: t.dpi.stages.length,
          stages: t.dpi.stages.map((x, i) => ({ x, y: x, color: s.dpi.stages[i]?.color ?? null })),
        },
      }),
    })
  if (Math.round(cur.lodMm * 10) !== Math.round(t.lodMm * 10))
    changes.push({
      label: 'LOD', from: `${cur.lodMm} mm`, to: `${t.lodMm} mm`,
      apply: (m, p) => m.setLod(t.lodMm, p), update: (s) => ({ ...s, lodMm: t.lodMm }),
    })
  if (cur.debounceMs !== t.debounceMs)
    changes.push({
      label: 'Debounce', from: `${cur.debounceMs} ms`, to: `${t.debounceMs} ms`,
      apply: (m) => m.setDebounce(t.debounceMs), update: (s) => ({ ...s, debounceMs: t.debounceMs }),
    })
  const toggles = [
    ['Motion Sync', 'motionSync', 'setMotionSync'],
    ['Angle snapping', 'angleSnap', 'setAngleSnap'],
    ['Ripple control', 'ripple', 'setRipple'],
  ] as const
  for (const [label, key, setter] of toggles)
    if (cur[key] !== t[key])
      changes.push({
        label, from: onOff(cur[key]), to: onOff(t[key]),
        apply: (m) => m[setter](t[key]), update: (s) => ({ ...s, [key]: t[key] }),
      })
  if (cur.powerSavingSeconds !== t.powerSavingSeconds)
    changes.push({
      label: 'Veille', from: `${cur.powerSavingSeconds} s`, to: `${t.powerSavingSeconds} s`,
      apply: (m) => m.setPowerSaving(t.powerSavingSeconds), update: (s) => ({ ...s, powerSavingSeconds: t.powerSavingSeconds }),
    })
  if (cur.lowPowerThreshold !== t.lowPowerThreshold)
    changes.push({
      label: 'Mode économie', from: `${cur.lowPowerThreshold} %`, to: `${t.lowPowerThreshold} %`,
      apply: (m) => m.setLowPowerThreshold(t.lowPowerThreshold), update: (s) => ({ ...s, lowPowerThreshold: t.lowPowerThreshold }),
    })

  // Couleurs : après la table DPI, pour les paliers qui existent dans la sauvegarde.
  const colors = b.extra?.colors ?? []
  t.dpi.stages.forEach((_, i) => {
    const want = colors[i]?.toLowerCase()
    const have = cur.dpi.stages[i]?.color ?? null
    if (want && want !== have)
      changes.push({
        label: `Couleur du palier ${i + 1}`, from: have ?? '—', to: want,
        apply: (m, p) => m.setStageColor(i + 1, want, p),
        update: (s) => ({
          ...s,
          dpi: { ...s.dpi, stages: s.dpi.stages.map((st, j) => (j === i ? { ...st, color: want } : st)) },
        }),
      })
  })

  const led = b.extra?.led
  if (led) {
    if (cur.led.brightness !== led.brightness)
      changes.push({
        label: 'Luminosité LED', from: String(cur.led.brightness), to: String(led.brightness),
        apply: (m, p) => m.setBrightness(led.brightness, p),
        update: (s) => ({ ...s, led: { ...s.led, brightness: led.brightness } }),
      })
    if (cur.led.effectCode !== led.effectCode || cur.led.breatheSpeed !== led.breatheSpeed)
      changes.push({
        label: 'Effet LED',
        from: `${cur.led.effect}, vitesse ${cur.led.breatheSpeed}`,
        to: `${LED_EFFECTS[led.effectCode]}, vitesse ${led.breatheSpeed}`,
        apply: (m, p) => m.setLed({ effectCode: led.effectCode, breatheSpeed: led.breatheSpeed }, p),
        update: (s) => ({
          ...s,
          led: { ...s.led, effectCode: led.effectCode, effect: LED_EFFECTS[led.effectCode], breatheSpeed: led.breatheSpeed },
        }),
      })
  }

  // Boutons (le clic gauche verrouillé n'est jamais modifié).
  for (const saved of b.extra?.buttons ?? []) {
    if (saved.id === LOCKED_BUTTON) continue
    const known = BUTTONS.find((x) => x.id === saved.id)
    const current = cur.buttons.find((x) => x.id === saved.id)
    if (!known || !current || current.raw.join(':') === saved.raw.join(':')) continue
    const to = describe(saved.raw)
    changes.push({
      label: buttonTitle(known.label), from: current.binding, to,
      apply: (m, p) => m.setButton(saved.id, saved.raw, p),
      update: (s) => ({
        ...s,
        buttons: s.buttons.map((x) => (x.id === saved.id ? { ...x, raw: [...saved.raw] as Binding, binding: to } : x)),
      }),
    })
  }
  return changes
}

export function backupFileName(b: Backup): string {
  return `pulsar-f01-profil${b.profile}-${b.date.slice(0, 19).replace(/[:T]/g, '-')}.json`
}

/**
 * Copie les réglages d'un profil vers un autre : active le profil cible,
 * écrit ce qui diffère (avec vérification), puis relit tout. La souris reste
 * sur le profil cible.
 */
export async function copyProfile(
  mouse: FeinmannF01,
  source: FusionSnapshot,
  target: number,
  onStep: (label: string, index: number, total: number) => void = () => {},
): Promise<{ snapshot: FusionSnapshot; applied: number }> {
  if (source.activeProfile === target) throw new BackupError('Profil source et cible identiques')
  const backup = toBackup(source, 'copie de profil')
  onStep(`Passage au profil ${target}`, 0, 1)
  await mouse.switchProfile(target)
  const dest = await mouse.readAll(target)
  const changes = diffBackup(dest, backup)
  for (const [i, c] of changes.entries()) {
    onStep(c.label, i + 1, changes.length)
    await c.apply(mouse, target)
  }
  return { snapshot: await mouse.readAll(target), applied: changes.length }
}

// ── Sauvegarde des 6 profils dans un seul fichier ──

export const FULL_FORMAT = 'pulsar-vak/f01-tous-profils'

export interface FullBackup {
  format: typeof FULL_FORMAT
  version: number
  app: string
  date: string
  device: string
  /** Profil actif au moment de la sauvegarde. */
  active: number
  /** Noms donnés aux profils dans l'appli (la souris n'en stocke pas). */
  names: Record<number, string>
  profiles: Backup[]
}

export function toFullBackup(snaps: FusionSnapshot[], active: number, names: Record<number, string>, app: string, date = new Date()): FullBackup {
  return {
    format: FULL_FORMAT,
    version: BACKUP_VERSION,
    app,
    date: date.toISOString(),
    device: 'Feinmann F01',
    active,
    names: { ...names },
    profiles: snaps.map((s) => toBackup(s, app, date)),
  }
}

export type AnyBackup = { kind: 'one'; backup: Backup } | { kind: 'all'; full: FullBackup }

/** Lit un fichier « Sauvegarder » : un profil ou les 6. */
export function parseAnyBackup(text: string): AnyBackup {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new BackupError("Ce fichier n'est pas du JSON valide")
  }
  if (!isObj(data) || data.format !== FULL_FORMAT) return { kind: 'one', backup: parseBackup(text) }
  if (data.version !== BACKUP_VERSION) throw new BackupError(`Version de sauvegarde non gérée : ${JSON.stringify(data.version)}`)
  if (!Array.isArray(data.profiles) || !data.profiles.length) throw new BackupError('Aucun profil dans ce fichier')
  const profiles = data.profiles.map((p, i) => {
    try {
      return parseBackup(JSON.stringify(p))
    } catch (e) {
      throw new BackupError(`Profil n° ${i + 1} : ${e instanceof Error ? e.message : String(e)}`)
    }
  })
  if (new Set(profiles.map((p) => p.profile)).size !== profiles.length) throw new BackupError('Le même profil apparaît deux fois')
  const names: Record<number, string> = {}
  if (isObj(data.names))
    for (const [k, v] of Object.entries(data.names)) if (/^[1-6]$/.test(k) && typeof v === 'string' && v.trim()) names[Number(k)] = v.trim().slice(0, 24)
  return {
    kind: 'all',
    full: {
      format: FULL_FORMAT,
      version: BACKUP_VERSION,
      app: typeof data.app === 'string' ? data.app : '',
      date: typeof data.date === 'string' ? data.date : '',
      device: typeof data.device === 'string' ? data.device : 'Feinmann F01',
      active: typeof data.active === 'number' && data.active >= 1 && data.active <= 6 ? data.active : profiles[0].profile,
      names,
      profiles,
    },
  }
}

export function fullBackupFileName(b: FullBackup): string {
  return `pulsar-f01-6-profils-${b.date.slice(0, 19).replace(/[:T]/g, '-')}.json`
}

/**
 * Lit les 6 profils : les active un par un (la souris ne lit bien que le
 * profil actif), puis revient au profil de départ.
 */
export async function readAllProfiles(
  mouse: FeinmannF01,
  start: number,
  onStep: (profile: number) => void = () => {},
): Promise<FusionSnapshot[]> {
  const snaps: FusionSnapshot[] = []
  let cur = start
  try {
    for (let p = 1; p <= 6; p++) {
      onStep(p)
      if (p !== cur) cur = await mouse.switchProfile(p)
      snaps.push(await mouse.readAll(p))
    }
  } finally {
    if (cur !== start) await mouse.switchProfile(start).catch(() => {})
  }
  return snaps
}

/**
 * Restaure plusieurs profils : active chacun, écrit ce qui diffère (avec
 * vérification), puis revient au profil de départ et relit tout.
 */
export async function restoreProfiles(
  mouse: FeinmannF01,
  backups: Backup[],
  start: number,
  onStep: (text: string) => void = () => {},
): Promise<{ snapshot: FusionSnapshot; applied: number }> {
  let applied = 0
  let cur = start
  try {
    for (const b of backups) {
      onStep(`Profil ${b.profile} : lecture`)
      if (b.profile !== cur) cur = await mouse.switchProfile(b.profile)
      const changes = diffBackup(await mouse.readAll(b.profile), b)
      for (const [i, c] of changes.entries()) {
        onStep(`Profil ${b.profile} : ${i + 1}/${changes.length} ${c.label}`)
        await c.apply(mouse, b.profile)
      }
      applied += changes.length
    }
  } finally {
    if (cur !== start) await mouse.switchProfile(start).catch(() => {})
  }
  return { snapshot: await mouse.readAll(start), applied }
}
