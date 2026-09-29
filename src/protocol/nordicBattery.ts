// Batterie des souris du protocole Bibimbap (X2 V2…), comme le pilote officiel :
// pourcentage calculé depuis la tension (table de 21 points, pas de 5 %), puis
// lissé pour ne pas sauter d'une lecture à l'autre. Le chiffre brut renvoyé par
// la souris bouge trop (30, 35, 30 %… d'une lecture à l'autre).

/** Tension (mV) de 0 % à 100 % par pas de 5 % (pilote Bibimbap). */
export const BATTERY_MV = [3050, 3420, 3480, 3540, 3600, 3660, 3720, 3760, 3800, 3840, 3880, 3920, 3940, 3960, 3980, 4000, 4020, 4040, 4060, 4080, 4110]

/** Pourcentage d'après la tension, interpolé entre les points de la table. */
export function levelFromVoltage(mv: number, charging: boolean): number {
  if (mv >= BATTERY_MV[BATTERY_MV.length - 1]) return charging ? 99 : 100
  if (mv <= BATTERY_MV[0]) return 0
  const i = BATTERY_MV.findIndex((v) => mv < v)
  const lo = BATTERY_MV[i - 1]
  const hi = BATTERY_MV[i]
  return Math.round(5 * (i - 1) + (5 * (mv - lo)) / (hi - lo))
}

export interface ShownBattery {
  level: number
  /** ms (Date.now) */
  at: number
}

/** Baisse et hausse maximales par seconde (pilote Bibimbap : 0,014 et 0,028 %/s). */
const DOWN_PER_S = 0.014
/** Surestimation de la mesure pendant la charge (points de %). */
const CHARGE_OFFSET = 10
const UP_PER_S = 0.028

/**
 * Niveau affiché : repart de la mesure après 30 min sans lecture ; sinon suit la
 * mesure sans dépasser ces vitesses, et ne remonte pas hors charge (ni ne baisse
 * en charge, où la mesure est corrigée de la surtension). Une mesure à moins
 * d'une minute de la précédente ne change rien.
 */
export function smoothLevel(prev: ShownBattery | null, measured: number, charging: boolean, now: number): number {
  if (!prev) return measured
  const dt = Math.max(0, (now - prev.at) / 1000)
  if (dt > 1800) return measured
  if (dt < 60) return prev.level
  // En charge, la tension (donc la mesure) est gonflée d'environ 10 points :
  // le pilote Pulsar ne monte que si la mesure dépasse l'affichage de plus de 10.
  const target = charging ? Math.max(prev.level, measured - CHARGE_OFFSET) : Math.min(prev.level, measured)
  const lo = prev.level - DOWN_PER_S * dt
  const hi = prev.level + UP_PER_S * dt
  return Math.round(Math.min(hi, Math.max(lo, target)))
}
