import { describe, expect, it } from 'vitest'
import { decodeConfig, decodeNordicStage } from './decode'
import { PulsarMouse, ProtocolError } from './device'
import { MockX2V2 } from './mock'
import { NordicAddr, encodeNordicStage, isNordicWritable, nordicWrites } from './nordic'

const cur = { maxRate: 4000, count: 4, active: 2 }

describe('X2 V2 : encodage des réglages', () => {
  it('encode les paliers comme la souris (octets réels)', () => {
    expect(encodeNordicStage(1200)).toEqual([0x17, 0x17, 0x00, 0x27])
    expect(encodeNordicStage(1800)).toEqual([0x23, 0x23, 0x00, 0x0f])
    expect(encodeNordicStage(26000)).toEqual([0x07, 0x07, 0x88, 0xbf])
    for (const d of [50, 400, 12800, 12850, 25600, 26000]) expect(decodeNordicStage(encodeNordicStage(d)).x).toBe(d)
  })

  it('refuse les valeurs impossibles', () => {
    expect(() => encodeNordicStage(425)).toThrow(/pas de 50/)
    expect(() => encodeNordicStage(30000)).toThrow()
    expect(() => nordicWrites({ reportRate: 8000 }, cur)).toThrow(/maximum 4000/)
    expect(() => nordicWrites({ lod: 3 }, cur)).toThrow()
    expect(() => nordicWrites({ debounce: 31 }, cur)).toThrow()
    expect(() => nordicWrites({ sleepSec: 65 }, cur)).toThrow()
    expect(() => nordicWrites({ stages: [] }, cur)).toThrow()
    expect(() => nordicWrites({ active: 4 }, cur)).toThrow()
  })

  it('écrit valeur + checksum, et la veille aux deux adresses', () => {
    expect(nordicWrites({ reportRate: 1000 }, cur)).toEqual([{ addr: 0x00, bytes: [0x01, 0x54] }])
    expect(nordicWrites({ sleepSec: 120 }, cur)).toEqual([
      { addr: NordicAddr.SleepAlt, bytes: [12, 0x49] },
      { addr: NordicAddr.Sleep, bytes: [12, 0x49] },
    ])
  })

  it('moins de paliers : le palier actif reste dans la liste', () => {
    const w = nordicWrites({ stages: [800, 1600] }, cur)
    expect(w).toContainEqual({ addr: NordicAddr.StageCount, bytes: [2, 0x53] })
    expect(w).toContainEqual({ addr: NordicAddr.ActiveStage, bytes: [1, 0x54] })
  })

  it("n'autorise que les adresses de réglages connues", () => {
    expect(isNordicWritable(0x0c, 16)).toBe(true)
    expect(isNordicWritable(0x0c, 17)).toBe(false) // déborderait sur les couleurs
    expect(isNordicWritable(0x60, 4)).toBe(false) // boutons : pas encore
    expect(isNordicWritable(0x1b00, 2)).toBe(false)
  })
})

describe('X2 V2 : écriture sur la souris (simulée)', () => {
  const open = async () => {
    const dev = new MockX2V2()
    const m = new PulsarMouse(dev)
    m.timeoutMs = 20
    await m.open()
    return { dev, m }
  }

  it("refuse d'écrire tant que ce n'est pas autorisé", async () => {
    const { m } = await open()
    await expect(m.writeFlash(0, [1, 0x54])).rejects.toBeInstanceOf(ProtocolError)
  })

  it('écrit les paliers et le polling, relus identiques', async () => {
    const { dev, m } = await open()
    m.allowNordicWrites = true
    for (const w of nordicWrites({ stages: [400, 800, 1600, 3200], active: 1, reportRate: 1000, motionSync: false }, cur)) await m.writeFlash(w.addr, w.bytes)
    const c = decodeConfig(await m.readConfigImage())
    expect(c.dpis.map((d) => d.x)).toEqual([400, 800, 1600, 3200])
    expect(c.dpis.every((d) => d.valid)).toBe(true)
    expect(c.currentDpi.value).toBe(1)
    expect(c.reportRate).toBe(1000)
    expect(c.motionSync).toEqual({ value: 0, valid: true })
    // Les couleurs des paliers (0x2C) ne sont pas touchées.
    expect(Array.from(dev.flash.subarray(0x2c, 0x30))).toEqual([0x00, 0xff, 0xff, 0x57])
  })

  it('refuse une écriture hors des réglages, même autorisée', async () => {
    const { m } = await open()
    m.allowNordicWrites = true
    await expect(m.writeFlash(0x60, [1, 1, 0, 0x53])).rejects.toThrow(/refusée/)
  })

  it('signale les changements faits sur la souris', async () => {
    const { dev, m } = await open()
    const seen: number[] = []
    m.onEvent = (r) => seen.push(r[5])
    dev.emitEvent(1)
    expect(seen).toEqual([1])
  })
})
