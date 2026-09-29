// Batterie des souris du protocole Bibimbap (X2 V2…) : comme pour la F01, on
// affiche le pourcentage donné par la souris elle-même. Seul filtre : ses
// petits tremblements d'une lecture à l'autre (30, 35, 30 %…) sont ignorés.
// (Un calcul d'après la tension, lissé à vitesse plafonnée comme le pilote web
// Pulsar, a été essayé en 0.33.2–0.33.4 : il inventait une courbe, abandonné.)

export interface ShownBattery {
  level: number
  /** ms (Date.now) */
  at: number
}

/** En dessous de cet écart (points de %), un mouvement « à contre-sens » est un tremblement. */
const JITTER = 10

/**
 * Niveau affiché : celui de la souris, sauf une petite remontée hors charge ou
 * une petite baisse en charge (tremblement), qui laisse la valeur précédente.
 * Après 30 min sans lecture, on reprend la mesure telle quelle.
 */
export function stableLevel(prev: ShownBattery | null, measured: number, charging: boolean, now: number): number {
  if (!prev || now - prev.at > 30 * 60_000) return measured
  const d = measured - prev.level
  if (!charging && d > 0 && d < JITTER) return prev.level
  if (charging && d < 0 && -d < JITTER) return prev.level
  return measured
}
