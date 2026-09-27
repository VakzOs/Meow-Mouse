// Historique de la batterie (graphique d'Énergie) : un point quand le niveau ou
// l'état de charge change, et au moins toutes les 10 min ; 7 jours gardés.

/** [horodatage ms, niveau %, en charge 0|1] : compact pour le stockage local. */
export type Sample = [number, number, 0 | 1]

export const KEEP_MS = 7 * 24 * 3600_000
/** Un point au moins toutes les 10 min, même si rien ne change (courbe plate). */
export const EVERY_MS = 10 * 60_000
/** Au-delà de ce trou (appli fermée, souris éteinte), la courbe est interrompue. */
export const GAP_MS = 30 * 60_000

export function addSample(h: Sample[], t: number, level: number, charging: boolean): Sample[] {
  if (!(level >= 0 && level <= 100)) return h
  const last = h.at(-1)
  const c: 0 | 1 = charging ? 1 : 0
  if (last && last[1] === level && last[2] === c && t - last[0] < EVERY_MS) return h
  const start = t - KEEP_MS
  const kept = h[0] && h[0][0] < start ? h.filter((s) => s[0] >= start) : h
  return [...kept, [t, level, c]]
}

/** Morceaux continus de la courbe sur [from, to] (coupés aux trous). */
export function segments(h: Sample[], from: number, to: number): Sample[][] {
  const out: Sample[][] = []
  let cur: Sample[] = []
  for (const s of h) {
    if (s[0] < from || s[0] > to) continue
    const prev = cur.at(-1)
    if (prev && s[0] - prev[0] > GAP_MS) {
      out.push(cur)
      cur = []
    }
    cur.push(s)
  }
  if (cur.length) out.push(cur)
  return out
}

/** Périodes de charge [début, fin] sur [from, to]. */
export function chargeSpans(h: Sample[], from: number, to: number): [number, number][] {
  const spans: [number, number][] = []
  let start: number | null = null
  let last = from
  for (const s of h) {
    if (s[0] < from || s[0] > to) continue
    if (s[2] && start === null) start = s[0]
    if (!s[2] && start !== null) {
      spans.push([start, s[0]])
      start = null
    }
    last = s[0]
  }
  if (start !== null) spans.push([start, last])
  return spans
}

export function parseHistory(text: string | null): Sample[] {
  try {
    const v = JSON.parse(text ?? '[]')
    return Array.isArray(v) ? v.filter((s) => Array.isArray(s) && s.length === 3 && s[1] >= 0 && s[1] <= 100) : []
  } catch {
    return []
  }
}
