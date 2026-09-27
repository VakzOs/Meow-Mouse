// Événements envoyés d'eux-mêmes par le dongle Feinmann (sans requête) :
// changement de palier DPI et qualité du signal sans fil. Ils arrivent en
// rapport d'entrée 5 sur l'interface « souris » du dongle (collection
// page 0x01, usage 0), pas sur l'interface de commande Fusion.
// Source : pulsar-mouse-linux, drivers/feinmann8k.py (parse_hidraw_event).

export const EVENT_REPORT_ID = 0x05

export type DongleEvent = { kind: 'dpi'; stage: number; dpi: number } | { kind: 'signal'; percent: number }

/** `data` : octets du rapport, sans l'identifiant (WebHID). */
export function parseDongleEvent(reportId: number, data: Uint8Array): DongleEvent | null {
  if (reportId !== EVENT_REPORT_ID) return null
  if (data[0] === 0x05 && data.length >= 4) return { kind: 'dpi', stage: data[1], dpi: data[2] | (data[3] << 8) }
  if (data[0] === 0x0d && data.length >= 2) return { kind: 'signal', percent: data[1] }
  return null
}

/** Interface du dongle qui porte ces événements. */
export function hasEventChannel(d: { collections: readonly HIDCollectionInfo[] }): boolean {
  return d.collections.some((c) => c.usagePage === 0x01 && c.inputReports?.some((r) => r.reportId === EVENT_REPORT_ID))
}
