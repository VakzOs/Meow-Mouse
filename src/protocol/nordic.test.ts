import { describe, expect, it } from 'vitest'
import { decodeConfig, decodeNordicStage } from './decode'
import { PulsarMouse, ProtocolError } from './device'
import { MockX2V2 } from './mock'
import { decodeNordicMacro, encodeNordicMacro, macroToNordic, nordicToMacro, NORDIC_MACRO_HELD, encodeNordicColor, NORDIC_FACTORY_BUTTONS, NordicAddr, NordicMouse, buildShortcut, decodeNordicButton, encodeNordicStage, isNordicWritable, nordicButtonWrites, nordicWrites, parseShortcut } from './nordic'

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
    expect(isNordicWritable(0x60, 24)).toBe(true) // 6 boutons
    expect(isNordicWritable(0x78, 4)).toBe(false) // pas de 7e bouton sur la X2 V2
    expect(isNordicWritable(0x2c, 16)).toBe(true) // couleurs des 4 paliers
    expect(isNordicWritable(0x3c, 4)).toBe(false) // pas de 5e palier
    expect(isNordicWritable(0x54, 4)).toBe(false) // 0x54 : rien dans le pilote Bibimbap
    expect(isNordicWritable(0x100, 192)).toBe(true) // raccourcis des 6 boutons
    expect(isNordicWritable(0x1c0, 1)).toBe(false)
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
    await expect(m.writeFlash(0x78, [1, 1, 0, 0x53])).rejects.toThrow(/refusée/)
  })

  it('signale les changements faits sur la souris', async () => {
    const { dev, m } = await open()
    const seen: number[] = []
    m.onEvent = (r) => seen.push(r[5])
    dev.emitEvent(1)
    expect(seen).toEqual([1])
  })
})

describe('X2 V2 : boutons', () => {
  it("lit les boutons d'usine (octets réels)", () => {
    const dev = new MockX2V2()
    expect([0, 1, 2, 3, 4, 5].map((i) => decodeNordicButton(dev.flash, i))).toEqual(NORDIC_FACTORY_BUTTONS)
  })

  it('encode les boutons comme pulsar-mouse-linux', () => {
    expect(nordicButtonWrites(3, { kind: 'mouse', mask: NordicMouse.forward })).toEqual([{ addr: 0x6c, bytes: [0x01, 0x10, 0x00, 0x44] }])
    expect(nordicButtonWrites(5, { kind: 'dpi' })).toEqual([{ addr: 0x74, bytes: [0x02, 0x01, 0x00, 0x52] }])
    expect(nordicButtonWrites(4, { kind: 'off' })).toEqual([{ addr: 0x70, bytes: [0, 0, 0, 0x55] }])
    // Ctrl + C : appui Ctrl, appui C, relâchement C, relâchement Ctrl.
    expect(buildShortcut(0x01, 0x06)).toEqual([4, 0x80, 1, 0, 0x81, 6, 0, 0x41, 6, 0, 0x40, 1, 0, (0x55 - (4 + 0x80 + 1 + 0x81 + 6 + 0x41 + 6 + 0x40 + 1)) & 0xff])
    expect(parseShortcut(buildShortcut(0x05, 0x3a))).toEqual({ mods: 0x05, key: 0x3a })
    const w = nordicButtonWrites(4, { kind: 'key', mods: 0x02, key: 0x04 })
    expect(w[0].addr).toBe(0x180)
    expect(w[0].bytes).toHaveLength(32)
    expect(w[1]).toEqual({ addr: 0x70, bytes: [0x05, 0x01, 0x80, (0x55 - 0x05 - 0x01 - 0x80) & 0xff] })
    expect(() => nordicButtonWrites(6, { kind: 'dpi' })).toThrow()
  })

  it('écrit un raccourci et le relit', async () => {
    const dev = new MockX2V2()
    const m = new PulsarMouse(dev)
    m.timeoutMs = 20
    await m.open()
    m.allowNordicWrites = true
    for (const w of nordicButtonWrites(3, { kind: 'key', mods: 0x01, key: 0x06 })) await m.writeFlash(w.addr, w.bytes)
    for (const w of nordicButtonWrites(4, { kind: 'off' })) await m.writeFlash(w.addr, w.bytes)
    const c = decodeConfig(await m.readConfigImage())
    expect(c.nordicButtons?.[3]).toEqual({ kind: 'key', mods: 0x01, key: 0x06 })
    expect(c.nordicButtons?.[4]).toEqual({ kind: 'off' })
    expect(c.nordicButtons?.[0]).toEqual({ kind: 'mouse', mask: NordicMouse.left })
  })
})

describe('X2 V2 : éclairage', () => {
  it('encode les couleurs comme la souris (octets réels)', () => {
    expect(encodeNordicColor('#00ffff')).toEqual([0x00, 0xff, 0xff, 0x57])
    expect(encodeNordicColor('#0000ff')).toEqual([0x00, 0x00, 0xff, 0x56])
    expect(encodeNordicColor('#ff00ff')).toEqual([0xff, 0x00, 0xff, 0x57])
    expect(() => encodeNordicColor('rouge')).toThrow()
  })

  it('lit la LED actuelle (éteinte, respiration, 128, vitesse 3)', () => {
    const c = decodeConfig(new MockX2V2().flash)
    expect(c.nordicLed).toMatchObject({ on: { value: 0, valid: true }, effect: { value: 2 }, brightness: { value: 0x80 }, speed: { value: 3 } })
    expect(c.dpis.map((d) => d.color)).toEqual(['#00ffff', '#0000ff', '#ff00ff', '#ffffff'])
  })

  it('écrit couleur de palier et LED, relues', async () => {
    const dev = new MockX2V2()
    const m = new PulsarMouse(dev)
    m.timeoutMs = 20
    await m.open()
    m.allowNordicWrites = true
    const w = nordicWrites({ stageColors: [{ stage: 1, color: '#ff8800' }], led: { on: true, breathing: false, brightness: 0xff, speed: 5 } }, cur)
    for (const x of w) await m.writeFlash(x.addr, x.bytes)
    const c = decodeConfig(await m.readConfigImage())
    expect(c.dpis[1].color).toBe('#ff8800')
    expect(c.nordicLed).toMatchObject({ on: { value: 1, valid: true }, effect: { value: 1, valid: true }, brightness: { value: 0xff, valid: true }, speed: { value: 5, valid: true } })
    expect(() => nordicWrites({ led: { brightness: 100 } }, cur)).toThrow()
    expect(() => nordicWrites({ stageColors: [{ stage: 4, color: '#000000' }] }, cur)).toThrow()
  })
})

describe('X2 V2 : macros', () => {
  const ctrlC = [
    { kind: 'down' as const, key: 0xe0 },
    { kind: 'delay' as const, ms: 20 },
    { kind: 'down' as const, key: 0x06 },
    { kind: 'delay' as const, ms: 50 },
    { kind: 'up' as const, key: 0x06 },
    { kind: 'up' as const, key: 0xe0 },
  ]

  it("convertit l'éditeur au format de la souris et retour", () => {
    const ev = macroToNordic(ctrlC)
    expect(ev).toEqual([
      { state: 2, type: 0, value: 1, delay: 20 },
      { state: 2, type: 1, value: 6, delay: 50 },
      { state: 1, type: 1, value: 6, delay: 0 },
      { state: 1, type: 0, value: 1, delay: 0 },
    ])
    expect(nordicToMacro(ev)).toEqual(ctrlC)
    expect(nordicToMacro([{ state: 2, type: 4, value: 1, delay: 0 }])).toBeNull() // clic souris : pas dans l'éditeur
  })

  it('encode le bloc comme le pilote officiel', () => {
    const b = encodeNordicMacro({ name: 'Copier', events: macroToNordic(ctrlC) })
    expect(b).toHaveLength(33 + 5 * 4)
    expect(b.slice(0, 7)).toEqual([6, ...Array.from(new TextEncoder().encode('Copier'))])
    expect(b[7]).toBe(0xff)
    expect(b[31]).toBe(4)
    expect(b.slice(32, 37)).toEqual([0x80, 1, 0, 0, 20]) // appui Ctrl, 20 ms
    expect(b.slice(47, 52)).toEqual([0x40, 1, 0, 0, 0]) // relâchement Ctrl
    const sum = b.slice(31, 52).reduce((a, x) => a + x, 0)
    expect(b[52]).toBe((0x55 - sum) & 0xff)
    expect(() => encodeNordicMacro({ name: '', events: macroToNordic(ctrlC) })).toThrow()
    expect(() => encodeNordicMacro({ name: 'x', events: [] })).toThrow()
  })

  it('écrit une macro sur un bouton et la relit', async () => {
    const dev = new MockX2V2()
    const m = new PulsarMouse(dev)
    m.timeoutMs = 20
    await m.open()
    m.allowNordicWrites = true
    const macro = { name: 'Copier', events: macroToNordic(ctrlC) }
    for (const w of nordicWrites({ macro: { slot: 3, macro, repeat: NORDIC_MACRO_HELD } }, cur)) await m.writeFlash(w.addr, w.bytes)
    const flash = await m.readConfigImage()
    await m.readNordicMacros(flash)
    const c = decodeConfig(flash)
    expect(c.nordicButtons?.[3]).toEqual({ kind: 'macro', repeat: 254 })
    expect(c.nordicMacros?.[3]).toEqual(macro)
    expect(c.nordicMacros?.[4]).toBeNull()
    expect(decodeNordicMacro(flash, 3)?.name).toBe('Copier')
    expect(() => nordicWrites({ macro: { slot: 0, macro, repeat: 1 } }, cur)).toThrow(/gauche/)
    expect(isNordicWritable(0x300 + 0x180 * 6, 1)).toBe(false)
  })
})
