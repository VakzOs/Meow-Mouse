import { describe, expect, it } from 'vitest'
import { isNordicModel } from '../model'
import { ATK_VERIFIED, atkLodMm, atkModel, atkOtherChip, atkWritable, atkWrites, decodeAtkStage, encodeAtk3955Stage, isAtkWritable } from './atk'
import { decode3955Stage, decodeConfig } from './decode'
import { PulsarMouse } from './device'
import { MockAtkGhost, MockX2V2 } from './mock'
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

  describe('écriture verrouillée (Ghost Ultimate +, PAW3955 Master)', () => {
    const ghost = atkModel(0x373b, 1, 49)
    const cur = { maxRate: 8000, count: 4, active: 0 }

    it('n’est ouverte que pour le modèle vérifié sur une vraie souris, avec sa table 3955', () => {
      expect([...ATK_VERIFIED]).toEqual(['1,49'])
      expect(atkWritable(ghost, 1, 49, false)).toBe(true)
      expect(atkWritable(ghost, 1, 49, true)).toBe(false) // table 3955 illisible
      expect(atkWritable(atkModel(0x373b, 1, 48), 1, 48, false)).toBe(false) // Ghost EXTREME + : pas vérifiée
      expect(atkWritable(atkModel(0x373b, 1, 24), 1, 24, false)).toBe(false) // autre capteur
    })

    it('encode les paliers comme le pilote ATK et la F01 les relit', () => {
      expect(encodeAtk3955Stage(800)).toEqual([0x1f, 0x03, 0x1f, 0x03, 0x00, 0x11])
      for (const d of [50, 800, 39950, 40000, 50000]) expect(decode3955Stage(encodeAtk3955Stage(d))).toEqual({ x: d, y: d, valid: true })
      expect(encodeAtk3955Stage(40000)[4]).toBe(0x11)
      expect(() => encodeAtk3955Stage(30)).toThrow()
      expect(() => encodeAtk3955Stage(50050)).toThrow()
      expect(() => encodeAtk3955Stage(825)).toThrow(/pas de 50/)
    })

    it('n’écrit que la table 3955 et les réglages communs', () => {
      const w = atkWrites({ stages: [800, 1600], active: 1, reportRate: 8000, debounce: 2, motionSync: true }, cur)
      expect(w.every((x) => isAtkWritable(x.addr, x.bytes.length))).toBe(true)
      expect(w.filter((x) => x.addr >= 6912).map((x) => x.addr)).toEqual([6912, 6918])
      expect(w).toContainEqual({ addr: 2, bytes: [2, 0x53] })
      expect(w).toContainEqual({ addr: 4, bytes: [1, 0x54] })
      // Moins de paliers qu'avant : le palier actif est ramené dans la liste.
      expect(atkWrites({ stages: [800] }, { ...cur, active: 3 })).toContainEqual({ addr: 4, bytes: [0, 0x55] })
      expect(() => atkWrites({ led: { on: true } }, cur)).toThrow(/pas encore géré/)
      expect(() => atkWrites({ stageColors: [] }, cur)).toThrow(/pas encore géré/)
      expect(() => atkWrites({ debounce: 10 }, cur)).toThrow(/Debounce/)
      expect(() => atkWrites({ stages: [800], active: 1 }, cur)).toThrow(/Palier actif/)
      expect(isAtkWritable(0x0c, 4)).toBe(false) // paliers « classiques » (X2 V2)
      expect(isAtkWritable(0x60 + 24, 4)).toBe(false) // au-delà des 6 boutons
      expect(isAtkWritable(0x2c, 4)).toBe(false) // couleurs des paliers
      expect(isAtkWritable(6912 + 48, 1)).toBe(false)
    })

    it('le transport écrit puis relit, et refuse le reste', async () => {
      const mock = new MockX2V2()
      const m = new PulsarMouse(mock)
      await m.open()
      await expect(m.writeFlash(6912, encodeAtk3955Stage(800))).rejects.toThrow(/lecture seule/)
      m.allowAtkWrites = true
      await expect(m.writeFlash(0x2c, [1, 1, 0, 0x53])).rejects.toThrow(/refusée/)
      for (const w of atkWrites({ stages: [800, 40000], active: 1 }, cur)) await m.writeFlash(w.addr, w.bytes)
      const c = decodeConfig(await m.readConfigImage(), 5, 'PAW3955MASTER')
      expect(c.nordicDpi).toBe(false)
      expect(c.dpis.slice(0, 2).map((d) => d.x)).toEqual([800, 40000])
      expect(c.currentDpi.value).toBe(1)
    })

    it('LOD, veille et boutons : encodages du pilote ATK', () => {
      // LOD 1,2 mm = 6 (lu sur la vraie souris) ; veille 1 min = 6 aux deux adresses, capteur en veille actif.
      expect(atkLodMm(6)).toBe(1.2)
      expect(atkWrites({ lod: 6 }, cur)).toEqual([{ addr: 10, bytes: [6, 0x4f] }])
      expect(() => atkWrites({ lod: 12 }, cur)).toThrow(/LOD/)
      expect(atkWrites({ sleepSec: 60 }, cur)).toEqual([
        { addr: 173, bytes: [6, 0x4f] },
        { addr: 181, bytes: [1, 0x54] },
        { addr: 183, bytes: [6, 0x4f] },
      ])
      expect(() => atkWrites({ sleepSec: 600 }, cur)).toThrow(/Veille/)
      // Raccourci Ctrl + C : enregistrement à 0x100 + 32 × bouton, emplacement 05 00 00 (sans adresse).
      const w = atkWrites({ buttons: [{ slot: 3, binding: { kind: 'key', mods: 0x01, key: 0x06 } }] }, cur)
      expect(w.map((x) => x.addr)).toEqual([0x160, 0x6c])
      expect(w[1].bytes).toEqual([0x05, 0, 0, 0x50])
      expect(w.every((x) => isAtkWritable(x.addr, x.bytes.length))).toBe(true)
      expect(atkWrites({ buttons: [{ slot: 4, binding: { kind: 'mouse', mask: 0x10 } }] }, cur)).toEqual([{ addr: 0x70, bytes: [1, 0x10, 0, 0x44] }])
      expect(() => atkWrites({ buttons: [{ slot: 3, binding: { kind: 'macro', repeat: 1 } }] }, cur)).toThrow(/pas encore gérée/)
    })

    it('relit un raccourci écrit, avec ou sans adresse dans l’emplacement', async () => {
      const mock = new MockAtkGhost()
      const m = new PulsarMouse(mock)
      await m.open()
      m.allowAtkWrites = true
      for (const w of atkWrites({ buttons: [{ slot: 3, binding: { kind: 'key', mods: 0x01, key: 0x06 } }], lod: 3, sleepSec: 300 }, cur)) await m.writeFlash(w.addr, w.bytes)
      const c = decodeConfig(await m.readConfigImage(), 5, 'PAW3955MASTER')
      expect(c.nordicButtons?.[3]).toEqual({ kind: 'key', mods: 0x01, key: 0x06 })
      expect(c.nordicButtons?.[0]).toEqual({ kind: 'mouse', mask: 0x01 })
      expect(c.lod.value).toBe(3)
      expect(c.sleepTime.value).toBe(30)
    })
  })
})
