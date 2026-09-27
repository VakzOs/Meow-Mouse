// TEST/VAK : logique pure (molette, fréquence Windows, rapport exportable).
import type { PollStats } from './desktop'

// ── Molette : crans à contresens ──

export interface WheelStats {
  up: number
  down: number
  /** Crans partis dans l'autre sens au milieu d'un défilement (molette usée). */
  reversals: number
  lastDir: 0 | 1 | -1
  lastT: number
  /** Crans d'affilée dans le même sens. */
  run: number
}

export const emptyWheel = (): WheelStats => ({ up: 0, down: 0, reversals: 0, lastDir: 0, lastT: -1e9, run: 0 })

/** Un cran à contresens : sens opposé moins de 80 ms après au moins 3 crans dans l'autre sens. */
export function addWheel(w: WheelStats, t: number, dir: 1 | -1): WheelStats {
  const flip = w.lastDir !== 0 && dir !== w.lastDir && t - w.lastT < 80 && w.run >= 3
  return {
    up: w.up + (dir < 0 ? 1 : 0),
    down: w.down + (dir > 0 ? 1 : 0),
    reversals: w.reversals + (flip ? 1 : 0),
    // Un cran parasite ne change pas le sens du défilement en cours.
    lastDir: flip ? w.lastDir : dir,
    lastT: t,
    run: flip ? w.run : dir === w.lastDir ? w.run + 1 : 1,
  }
}

// ── Fréquence mesurée par Windows ──

export interface PollPoint {
  t: number
  hz: number
  /** Écart type des intervalles (µs). */
  sd: number
  max: number
}

export function pollPoint(s: PollStats, t: number): PollPoint {
  return { t, hz: 1e6 / s.mean, sd: s.sd, max: s.max }
}

/** Régularité (0 à 1) : 1 − écart type / intervalle moyen. */
export function regularityOf(s: { mean: number; sd: number }): number {
  return Math.max(0, Math.min(1, 1 - s.sd / s.mean))
}

/** Fréquences de polling courantes : graduations du graphique et fréquence « visée ». */
export const RATES = [125, 250, 500, 1000, 2000, 4000, 8000]

/** Haut de l'axe : la fréquence courante qui encadre le maximum mesuré (7 900 Hz → 8 kHz). */
export function axisMax(values: number[]): number {
  const m = Math.max(0, ...values)
  return RATES.find((r) => r >= m * 0.97) ?? Math.ceil(m / 1000) * 1000
}

export const fmtHz = (hz: number | null) => (hz === null || !Number.isFinite(hz) ? '—' : hz >= 1000 ? `${(hz / 1000).toFixed(hz >= 1950 ? 0 : 1).replace('.', ',')} kHz` : `${Math.round(hz)} Hz`)

// ── Rapport exportable ──

export interface ReportData {
  date: Date
  app: string
  mouse: { model: string; pollingHz: number | null; dpi: number | null; debounceMs: number | null } | null
  windows: { hz: number; peak: number; sd: number; regular: number } | null
  browser: { hz: number | null; peak: number | null; regular: number | null }
  buttons: { label: string; presses: number; chatters: number; minGap: number | null }[]
  wheel: WheelStats
  dpiTrials: number[]
  advice: string | null
}

const pct = (v: number) => `${Math.round(v * 100)} %`

export function buildReport(d: ReportData): string {
  const L: string[] = []
  L.push('PULSAR/VAK — rapport TEST/VAK')
  L.push(`Date : ${d.date.toLocaleString('fr-FR')}`)
  L.push(`Appli : ${d.app}`)
  if (d.mouse) {
    L.push('')
    L.push(`Souris : ${d.mouse.model}`)
    if (d.mouse.pollingHz) L.push(`  Polling réglé : ${fmtHz(d.mouse.pollingHz)}`)
    if (d.mouse.dpi) L.push(`  DPI du palier actif : ${d.mouse.dpi}`)
    if (d.mouse.debounceMs !== null && d.mouse.debounceMs >= 0) L.push(`  Debounce : ${d.mouse.debounceMs} ms`)
  }
  L.push('')
  L.push('Fréquence d’envoi')
  if (d.windows)
    L.push(`  Windows (Raw Input) : ${fmtHz(d.windows.hz)}, maximum ${fmtHz(d.windows.peak)}, gigue ±${Math.round(d.windows.sd)} µs, régularité ${pct(d.windows.regular)}`)
  L.push(`  Navigateur : ${fmtHz(d.browser.hz)}, maximum ${fmtHz(d.browser.peak)}${d.browser.regular !== null ? `, régularité ${pct(d.browser.regular)}` : ''}`)
  L.push('')
  L.push('Boutons')
  for (const b of d.buttons)
    L.push(`  ${b.label} : ${b.presses} appui${b.presses > 1 ? 's' : ''}, ${b.chatters} double${b.chatters > 1 ? 's' : ''}-clic${b.chatters > 1 ? 's' : ''} parasite${b.chatters > 1 ? 's' : ''}${b.minGap !== null ? `, écart min ${Math.round(b.minGap)} ms` : ''}`)
  L.push('')
  const crans = (n: number) => `${n} cran${n > 1 ? 's' : ''}`
  L.push(`Molette : ${crans(d.wheel.up)} vers le haut, ${crans(d.wheel.down)} vers le bas, ${crans(d.wheel.reversals)} à contresens`)
  if (d.dpiTrials.length) {
    const avg = d.dpiTrials.reduce((a, b) => a + b, 0) / d.dpiTrials.length
    const gap = d.mouse?.dpi ? ` (${((avg - d.mouse.dpi) / d.mouse.dpi * 100).toFixed(1).replace('.', ',')} % du réglage)` : ''
    L.push(`DPI réel : ${d.dpiTrials.map((v) => Math.round(v)).join(', ')} → moyenne ${Math.round(avg)}${gap}`)
  }
  if (d.advice) L.push(`Conseil : ${d.advice}`)
  return L.join('\n') + '\n'
}
