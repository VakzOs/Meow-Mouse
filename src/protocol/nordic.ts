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
} as const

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
  return out
}
