// Autonomie restante sur batterie, à partir des moments où chaque nouveau
// pourcentage apparaît pendant la décharge (pendant de charge.ts).

export interface DischargePoint {
  /** Horodatage (ms) de la première lecture de ce niveau. */
  t: number
  level: number
}

/** Au-delà de cet écart entre deux baisses (PC éteint, souris rangée), la mesure repart de zéro. */
export const MAX_GAP_MS = 6 * 3600_000
/** Remontée qui signifie que la souris a été rechargée (une lecture qui oscille d'1 % ne compte pas). */
const RECHARGED = 2

/**
 * Ajoute une lecture sur batterie : ne garde que le premier moment de chaque
 * nouveau niveau (baisse). Repart de zéro après une recharge ou une longue pause.
 */
export function addDischarge(points: DischargePoint[], t: number, level: number): DischargePoint[] {
  if (!(level >= 0 && level <= 100)) return points // lecture ratée (255 %)
  const last = points.at(-1)
  if (!last || level >= last.level + RECHARGED || t - last.t > MAX_GAP_MS) return [{ t, level }]
  if (level >= last.level) return points
  return [...points, { t, level }].slice(-60)
}

/**
 * Vitesse de décharge mesurée (ms par %), ou null tant que deux baisses
 * n'ont pas été observées. Le premier point est une lecture en cours de
 * pourcentage : on compte à partir du 2ᵉ.
 */
export function dischargeRate(points: DischargePoint[]): number | null {
  const changes = points.slice(1)
  if (changes.length < 2) return null
  const first = changes[0]
  const last = changes[changes.length - 1]
  const msPerPercent = (last.t - first.t) / (first.level - last.level)
  return msPerPercent > 0 ? msPerPercent : null
}

/** Nombre de baisses observées : au moins 3 % avant de garder la vitesse pour la prochaine fois. */
export function dischargeSpan(points: DischargePoint[]): number {
  const changes = points.slice(1)
  return changes.length < 2 ? 0 : changes[0].level - changes[changes.length - 1].level
}

export function formatRemaining(ms: number): string {
  const h = Math.max(0, Math.round(ms / 3600_000))
  if (h < 1) return `${Math.max(1, Math.round(ms / 60_000))} min`
  if (h < 48) return `${h} h`
  return `${Math.floor(h / 24)} j ${h % 24} h`
}
