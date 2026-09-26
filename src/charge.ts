// Estimation du temps restant avant charge complète, à partir des moments où
// chaque nouveau pourcentage apparaît pendant la charge.

export interface ChargePoint {
  /** Horodatage (ms) de la première lecture de ce niveau. */
  t: number
  level: number
}

/** Au-delà de 80 %, une batterie lithium charge plus lentement (phase à tension constante). */
const SLOW_FROM = 80
const SLOW_FACTOR = 1.6

/** Ajoute une lecture : ne garde que le premier moment de chaque nouveau niveau (hausse). */
export function addReading(points: ChargePoint[], t: number, level: number): ChargePoint[] {
  const last = points.at(-1)
  if (last && level <= last.level) return points
  return [...points, { t, level }].slice(-20)
}

/**
 * Millisecondes restantes avant 100 %, ou null si on ne sait pas encore
 * (il faut avoir vu passer au moins un pourcentage complet).
 */
export function chargeEta(points: ChargePoint[], level: number): number | null {
  if (level >= 100) return 0
  // Le premier point est une lecture en cours de pourcentage : on compte à partir du 2ᵉ.
  const changes = points.slice(1)
  if (changes.length < 2) return null
  const first = changes[0]
  const last = changes[changes.length - 1]
  const msPerPercent = (last.t - first.t) / (last.level - first.level)
  if (!(msPerPercent > 0)) return null
  // Vitesse mesurée ramenée à la phase rapide si des mesures sont au-delà de 80 %.
  const slowShare = changes.filter((p) => p.level > SLOW_FROM).length / changes.length
  const fast = msPerPercent / (1 + slowShare * (SLOW_FACTOR - 1))
  let ms = 0
  for (let l = level; l < 100; l++) ms += l >= SLOW_FROM ? fast * SLOW_FACTOR : fast
  return ms
}

export function formatEta(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000))
  if (min < 60) return `${min} min`
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`
}
