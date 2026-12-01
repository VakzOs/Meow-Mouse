// Souris ATK (vendor ID 0x373B) sur le protocole Compx, le même que Bibimbap.
// Reconstitué en lisant le pilote web ATK Hub, voir docs/PROTOCOLE-ATK.md.
// Vérifié en réel sur la Ghost Ultimate + d'Eric (CID 1, MID 49) ; les autres modèles restent en lecture seule.

import { ATK_MODELS } from './atkModels'
import { blockChecksum } from './frame'
import { NORDIC_BUTTONS, NORDIC_BUTTON_BASE, NORDIC_SHORTCUT_BASE, NORDIC_SHORTCUT_SIZE, NordicAddr, nordicButtonWrites, nordicWrites, type FlashWrite, type NordicPatch } from './nordic'

export const ATK_VENDOR_ID = 0x373b

export interface AtkModel {
  name: string
  sensor: string
}

/** Modèle ATK reconnu d'après la poignée de main, seulement derrière le vendor ID ATK. */
export function atkModel(vendorId: number, cid: number, mid: number): AtkModel | null {
  const m = vendorId === ATK_VENDOR_ID ? ATK_MODELS[`${cid},${mid}`] : undefined
  return m ? { name: m[0], sensor: m[1] } : null
}

/** Capteurs dont le palier DPI se calcule (les autres passent par une table du pilote, non reprise). */
const LINEAR = ['PAW3950', 'PAW3950DM', 'PAW3395Ultra', 'PAW3395']
export const atkDpiKnown = (sensor: string) => sensor === 'PAW3955MASTER' || sensor === 'PAW3950Ultra' || sensor === 'CORE26K' || LINEAR.includes(sensor)

/**
 * Palier DPI « classique » d'une ATK : [x, y, drapeaux, checksum] à 0x0C + 4 × i.
 * Drapeaux : bits 2-3 et 6-7 = poids forts de x et y ; bits 0 et 4 = valeur doublée ;
 * bits 1 et 5 = plage haute. null si le capteur n'a pas de formule connue.
 */
export function decodeAtkStage(block: ArrayLike<number>, sensor: string): { x: number; y: number; valid: boolean } | null {
  const f = block[2]
  const axis = (lo: number, shift: number): number | null => {
    const raw = lo | (((f >> (shift + 2)) & 3) << 8)
    const high = (f >> (shift + 1)) & 1
    let dpi: number
    // PAW3950 Ultra : pas de 10 jusqu'à 10 000, puis de 50 à partir de 10 050.
    if (sensor === 'PAW3950Ultra') dpi = high ? raw * 50 + 10050 : (raw + 1) * 10
    else if (sensor === 'CORE26K') dpi = (raw + 1) * (high ? 100 : 50)
    else if (LINEAR.includes(sensor)) dpi = (raw + 1) * 50
    else return null
    return (f >> shift) & 1 ? dpi * 2 : dpi
  }
  const x = axis(block[0], 0)
  const y = axis(block[1], 4)
  return x === null || y === null ? null : { x, y, valid: blockChecksum(block) === block[3] }
}

/** Puces ATK qui parlent un autre protocole que le nôtre (page d'usage HID du canal de réglages). */
const OTHER_CHIPS: Record<number, string> = { 0xff05: 'BitMouse ou Evision', 0xff10: 'Holtek', 0xffa0: 'Hechi' }

/** Nom de la puce si cet appareil ATK n'est pas une souris Compx, sinon null. */
export function atkOtherChip(device: { vendorId: number; collections: readonly { usagePage?: number }[] }): string | null {
  if (device.vendorId !== ATK_VENDOR_ID) return null
  const page = device.collections.map((c) => c.usagePage ?? 0).find((p) => p in OTHER_CHIPS)
  return page === undefined ? null : OTHER_CHIPS[page]
}

// ── Écriture (verrouillée) ─────────────────────────────────────────────────
// Prête pour les ATK à capteur PAW3955 Master (Ghost Ultimate +, Ghost EXTREME +…),
// dont les paliers sont dans la table à 6912, comme la F01. Encodages repris du
// pilote ATK Hub. Un modèle n'est ouvert qu'après comparaison d'une lecture réelle
// avec ATK Hub : ajouter alors son « CID,MID » ci-dessous.

/** Modèles ATK dont la lecture a été vérifiée sur une vraie souris : eux seuls sont modifiables. */
export const ATK_VERIFIED: ReadonlySet<string> = new Set<string>([
  // Ghost Ultimate + d'Eric, 2026-12-01 : DPI, palier actif, polling, antirebond, Motion Sync,
  // ligne droite, ripple et veille identiques à ATK Hub (firmware souris v5.20, dongle v5.01).
  '1,49',
])

/** Antirebonds proposés par ATK Hub (ms) : les seuls qu'on écrit. */
export const ATK_DEBOUNCES = [0, 1, 2, 4, 8, 15, 20]

// ponytail: pas de 50 comme l'interface de la X2 V2 ; le pilote ATK accepte un pas de 1
// (pair au-delà de 40 000). À affiner si le besoin se présente.
export const ATK_3955_LIMITS = { min: 50, max: 50000, step: 50, stages: 8 }
const ATK_3955_BASE = 6912
const ATK_3955_SIZE = 6

/** Écriture possible : modèle vérifié, capteur 3955 Master, et table 3955 bien lue (pas le format « classique »). */
export const atkWritable = (m: AtkModel | null, cid: number, mid: number, nordicDpi: boolean) =>
  !!m && m.sensor === 'PAW3955MASTER' && !nordicDpi && ATK_VERIFIED.has(`${cid},${mid}`)

/** Palier de la table 3955, comme le pilote ATK : valeur − 1 sur 16 bits, ou moitié − 1 avec le drapeau « doublé » dès 40 000. */
export function encodeAtk3955Stage(dpi: number): number[] {
  const { min, max, step } = ATK_3955_LIMITS
  if (!Number.isInteger(dpi) || dpi < min || dpi > max || dpi % step) throw new Error(`DPI ${dpi} impossible : de ${min} à ${max} par pas de ${step}.`)
  const double = dpi >= 40000
  const raw = (double ? dpi / 2 : dpi) - 1
  const b = [raw & 0xff, raw >> 8, raw & 0xff, raw >> 8, double ? 0x11 : 0, 0]
  b[5] = blockChecksum(b)
  return b
}

/** Seuls réglages écrits sur une ATK : mêmes adresses et encodages que la X2 V2 d'après le pilote ATK. */
const ATK_PATCH_KEYS = ['reportRate', 'stages', 'active', 'debounce', 'motionSync', 'angleSnap', 'ripple', 'lod', 'sleepSec', 'buttons']
/** Veille du capteur : active (181), délai (183) ; 173 = même délai (« closeLedTime » du pilote). */
const ATK_SLEEP_ON = 181
const ATK_PAIRS = [NordicAddr.ReportRate, NordicAddr.StageCount, NordicAddr.ActiveStage, NordicAddr.Lod, NordicAddr.Debounce, NordicAddr.MotionSync, NordicAddr.SleepAlt, NordicAddr.AngleSnap, NordicAddr.Ripple, ATK_SLEEP_ON, NordicAddr.Sleep]

/** LOD des capteurs « Ultimate » (PAW3955 Master, PAW3950 Ultra) : valeur 1 à 11 = 0,7 à 1,7 mm (6 = 1,2 mm, vérifié en réel). */
export const ATK_LOD = { min: 1, max: 11 }
export const atkLodMm = (v: number) => (6 + v) / 10
/** Mises en veille proposées par ATK Hub (secondes). */
export const ATK_SLEEPS = [30, 60, 120, 180, 300, 1200, 1500, 1800]

/** Garde du transport : paires de réglages ci-dessus et table 3955, rien d'autre. */
export function isAtkWritable(addr: number, len: number): boolean {
  const within = (a: number, base: number, size: number) => a >= base && a < base + size
  const ok = (a: number) =>
    ATK_PAIRS.some((p) => a === p || a === p + 1) ||
    within(a, ATK_3955_BASE, ATK_3955_SIZE * ATK_3955_LIMITS.stages) ||
    within(a, NORDIC_BUTTON_BASE, 4 * NORDIC_BUTTONS.length) ||
    within(a, NORDIC_SHORTCUT_BASE, NORDIC_SHORTCUT_SIZE * NORDIC_BUTTONS.length)
  for (let i = 0; i < len; i++) if (!ok(addr + i)) return false
  return len > 0
}

/** Écritures d'un changement de réglages sur une ATK 3955 Master (validées, rien n'est envoyé si une valeur est refusée). */
export function atkWrites(p: NordicPatch, cur: { maxRate: number; count: number; active: number }): FlashWrite[] {
  const other = Object.keys(p).find((k) => !ATK_PATCH_KEYS.includes(k))
  if (other) throw new Error(`Réglage « ${other} » pas encore géré sur cette souris.`)
  if (p.debounce !== undefined && !ATK_DEBOUNCES.includes(p.debounce)) throw new Error(`Debounce : ${ATK_DEBOUNCES.join(', ')} ms.`)
  const { stages, active, lod, sleepSec, buttons, ...rest } = p
  const out = nordicWrites(rest, { maxRate: cur.maxRate, count: cur.count, active: 0 })
  const pair = (addr: number, v: number) => out.push({ addr, bytes: [v, (0x55 - v) & 0xff] })
  if (lod !== undefined) {
    if (!Number.isInteger(lod) || lod < ATK_LOD.min || lod > ATK_LOD.max) throw new Error('LOD : de 0,7 à 1,7 mm.')
    pair(NordicAddr.Lod, lod)
  }
  if (sleepSec !== undefined) {
    if (!ATK_SLEEPS.includes(sleepSec)) throw new Error('Veille : une des durées proposées.')
    pair(NordicAddr.SleepAlt, sleepSec / 10)
    pair(ATK_SLEEP_ON, 1)
    pair(NordicAddr.Sleep, sleepSec / 10)
  }
  for (const b of buttons ?? []) {
    if (b.binding.kind === 'macro' || b.binding.kind === 'raw') throw new Error('Action pas encore gérée sur cette souris.')
    out.push(...nordicButtonWrites(b.slot, b.binding, true))
  }
  let count = cur.count
  if (stages !== undefined) {
    if (stages.length < 1 || stages.length > ATK_3955_LIMITS.stages) throw new Error(`De 1 à ${ATK_3955_LIMITS.stages} paliers DPI.`)
    const blocks = stages.map(encodeAtk3955Stage)
    count = stages.length
    pair(NordicAddr.StageCount, count)
    blocks.forEach((bytes, i) => out.push({ addr: ATK_3955_BASE + ATK_3955_SIZE * i, bytes }))
  }
  if (active !== undefined) {
    if (!Number.isInteger(active) || active < 0 || active >= count) throw new Error(`Palier actif : de 1 à ${count}.`)
    pair(NordicAddr.ActiveStage, active)
  } else if (cur.active >= count) pair(NordicAddr.ActiveStage, count - 1)
  return out
}
