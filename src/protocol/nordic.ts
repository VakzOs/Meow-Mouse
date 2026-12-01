// Écritures des souris « Nordic » (Pulsar X2 V2… sur le protocole Bibimbap).
// Carte mémoire et encodages : pulsar-mouse-linux, drivers/nordic.py (MIT),
// vérifiés en lecture sur la X2 V2 d'Eric le 2026-09-29. Chaque réglage simple
// est une paire [valeur, 0x55 − valeur] ; un palier DPI fait 4 octets.

import { blockChecksum } from './frame'

export const NordicAddr = {
  ReportRate: 0x00,
  StageCount: 0x02,
  ActiveStage: 0x04,
  Lod: 0x0a,
  Dpi: 0x0c,
  Debounce: 0xa9,
  MotionSync: 0xab,
  SleepAlt: 0xad,
  AngleSnap: 0xaf,
  Ripple: 0xb1,
  Sleep: 0xb7,
  StageColor: 0x2c,
  LedEffect: 0x4c,
  LedBrightness: 0x4e,
  LedSpeed: 0x50,
  LedOn: 0x52,
} as const

/** Luminosité : les 10 crans de Fusion (capture X2 CrazyLight). */
export const NORDIC_BRIGHTNESS = [0x10, 0x1e, 0x3c, 0x5a, 0x80, 0x96, 0xb4, 0xd2, 0xe6, 0xff]
export const NORDIC_LED_SPEED = { min: 1, max: 5 }

export const NORDIC_MAX_STAGES = 4
export const NORDIC_DPI_MIN = 50
export const NORDIC_DPI_MAX = 26000
export const NORDIC_DPI_STEP = 50
export const NORDIC_DEBOUNCE_MAX = 30

/** Polling (Hz) → octet stocké ; 125..1000 = période en ms, 2K..8K = drapeaux. */
export const NORDIC_RATES: Record<number, number> = { 125: 0x08, 250: 0x04, 500: 0x02, 1000: 0x01, 2000: 0x10, 4000: 0x20, 8000: 0x40 }

/** Seules adresses que l'appli écrit sur ces souris (réglages et leurs checksums). */
const WRITABLE = new Set<number>([
  ...[NordicAddr.ReportRate, NordicAddr.StageCount, NordicAddr.ActiveStage, NordicAddr.Lod].flatMap((a) => [a, a + 1]),
  ...Array.from({ length: NORDIC_MAX_STAGES * 4 }, (_, i) => NordicAddr.Dpi + i),
  ...[NordicAddr.Debounce, NordicAddr.MotionSync, NordicAddr.SleepAlt, NordicAddr.AngleSnap, NordicAddr.Ripple, NordicAddr.Sleep].flatMap((a) => [a, a + 1]),
  // Témoin DPI (pilote Bibimbap : DPIColor 44, DPIEffectMode/Brightness/Speed/State 76..82).
  ...Array.from({ length: NORDIC_MAX_STAGES * 4 }, (_, i) => NordicAddr.StageColor + i),
  ...[NordicAddr.LedEffect, NordicAddr.LedBrightness, NordicAddr.LedSpeed, NordicAddr.LedOn].flatMap((a) => [a, a + 1]),
])

export function isNordicWritable(addr: number, len: number): boolean {
  for (let i = 0; i < len; i++) if (!WRITABLE.has(addr + i)) return false
  return len > 0
}

const pair = (v: number) => [v & 0xff, (0x55 - v) & 0xff]
const rot2 = (n: number) => ((n << 2) | (n >> 2)) & 0x0f

/** Palier DPI : [lo, lo, haut, checksum], mode fin seul (pas de 50). */
export function encodeNordicStage(dpi: number): number[] {
  if (!Number.isInteger(dpi) || dpi < NORDIC_DPI_MIN || dpi > NORDIC_DPI_MAX || dpi % NORDIC_DPI_STEP)
    throw new Error(`DPI ${dpi} impossible : de ${NORDIC_DPI_MIN} à ${NORDIC_DPI_MAX} par pas de ${NORDIC_DPI_STEP}.`)
  const index = dpi / NORDIC_DPI_STEP - 1
  const page = index >> 8
  const nib = rot2(page)
  const block = [index & 0xff, index & 0xff, (nib << 4) | nib, 0]
  block[3] = blockChecksum(block)
  return block
}

export interface NordicPatch {
  reportRate?: number
  lod?: number
  /** Paliers DPI (1 à 4) ; le nombre de paliers suit. */
  stages?: number[]
  /** Palier actif, 0 = premier. */
  active?: number
  debounce?: number
  motionSync?: boolean
  angleSnap?: boolean
  ripple?: boolean
  /** Veille en secondes (pas de 10 s). */
  sleepSec?: number
  /** Boutons à réaffecter. */
  buttons?: { slot: number; binding: NordicBinding }[]
  /** Couleur (#rrggbb) d'un palier DPI, 0 = premier. */
  stageColors?: { stage: number; color: string }[]
  /** Macro écrite sur un bouton (qui la joue ensuite). */
  macro?: { slot: number; macro: NordicMacro; repeat: number }
  /** Témoin DPI (seule LED de la X2 V2). */
  led?: { on?: boolean; breathing?: boolean; brightness?: number; speed?: number }
}

/** Couleur #rrggbb → [R, G, B, checksum]. */
export function encodeNordicColor(hex: string): number[] {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!m) throw new Error(`Couleur invalide : ${hex}`)
  const block = [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16), 0]
  block[3] = blockChecksum(block)
  return block
}

export interface FlashWrite {
  addr: number
  bytes: number[]
}

/**
 * Écritures à envoyer pour un changement de réglages (validées : une valeur
 * hors plage lève une erreur en français, rien n'est envoyé).
 * `cur` : polling maximal de la connexion (4000 sur le dongle 4K), nombre de
 * paliers et palier actif actuels.
 */
export function nordicWrites(p: NordicPatch, cur: { maxRate: number; count: number; active: number }): FlashWrite[] {
  const maxRate = cur.maxRate
  const out: FlashWrite[] = []
  const put = (addr: number, v: number) => out.push({ addr, bytes: pair(v) })
  const bool = (addr: number, b: boolean | undefined) => b !== undefined && put(addr, b ? 1 : 0)
  if (p.reportRate !== undefined) {
    const v = NORDIC_RATES[p.reportRate]
    if (!v || p.reportRate > maxRate) throw new Error(`Polling ${p.reportRate} Hz impossible sur cette connexion (maximum ${maxRate} Hz).`)
    put(NordicAddr.ReportRate, v)
  }
  if (p.lod !== undefined) {
    if (p.lod !== 1 && p.lod !== 2) throw new Error('LOD : 1 ou 2 mm.')
    put(NordicAddr.Lod, p.lod)
  }
  let count = cur.count
  if (p.stages !== undefined) {
    if (p.stages.length < 1 || p.stages.length > NORDIC_MAX_STAGES) throw new Error(`De 1 à ${NORDIC_MAX_STAGES} paliers DPI.`)
    const blocks = p.stages.flatMap(encodeNordicStage)
    count = p.stages.length
    put(NordicAddr.StageCount, count)
    for (let i = 0; i < blocks.length; i += 8) out.push({ addr: NordicAddr.Dpi + i, bytes: blocks.slice(i, i + 8) })
  }
  if (p.active !== undefined) {
    if (!Number.isInteger(p.active) || p.active < 0 || p.active >= count) throw new Error(`Palier actif : de 1 à ${count}.`)
    put(NordicAddr.ActiveStage, p.active)
  } else if (cur.active >= count) {
    // Moins de paliers qu'avant : le palier actif doit rester dans la liste.
    put(NordicAddr.ActiveStage, count - 1)
  }
  if (p.debounce !== undefined) {
    if (!Number.isInteger(p.debounce) || p.debounce < 0 || p.debounce > NORDIC_DEBOUNCE_MAX) throw new Error(`Debounce : de 0 à ${NORDIC_DEBOUNCE_MAX} ms.`)
    put(NordicAddr.Debounce, p.debounce)
  }
  bool(NordicAddr.MotionSync, p.motionSync)
  bool(NordicAddr.AngleSnap, p.angleSnap)
  bool(NordicAddr.Ripple, p.ripple)
  if (p.sleepSec !== undefined) {
    if (!Number.isInteger(p.sleepSec) || p.sleepSec < 10 || p.sleepSec > 2550 || p.sleepSec % 10) throw new Error('Veille : de 10 s à 42 min 30, par pas de 10 s.')
    put(NordicAddr.SleepAlt, p.sleepSec / 10)
    put(NordicAddr.Sleep, p.sleepSec / 10)
  }
  for (const c of p.stageColors ?? []) {
    if (!Number.isInteger(c.stage) || c.stage < 0 || c.stage >= NORDIC_MAX_STAGES) throw new Error(`Palier ${c.stage + 1} inconnu.`)
    out.push({ addr: NordicAddr.StageColor + 4 * c.stage, bytes: encodeNordicColor(c.color) })
  }
  if (p.led) {
    const l = p.led
    if (l.brightness !== undefined) {
      if (!NORDIC_BRIGHTNESS.includes(l.brightness)) throw new Error('Luminosité : un des 10 crans.')
      put(NordicAddr.LedBrightness, l.brightness)
    }
    if (l.speed !== undefined) {
      if (!Number.isInteger(l.speed) || l.speed < NORDIC_LED_SPEED.min || l.speed > NORDIC_LED_SPEED.max) throw new Error('Vitesse de respiration : de 1 à 5.')
      put(NordicAddr.LedSpeed, l.speed)
    }
    if (l.breathing !== undefined) put(NordicAddr.LedEffect, l.breathing ? 0x02 : 0x01)
    bool(NordicAddr.LedOn, l.on)
  }
  for (const b of p.buttons ?? []) out.push(...nordicButtonWrites(b.slot, b.binding))
  if (p.macro) out.push(...nordicMacroWrites(p.macro.slot, p.macro.macro, p.macro.repeat))
  return out
}

// ── Boutons ────────────────────────────────────────────────────────────────
// Emplacement de 4 octets à 0x60 + 4 × n : [mode, arg1, arg2, checksum].
// Mode 01 = clic (masque : 01 gauche, 02 droit, 04 molette, 08 précédent,
// 10 suivant), 02 = DPI (02 01 = bouton DPI d'usine), 00 = désactivé,
// 05 = raccourci clavier : arg1/arg2 = adresse d'un enregistrement de 32 octets
// à 0x100 + 32 × n (événements appui puis relâchement, format Bibimbap).

export const NORDIC_BUTTON_BASE = 0x60
export const NORDIC_SHORTCUT_BASE = 0x100
export const NORDIC_SHORTCUT_SIZE = 32

/** Boutons de la X2 V2, dans l'ordre des emplacements. */
export const NORDIC_BUTTONS = [
  { slot: 0, label: 'Bouton gauche' },
  { slot: 1, label: 'Bouton droit' },
  { slot: 2, label: 'Clic molette' },
  { slot: 3, label: 'Latéral arrière' },
  { slot: 4, label: 'Latéral avant' },
  { slot: 5, label: 'Bouton DPI (dessous)' },
] as const

export const NordicMouse = { left: 0x01, right: 0x02, middle: 0x04, back: 0x08, forward: 0x10 } as const

export type NordicBinding =
  | { kind: 'mouse'; mask: number }
  | { kind: 'dpi' }
  | { kind: 'off' }
  | { kind: 'key'; mods: number; key: number }
  | { kind: 'macro'; repeat: number }
  | { kind: 'raw'; mode: number; a1: number; a2: number }

/** Réglage d'usine de la X2 V2 (relevé sur celle d'Eric). */
export const NORDIC_FACTORY_BUTTONS: NordicBinding[] = [
  { kind: 'mouse', mask: NordicMouse.left },
  { kind: 'mouse', mask: NordicMouse.right },
  { kind: 'mouse', mask: NordicMouse.middle },
  { kind: 'mouse', mask: NordicMouse.back },
  { kind: 'mouse', mask: NordicMouse.forward },
  { kind: 'dpi' },
]

const buttonAddr = (slot: number) => NORDIC_BUTTON_BASE + 4 * slot
const shortcutAddr = (slot: number) => NORDIC_SHORTCUT_BASE + NORDIC_SHORTCUT_SIZE * slot

for (let slot = 0; slot < NORDIC_BUTTONS.length; slot++) {
  for (let i = 0; i < 4; i++) WRITABLE.add(buttonAddr(slot) + i)
  for (let i = 0; i < NORDIC_SHORTCUT_SIZE; i++) WRITABLE.add(shortcutAddr(slot) + i)
}

/** Enregistrement d'un raccourci : [2 × n, appuis…, relâchements (ordre inverse)…, checksum]. */
export function buildShortcut(mods: number, key: number): number[] {
  const events: [number, number][] = []
  for (let bit = 1; bit <= 0x80; bit <<= 1) if (mods & bit) events.push([0x00, bit])
  if (key) events.push([0x01, key])
  if (!events.length) throw new Error('Raccourci vide : il faut une touche.')
  const out = [2 * events.length]
  for (const [t, v] of events) out.push(0x80 | t, v & 0xff, v >> 8)
  for (const [t, v] of [...events].reverse()) out.push(0x40 | t, v & 0xff, v >> 8)
  out.push(0)
  out[out.length - 1] = blockChecksum(out)
  return out
}

export function parseShortcut(blob: ArrayLike<number>): { mods: number; key: number } | null {
  const n = blob[0] / 2
  if (!Number.isInteger(n) || n < 1 || 1 + 6 * n + 1 > blob.length) return null
  const rec = Array.from(blob).slice(0, 2 + 6 * n)
  if (blockChecksum(rec) !== rec[rec.length - 1]) return null
  let mods = 0
  let key = 0
  for (let i = 0; i < n; i++) {
    const flags = rec[1 + 3 * i]
    const val = rec[2 + 3 * i] | (rec[3 + 3 * i] << 8)
    if (!(flags & 0x80)) return null
    if ((flags & 0x0f) === 0x00) mods |= val
    else if ((flags & 0x0f) === 0x01) key = val
  }
  return key ? { mods, key } : null
}

/** Lecture d'un bouton ; `flash` doit contenir 0x60.. et, pour un raccourci, 0x100.. */
export function decodeNordicButton(flash: ArrayLike<number>, slot: number, atk = false): NordicBinding {
  const a = buttonAddr(slot)
  const [mode, a1, a2] = [flash[a], flash[a + 1], flash[a + 2]]
  if (mode === 0x01 && Object.values(NordicMouse).includes(a1 as never) && a2 === 0) return { kind: 'mouse', mask: a1 }
  if (mode === 0x02 && a1 === 0x01) return { kind: 'dpi' }
  if (mode === 0x00 && a1 === 0 && a2 === 0) return { kind: 'off' }
  if (mode === 0x06 && a1 === slot) return { kind: 'macro', repeat: a2 }
  // ATK : le pilote écrit 05 00 00, l'enregistrement est toujours celui du bouton.
  if (mode === 0x05 && (((a1 << 8) | a2) === shortcutAddr(slot) || (atk && a1 === 0 && a2 === 0))) {
    const s = parseShortcut(Array.from({ length: NORDIC_SHORTCUT_SIZE }, (_, i) => flash[shortcutAddr(slot) + i]))
    if (s) return { kind: 'key', ...s }
  }
  return { kind: 'raw', mode, a1, a2 }
}

/** Écritures d'un bouton : l'enregistrement du raccourci d'abord, l'emplacement ensuite. */
export function nordicButtonWrites(slot: number, b: NordicBinding, atk = false): FlashWrite[] {
  if (!Number.isInteger(slot) || slot < 0 || slot >= NORDIC_BUTTONS.length) throw new Error(`Bouton ${slot} inconnu.`)
  const slotWrite = (mode: number, a1: number, a2: number): FlashWrite => {
    const bytes = [mode, a1, a2, 0]
    bytes[3] = blockChecksum(bytes)
    return { addr: buttonAddr(slot), bytes }
  }
  switch (b.kind) {
    case 'mouse':
      if (!Object.values(NordicMouse).includes(b.mask as never)) throw new Error('Clic inconnu.')
      return [slotWrite(0x01, b.mask, 0)]
    case 'dpi':
      return [slotWrite(0x02, 0x01, 0)]
    case 'off':
      return [slotWrite(0x00, 0, 0)]
    case 'macro':
      return [slotWrite(0x06, slot, b.repeat & 0xff)]
    case 'key': {
      if (!Number.isInteger(b.key) || b.key < 1 || b.key > 0xff) throw new Error('Touche inconnue.')
      const blob = buildShortcut(b.mods & 0xff, b.key)
      const padded = [...blob, ...new Array(NORDIC_SHORTCUT_SIZE - blob.length).fill(0)]
      const at = shortcutAddr(slot)
      return [{ addr: at, bytes: padded }, atk ? slotWrite(0x05, 0, 0) : slotWrite(0x05, at >> 8, at & 0xff)]
    }
    default:
      throw new Error('Action non modifiable ici.')
  }
}

// ── Macros ─────────────────────────────────────────────────────────────────
// Une macro par bouton (pilote Bibimbap, « Macro: 768 ») : bloc de 384 octets à
// 0x300 + 0x180 × n. [longueur du nom, nom UTF-8 (≤ 30, reste à 0xFF),
// nombre d'événements (≤ 70), événements de 5 octets, checksum].
// Événement : [(état << 6) | type, valeur (2 octets, petit-boutiste), délai après
// l'événement en ms (2 octets, gros-boutiste)] ; état 2 = appui, 1 = relâchement ;
// type 0 = modificateur (bit), 1 = touche (usage HID), 4 = bouton souris,
// 5 = déplacement, 6 = molette. Checksum = 0x55 − (nombre + octets des événements).
// Le bouton pointe sa macro : mode 06, arg1 = son n°, arg2 = répétitions
// (1..250, 254 = tant que le bouton est appuyé, 255 = jusqu'à un autre appui).

export const NORDIC_MACRO_BASE = 0x300
export const NORDIC_MACRO_SIZE = 384
export const NORDIC_MACRO_MAX_EVENTS = 70
export const NORDIC_MACRO_NAME_MAX = 30
export const NORDIC_MACRO_HELD = 254
export const NORDIC_MACRO_TOGGLE = 255

export interface NordicMacroEvent {
  /** 2 = appui, 1 = relâchement, 0 = sans état (déplacement, molette). */
  state: number
  type: number
  value: number
  /** Attente après l'événement (ms). */
  delay: number
}

export interface NordicMacro {
  name: string
  events: NordicMacroEvent[]
}

const macroAddr = (slot: number) => NORDIC_MACRO_BASE + NORDIC_MACRO_SIZE * slot

for (let slot = 0; slot < NORDIC_BUTTONS.length; slot++) for (let i = 0; i < NORDIC_MACRO_SIZE; i++) WRITABLE.add(macroAddr(slot) + i)

/** Bloc écrit : 33 + 5 × n octets (le reste des 384 n'est pas touché, comme le pilote officiel). */
export function encodeNordicMacro(m: NordicMacro): number[] {
  const name = Array.from(new TextEncoder().encode(m.name.trim()))
  if (!name.length) throw new Error('Donne un nom à la macro.')
  if (name.length > NORDIC_MACRO_NAME_MAX) throw new Error(`Nom trop long (${NORDIC_MACRO_NAME_MAX} octets au plus).`)
  if (!m.events.length) throw new Error('Macro vide.')
  if (m.events.length > NORDIC_MACRO_MAX_EVENTS) throw new Error(`Macro trop longue : ${m.events.length} événements, ${NORDIC_MACRO_MAX_EVENTS} au plus.`)
  const head = [name.length, ...name, ...new Array(NORDIC_MACRO_NAME_MAX - name.length).fill(0xff)]
  const body = [m.events.length]
  for (const e of m.events) {
    if (e.delay < 0 || e.delay > 0xffff || !Number.isInteger(e.delay)) throw new Error('Attente : de 0 à 65535 ms.')
    body.push(((e.state & 3) << 6) | (e.type & 0x0f), e.value & 0xff, (e.value >> 8) & 0xff, e.delay >> 8, e.delay & 0xff)
  }
  body.push(0)
  body[body.length - 1] = blockChecksum(body)
  return [...head, ...body]
}

export function decodeNordicMacro(flash: ArrayLike<number>, slot: number): NordicMacro | null {
  const a = macroAddr(slot)
  const len = flash[a]
  const n = flash[a + 31]
  if (!len || len > NORDIC_MACRO_NAME_MAX || n > NORDIC_MACRO_MAX_EVENTS) return null
  const body = Array.from({ length: 5 * n + 2 }, (_, i) => flash[a + 31 + i])
  if (blockChecksum(body) !== body[body.length - 1]) return null
  const name = new TextDecoder().decode(Uint8Array.from({ length: len }, (_, i) => flash[a + 1 + i]))
  const events: NordicMacroEvent[] = []
  for (let i = 0; i < n; i++) {
    const p = a + 32 + 5 * i
    events.push({ state: flash[p] >> 6, type: flash[p] & 0x0f, value: flash[p + 1] | (flash[p + 2] << 8), delay: (flash[p + 3] << 8) | flash[p + 4] })
  }
  return { name, events }
}

/** Zones à lire pour une macro : l'en-tête (nom, nombre), puis les événements. */
export function nordicMacroRanges(flash: ArrayLike<number>, slot: number): [number, number] | null {
  const a = macroAddr(slot)
  const n = flash[a + 31]
  return n <= NORDIC_MACRO_MAX_EVENTS ? [a + 32, a + 32 + 5 * n + 1] : null
}
export const nordicMacroHeader = (slot: number): [number, number] => [macroAddr(slot), macroAddr(slot) + 32]

/** Événements de l'éditeur (touches et attentes) → événements de la souris. */
export function macroToNordic(events: { kind: 'down' | 'up' | 'delay'; key?: number; ms?: number }[]): NordicMacroEvent[] {
  const out: NordicMacroEvent[] = []
  for (const e of events) {
    if (e.kind === 'delay') {
      const last = out.at(-1)
      if (last) last.delay = Math.min(0xffff, last.delay + (e.ms ?? 0)) // une attente en tête n'a pas d'effet
      continue
    }
    const k = e.key ?? 0
    const mod = k >= 0xe0 && k <= 0xe7
    out.push({ state: e.kind === 'down' ? 2 : 1, type: mod ? 0 : 1, value: mod ? 1 << (k - 0xe0) : k, delay: 0 })
  }
  return out
}

/** Événements de la souris → éditeur ; null si la macro contient autre chose que des touches. */
export function nordicToMacro(events: NordicMacroEvent[]): ({ kind: 'down' | 'up'; key: number } | { kind: 'delay'; ms: number })[] | null {
  const out: ({ kind: 'down' | 'up'; key: number } | { kind: 'delay'; ms: number })[] = []
  for (const e of events) {
    if ((e.type !== 0 && e.type !== 1) || (e.state !== 1 && e.state !== 2)) return null
    let key = e.value
    if (e.type === 0) {
      const bit = Math.log2(e.value)
      if (!Number.isInteger(bit) || bit > 7) return null
      key = 0xe0 + bit
    }
    out.push({ kind: e.state === 2 ? 'down' : 'up', key })
    if (e.delay) out.push({ kind: 'delay', ms: e.delay })
  }
  return out
}

/** Écritures : le bloc de la macro, puis le bouton (mode 06). */
export function nordicMacroWrites(slot: number, m: NordicMacro, repeat: number): FlashWrite[] {
  if (!Number.isInteger(slot) || slot < 1 || slot >= NORDIC_BUTTONS.length) throw new Error('Choisis un bouton (pas le gauche).')
  if (!((repeat >= 1 && repeat <= 250) || repeat === NORDIC_MACRO_HELD || repeat === NORDIC_MACRO_TOGGLE)) throw new Error('Répétitions : de 1 à 250.')
  return [{ addr: macroAddr(slot), bytes: encodeNordicMacro(m) }, ...nordicButtonWrites(slot, { kind: 'macro', repeat })]
}
