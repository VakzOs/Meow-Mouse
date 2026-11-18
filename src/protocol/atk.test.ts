import { describe, expect, it } from 'vitest'
import { isNordicModel } from '../model'
import { atkModel, atkOtherChip, decodeAtkStage } from './atk'
import { blockChecksum } from './frame'

const stage = (x: number, y: number, flags: number) => {
  const b = [x, y, flags, 0]
  b[3] = blockChecksum(b)
  return b
}

describe('souris ATK (protocole Compx)', () => {
  it('reconnaît les Ghost derrière le vendor ID ATK seulement', () => {
    expect(atkModel(0x373b, 1, 24)).toEqual({ name: 'ATK Ghost Ultimate', sensor: 'PAW3950Ultra' })
    expect(atkModel(0x373b, 1, 48)?.sensor).toBe('PAW3955MASTER')
    expect(atkModel(0x3554, 1, 24)).toBeNull()
    expect(atkModel(0x373b, 9, 9)).toBeNull()
  })

  it('ne prend pas une ATK de MID 10 pour une X2 V2 (écriture refusée)', () => {
    expect(isNordicModel(10, 0x3554)).toBe(true)
    expect(isNordicModel(10, 0x373b)).toBe(false)
  })

  // Valeurs obtenues en appliquant à la main l'encodage du pilote ATK Hub (PAW3950 Ultra).
  it('décode les paliers du PAW3950 Ultra : pas de 10, plage haute, valeur doublée', () => {
    expect(decodeAtkStage(stage(79, 79, 0), 'PAW3950Ultra')).toEqual({ x: 800, y: 800, valid: true })
    expect(decodeAtkStage(stage(0xe7, 0xe7, 0b11001100), 'PAW3950Ultra')).toMatchObject({ x: 10000, y: 10000 })
    expect(decodeAtkStage(stage(199, 199, 0b00100010), 'PAW3950Ultra')).toMatchObject({ x: 20000, y: 20000 })
    expect(decodeAtkStage(stage(219, 79, 0b00000011), 'PAW3950Ultra')).toMatchObject({ x: 42000, y: 800 })
  })

  it('décode les capteurs à pas de 50 et signale ceux qui passent par une table', () => {
    expect(decodeAtkStage(stage(15, 31, 0), 'PAW3395')).toMatchObject({ x: 800, y: 1600 })
    expect(decodeAtkStage(stage(0x07, 0x07, 0b01000100), 'PAW3950')).toMatchObject({ x: 13200, y: 13200 })
    expect(decodeAtkStage(stage(15, 15, 0), 'PAW3311')).toBeNull()
    expect(decodeAtkStage([79, 79, 0, 0], 'PAW3950Ultra')?.valid).toBe(false)
  })

  it('repère les ATK d’une autre puce à la page d’usage HID', () => {
    expect(atkOtherChip({ vendorId: 0x373b, collections: [{ usagePage: 1 }, { usagePage: 0xff05 }] })).toBe('BitMouse ou Evision')
    expect(atkOtherChip({ vendorId: 0x373b, collections: [{ usagePage: 0xff04 }] })).toBeNull()
    expect(atkOtherChip({ vendorId: 0x3554, collections: [{ usagePage: 0xff05 }] })).toBeNull()
  })
})
