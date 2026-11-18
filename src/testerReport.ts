// MEOW/TEST : logique pure (molette, fréquence Windows, rapport exportable).

// ── Molette : crans à contresens ──

export interface WheelStats {
  up: number
  down: number
  /** Crans isolés partis dans l'autre sens au milieu d'un défilement (molette usée). */
  reversals: number
  lastDir: 0 | 1 | -1
  lastT: number
  /** Crans d'affilée dans le même sens. */
  run: number
  /** Cran à contresens en attente : parasite seulement si le cran suivant revient aussitôt au sens initial. */
  pending: { t: number; dir: 1 | -1 } | null
}

export const emptyWheel = (): WheelStats => ({ up: 0, down: 0, reversals: 0, lastDir: 0, lastT: -1e9, run: 0, pending: null })

/** Délai sous lequel deux crans font partie du même geste (ms). */
const QUICK_MS = 80

/**
 * Un cran à contresens n'est un défaut que s'il est isolé : sens opposé moins de
 * 80 ms après au moins 3 crans dans un sens, puis retour immédiat au sens initial.
 * Un aller-retour volontaire (on continue dans le nouveau sens) ne compte pas.
 */
export function addWheel(w: WheelStats, t: number, dir: 1 | -1): WheelStats {
  const counted = { up: w.up + (dir < 0 ? 1 : 0), down: w.down + (dir > 0 ? 1 : 0) }
  if (w.pending) {
    if (dir === w.lastDir && t - w.pending.t < QUICK_MS)
      // Retour aussitôt au sens initial : le cran à contresens était parasite.
      return { ...w, ...counted, reversals: w.reversals + 1, lastT: t, run: w.run + 1, pending: null }
    // On continue dans le nouveau sens (ou pause) : vrai changement de sens.
    const run = dir === w.pending.dir ? 2 : 1
    return { ...w, ...counted, lastDir: dir, lastT: t, run, pending: null }
  }
  if (w.lastDir !== 0 && dir !== w.lastDir && t - w.lastT < QUICK_MS && w.run >= 3)
    return { ...w, ...counted, lastT: t, pending: { t, dir } }
  return { ...w, ...counted, lastDir: dir, lastT: t, run: dir === w.lastDir ? w.run + 1 : 1, pending: null }
}

// ── Mesure précise (souris capturée, mouvement brut) ──

export interface PreciseStats {
  n: number
  hz: number
  /** Écart type des intervalles (µs) ; limité par la précision des horodatages du navigateur (~0,1 ms). */
  sd: number
  regular: number
}

/** Tranche de comptage (ms) : assez longue pour que le regroupement des rapports s'annule. */
const BIN_MS = 50

/**
 * Fréquence et régularité d'après les horodatages (ms) des rapports reçus.
 * Les rapports arrivent parfois par paquets (Windows et l'appli les traitent par
 * lots) : les intervalles un à un ne sont pas fiables. On compte donc les
 * rapports par tranches de 50 ms de mouvement continu ; la fréquence est celle
 * des tranches les plus rapides (90ᵉ centile) : à 8K, la souris n'envoie que s'il
 * y a du mouvement, les passages lents donnent moins.
 * null s'il y a trop peu de mouvement.
 */
export function statsFromStamps(stamps: number[]): PreciseStats | null {
  const rates: number[] = []
  let i = 0
  while (i < stamps.length) {
    let j = i
    // Tranche de 50 ms sans pause (> 10 ms sans rapport = la souris s'est arrêtée).
    while (j + 1 < stamps.length && stamps[j + 1] - stamps[i] <= BIN_MS && stamps[j + 1] - stamps[j] < 10) j++
    const span = stamps[j] - stamps[i]
    if (j - i >= 5 && span >= BIN_MS * 0.8) rates.push(((j - i) / span) * 1000)
    i = j + 1
  }
  if (rates.length < 2) return null
  const sorted = [...rates].sort((a, b) => a - b)
  const top = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9))]
  // Gigue : écart type des intervalles dans les tranches rapides (inclut le regroupement par lots).
  const iv: number[] = []
  for (let k = 1; k < stamps.length; k++) {
    const d = stamps[k] - stamps[k - 1]
    if (d >= 0 && d < 10) iv.push(d)
  }
  const mean = iv.reduce((a, b) => a + b, 0) / Math.max(1, iv.length)
  const sd = Math.sqrt(iv.reduce((a, d) => a + (d - mean) ** 2, 0) / Math.max(1, iv.length))
  // Régularité : part des tranches à ±10 % de la fréquence retenue.
  const regular = rates.filter((r) => Math.abs(r - top) <= top * 0.1).length / rates.length
  return { n: stamps.length, hz: top, sd: sd * 1000, regular }
}

/** Vitesse (cm/s) sous laquelle la souris n'a pas du mouvement à envoyer à chaque rapport. */
export function minSpeedCm(pollingHz: number, dpi: number): number {
  return (pollingHz / dpi) * 2.54
}

// ── Graphique ──

export interface PollPoint {
  t: number
  hz: number
  /** Écart type des intervalles (µs), 0 si inconnu. */
  sd: number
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
  /** Mesure précise (souris capturée). */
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
  L.push('MEOW/MOUSE — rapport MEOW/TEST')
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
    L.push(`  Mesure précise (souris capturée) : ${fmtHz(d.windows.hz)}, maximum ${fmtHz(d.windows.peak)}, gigue ±${Math.round(d.windows.sd)} µs, régularité ${pct(d.windows.regular)}`)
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
