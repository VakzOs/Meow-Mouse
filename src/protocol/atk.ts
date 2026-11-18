// Souris ATK (vendor ID 0x373B) sur le protocole Compx, le même que Bibimbap.
// Reconstitué en lisant le pilote web ATK Hub, voir docs/PROTOCOLE-ATK.md.
// Lecture seule : rien ici n'est encore vérifié sur une vraie souris.

import { ATK_MODELS } from './atkModels'
import { blockChecksum } from './frame'

export const ATK_VENDOR_ID = 0x373b

export interface AtkModel {
  name: string
  sensor: string
}

/** Modèle ATK reconnu d'après la poignée de main, seulement derrière le vendor ID ATK. */
export function atkModel(vendorId: number, cid: number, mid: number): AtkModel | null {
  const m = vendorId === ATK_VENDOR_ID ? ATK_MODELS[`${cid},${mid}`] : undefined
  return m ? { name: m[0], sensor: m[1] } : null
}

/** Capteurs dont le palier DPI se calcule (les autres passent par une table du pilote, non reprise). */
const LINEAR = ['PAW3950', 'PAW3950DM', 'PAW3395Ultra', 'PAW3395']
export const atkDpiKnown = (sensor: string) => sensor === 'PAW3955MASTER' || sensor === 'PAW3950Ultra' || sensor === 'CORE26K' || LINEAR.includes(sensor)

/**
 * Palier DPI « classique » d'une ATK : [x, y, drapeaux, checksum] à 0x0C + 4 × i.
 * Drapeaux : bits 2-3 et 6-7 = poids forts de x et y ; bits 0 et 4 = valeur doublée ;
 * bits 1 et 5 = plage haute. null si le capteur n'a pas de formule connue.
 */
export function decodeAtkStage(block: ArrayLike<number>, sensor: string): { x: number; y: number; valid: boolean } | null {
  const f = block[2]
  const axis = (lo: number, shift: number): number | null => {
    const raw = lo | (((f >> (shift + 2)) & 3) << 8)
    const high = (f >> (shift + 1)) & 1
    let dpi: number
    // PAW3950 Ultra : pas de 10 jusqu'à 10 000, puis de 50 à partir de 10 050.
    if (sensor === 'PAW3950Ultra') dpi = high ? raw * 50 + 10050 : (raw + 1) * 10
    else if (sensor === 'CORE26K') dpi = (raw + 1) * (high ? 100 : 50)
    else if (LINEAR.includes(sensor)) dpi = (raw + 1) * 50
    else return null
    return (f >> shift) & 1 ? dpi * 2 : dpi
  }
  const x = axis(block[0], 0)
  const y = axis(block[1], 4)
  return x === null || y === null ? null : { x, y, valid: blockChecksum(block) === block[3] }
}

/** Puces ATK qui parlent un autre protocole que le nôtre (page d'usage HID du canal de réglages). */
const OTHER_CHIPS: Record<number, string> = { 0xff05: 'BitMouse ou Evision', 0xff10: 'Holtek', 0xffa0: 'Hechi' }

/** Nom de la puce si cet appareil ATK n'est pas une souris Compx, sinon null. */
export function atkOtherChip(device: { vendorId: number; collections: readonly { usagePage?: number }[] }): string | null {
  if (device.vendorId !== ATK_VENDOR_ID) return null
  const page = device.collections.map((c) => c.usagePage ?? 0).find((p) => p in OTHER_CHIPS)
  return page === undefined ? null : OTHER_CHIPS[page]
}
