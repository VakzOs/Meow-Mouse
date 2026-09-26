import type { FeinmannF01, FusionSnapshot } from './device'
import { LIMITS, POLLING_TO_BYTE } from './protocol'

// Sauvegarde des réglages d'un profil dans un fichier JSON, et restauration
// avec aperçu des différences. Seuls les réglages que l'appli sait écrire sont
// restaurés ; LED, couleurs et boutons sont gardés dans le fichier pour plus tard.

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
  /** Informations non restaurées pour l'instant. */
  extra?: {
    colors: (string | null)[]
    led: FusionSnapshot['led']
    buttons: { id: number; label: string; raw: [number, number, number] }[]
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
    throw new BackupError("Ce fichier n'est pas une sauvegarde Pulsar-Vak (champ « format » absent ou différent)")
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
    extra: data.extra as Backup['extra'],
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
  return changes
}

export function backupFileName(b: Backup): string {
  return `pulsar-f01-profil${b.profile}-${b.date.slice(0, 19).replace(/[:T]/g, '-')}.json`
}
