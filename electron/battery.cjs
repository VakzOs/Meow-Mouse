// Alertes de batterie faible : une seule alerte par seuil (à 20 %, puis à 10 %),
// réarmée quand la souris charge ou remonte nettement au-dessus du seuil.
const BATTERY_ALERTS = [10, 20]

/** Renvoie le seuil à signaler (10 ou 20) ou null ; met à jour `alerted`. */
function batteryAlert(alerted, level, charging) {
  if (level == null) return null
  for (const t of BATTERY_ALERTS) if (charging || level >= t + 3) alerted.delete(t)
  if (charging) return null
  // À 20 % et à 10 % pile (pas seulement en dessous).
  const t = BATTERY_ALERTS.find((x) => level <= x && !alerted.has(x))
  if (t === undefined) return null
  // Seul le seuil le plus bas atteint est signalé ; ceux au-dessus sont considérés comme vus.
  BATTERY_ALERTS.filter((x) => x >= t).forEach((x) => alerted.add(x))
  return t
}

module.exports = { batteryAlert }
