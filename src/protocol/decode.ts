import { decodeAtkStage } from './atk'
import { Addr, KeyType, MouseButton } from './constants'
import { blockChecksum } from './frame'
import { NORDIC_BUTTONS, decodeNordicButton, decodeNordicMacro, type NordicBinding, type NordicMacro } from './nordic'

// Décodage de l'image mémoire de configuration. Les réglages simples sont
// stockés en paires [valeur, 0x55 - valeur] : une paire invalide signifie
// « non initialisé » ou « non supporté par ce firmware ».

export interface Setting {
  value: number
  valid: boolean
}

export function readSetting(flash: Uint8Array, addr: number): Setting {
  const value = flash[addr]
  return { value, valid: ((value + flash[addr + 1]) & 0xff) === 0x55 }
}

/** Polling (Hz) à partir de l'octet stocké : 1,2,4,8 → 1000..125 ; 16,32,64 → 2000..8000. */
export function decodeReportRate(raw: number): number {
  if (raw === 0 || raw === 0xff) return 0
  return raw >= 16 ? (raw / 16) * 2000 : 1000 / raw
}

export function encodeReportRate(hz: number): number {
  return hz <= 1000 ? 1000 / hz : (hz / 2000) * 16
}

// Capteur PAW3955 (Feinmann F01) : plages définies dans sensor.json de Bibimbap.
//   50..42000 par pas de 1 (DPIex = 0) ; 42002..84000 par pas de 2 (DPIex = 0x11).
// Valeur brute sur 18 bits = dpi / multiplicateur - 1.

function decode3955Axis(raw: number, ex: number): number {
  let dpi = raw + 1
  if (ex & 2) dpi *= 2
  if (ex & 1) dpi *= 2
  return dpi
}

export interface DpiStage {
  x: number
  y: number
  color: string
  valid: boolean
}

/** Bloc DPI 3955 : [xLo, xMid, yLo, yMid, drapeaux, checksum]. */
export function decode3955Stage(block: ArrayLike<number>): { x: number; y: number; valid: boolean } {
  const flags = block[4]
  const xRaw = block[0] | (block[1] << 8) | (((flags >> 2) & 3) << 16)
  const yRaw = block[2] | (block[3] << 8) | (((flags >> 6) & 3) << 16)
  return {
    x: decode3955Axis(xRaw, flags & 3),
    y: decode3955Axis(yRaw, (flags >> 4) & 3),
    valid: blockChecksum(block) === block[5],
  }
}

// Souris « Nordic » (X2 V2, X2A… : dongles 0x3554) : palier sur 4 octets à
// 0x0C + 4 × i, [lo, lo, haut, checksum]. Le demi-octet `haut` tourné de 2 bits
// donne [mode:2][page:2] ; dpi = (lo + 1 + 256 × page) × 50 (mode fin seul,
// capteur PAW3395 : 50..26000). Source : pulsar-mouse-linux, drivers/nordic.py.
export const NORDIC_DPI_BASE = 0x0c

const rot2 = (n: number) => ((n << 2) | (n >> 2)) & 0x0f

export function decodeNordicStage(block: ArrayLike<number>): { x: number; y: number; valid: boolean } {
  const page = rot2(block[2] & 0x0f) & 0x03
  const dpi = (block[0] + 1 + 256 * page) * 50
  return { x: dpi, y: dpi, valid: blockChecksum(block) === block[3] }
}

export function encode3955Stage(x: number, y: number): Uint8Array {
  const axis = (dpi: number) => {
    if (dpi < 50 || dpi > 84000) throw new Error(`DPI hors plage : ${dpi}`)
    if (dpi > 42000) {
      if (dpi % 2) throw new Error(`Au-delà de 42000, le DPI doit être pair : ${dpi}`)
      return { raw: dpi / 2 - 1, ex: 1 }
    }
    return { raw: dpi - 1, ex: 0 }
  }
  const ax = axis(x)
  const ay = axis(y)
  const b = new Uint8Array(6)
  b[0] = ax.raw & 0xff
  b[1] = (ax.raw >> 8) & 0xff
  b[2] = ay.raw & 0xff
  b[3] = (ay.raw >> 8) & 0xff
  b[4] = ((ax.raw >> 16) << 2) | ((ay.raw >> 16) << 6) | ax.ex | (ay.ex << 4)
  b[5] = blockChecksum(b)
  return b
}

export function rgb(flash: Uint8Array, addr: number): string {
  const h = (n: number) => n.toString(16).padStart(2, '0')
  return `#${h(flash[addr])}${h(flash[addr + 1])}${h(flash[addr + 2])}`
}

export interface KeyBinding {
  index: number
  type: number
  value: number
  label: string
}

export function describeKey(type: number, value: number): string {
  const kind = KeyType[type] ?? `Type inconnu (${type})`
  if (type === 1) return MouseButton[value] ?? `${kind} 0x${value.toString(16).padStart(4, '0')}`
  if (type === 0) return kind
  return `${kind} (0x${value.toString(16).padStart(4, '0')})`
}

export interface MouseConfig {
  reportRate: number
  /** Paliers DPI au format « Nordic » (X2 V2…) plutôt que la table 3955 de la F01. */
  nordicDpi: boolean
  /** Boutons au format « Nordic » (seulement si nordicDpi). */
  nordicButtons?: NordicBinding[]
  /** Macro de chaque bouton qui en joue une (lue avec readNordicMacros), sinon null. */
  nordicMacros?: (NordicMacro | null)[]
  /** Témoin DPI au format « Nordic » : marche (0x52), effet (0x4C), luminosité (0x4E), vitesse (0x50). */
  nordicLed?: { on: Setting; effect: Setting; brightness: Setting; speed: Setting }
  maxDpiStage: Setting
  currentDpi: Setting
  lod: Setting
  dpis: DpiStage[]
  dpiEffect: { mode: Setting; brightness: Setting; speed: Setting; state: Setting }
  debounce: Setting
  motionSync: Setting
  sleepTime: Setting
  angleSnapping: Setting
  ripple: Setting
  performanceState: Setting
  performance: Setting
  sensorMode: Setting
  angleTune: Setting & { degrees: number }
  powerSaveBattery: Setting
  powerSaveTime: Setting
  fanMode: Setting
  keys: KeyBinding[]
}

/** `atkSensor` : capteur d'une souris ATK reconnue (8 paliers, DPI selon le capteur, voir atk.ts). */
export function decodeConfig(flash: Uint8Array, keysCount = 5, atkSensor?: string): MouseConfig {
  const dpis: DpiStage[] = []
  // Table du capteur 3955 (F01) ; vide (0xff) sur les souris « Nordic » comme
  // la X2 V2, dont les paliers sont dans les réglages à 0x0C.
  const nordic = !decode3955Stage(flash.subarray(Addr.Sensor3955Dpi, Addr.Sensor3955Dpi + 6)).valid &&
    decodeNordicStage(flash.subarray(NORDIC_DPI_BASE, NORDIC_DPI_BASE + 4)).valid
  for (let i = 0; i < (nordic && atkSensor === undefined ? 4 : 8); i++) {
    const base = nordic ? NORDIC_DPI_BASE + 4 * i : Addr.Sensor3955Dpi + 6 * i
    const s = nordic
      ? (atkSensor !== undefined && decodeAtkStage(flash.subarray(base, base + 4), atkSensor)) || decodeNordicStage(flash.subarray(base, base + 4))
      : decode3955Stage(flash.subarray(base, base + 6))
    dpis.push({ ...s, color: rgb(flash, Addr.DpiColor + 4 * i) })
  }
  const keys: KeyBinding[] = []
  for (let i = 0; i < keysCount; i++) {
    const a = Addr.KeyFunction + 4 * i
    const type = flash[a]
    const value = (flash[a + 1] << 8) | flash[a + 2]
    keys.push({ index: i, type, value, label: describeKey(type, value) })
  }
  const angle = readSetting(flash, Addr.AngleTune)
  return {
    reportRate: decodeReportRate(flash[Addr.ReportRate]),
    nordicDpi: nordic,
    nordicButtons: nordic || atkSensor !== undefined ? NORDIC_BUTTONS.map((b) => decodeNordicButton(flash, b.slot, atkSensor !== undefined)) : undefined,
    nordicMacros: nordic ? NORDIC_BUTTONS.map((b) => (decodeNordicButton(flash, b.slot).kind === 'macro' ? decodeNordicMacro(flash, b.slot) : null)) : undefined,
    nordicLed: nordic
      ? { on: readSetting(flash, 0x52), effect: readSetting(flash, 0x4c), brightness: readSetting(flash, 0x4e), speed: readSetting(flash, 0x50) }
      : undefined,
    maxDpiStage: readSetting(flash, Addr.MaxDpiStage),
    currentDpi: readSetting(flash, Addr.CurrentDpi),
    lod: readSetting(flash, Addr.LOD),
    dpis,
    dpiEffect: {
      mode: readSetting(flash, Addr.DpiEffectMode),
      brightness: readSetting(flash, Addr.DpiEffectBrightness),
      speed: readSetting(flash, Addr.DpiEffectSpeed),
      state: readSetting(flash, Addr.DpiEffectState),
    },
    debounce: readSetting(flash, Addr.DebounceTime),
    motionSync: readSetting(flash, Addr.MotionSync),
    sleepTime: readSetting(flash, Addr.SleepTime),
    angleSnapping: readSetting(flash, Addr.Angle),
    ripple: readSetting(flash, Addr.Ripple),
    performanceState: readSetting(flash, Addr.PerformanceState),
    performance: readSetting(flash, Addr.Performance),
    sensorMode: readSetting(flash, Addr.SensorMode),
    angleTune: { ...angle, degrees: angle.value >= 128 ? angle.value - 256 : angle.value },
    powerSaveBattery: readSetting(flash, Addr.PowerSaveBattery),
    powerSaveTime: readSetting(flash, Addr.PowerSaveTime),
    fanMode: readSetting(flash, Addr.FanMode),
    keys,
  }
}
