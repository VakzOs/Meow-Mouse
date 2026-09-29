import { describe, expect, it } from 'vitest'
import { Addr, Cmd } from './constants'
import {
  decode3955Stage,
  decodeConfig,
  decodeNordicStage,
  decodeReportRate,
  encode3955Stage,
  encodeReportRate,
} from './decode'
import { PulsarMouse, ProtocolError, hasConfigChannel } from './device'
import { buildFrame, checksum, isValidFrame } from './frame'
import { MockF01 } from './mock'

describe('trames', () => {
  it('la somme des octets + report ID vaut 0x55', () => {
    const f = buildFrame({ cmd: Cmd.ReadFlashData, addr: 6912, len: 10 })
    const sum = f.reduce((a, b) => a + b, 8)
    expect(sum & 0xff).toBe(0x55)
    expect(isValidFrame(f)).toBe(true)
  })

  it('reproduit le calcul du pilote officiel (85 - somme - 8)', () => {
    // Trame « DeviceOnLine » vide : 3 + 0... → 0x55 - 3 - 8 = 0x4a
    const f = buildFrame({ cmd: Cmd.DeviceOnLine })
    expect(f[15]).toBe(0x4a)
    expect(checksum(f)).toBe(0x4a)
  })

  it('encode adresse big-endian et longueur', () => {
    const f = buildFrame({ cmd: Cmd.ReadFlashData, addr: 0x1b00, len: 6 })
    expect(Array.from(f.subarray(0, 5))).toEqual([8, 0, 0x1b, 0x00, 6])
  })

  it('refuse plus de 10 octets de données', () => {
    expect(() => buildFrame({ cmd: 7, data: new Array(11).fill(0) })).toThrow()
  })
})

describe('décodage', () => {
  it('polling', () => {
    for (const hz of [125, 250, 500, 1000, 2000, 4000, 8000]) {
      expect(decodeReportRate(encodeReportRate(hz))).toBe(hz)
    }
    expect(encodeReportRate(8000)).toBe(64)
    expect(encodeReportRate(125)).toBe(8)
  })

  it('DPI 3955 : aller-retour sur toute la plage', () => {
    for (const [x, y] of [[50, 50], [400, 800], [1234, 42000], [42002, 84000], [30000, 50000]]) {
      const b = encode3955Stage(x, y)
      expect(decode3955Stage(b)).toEqual({ x, y, valid: true })
    }
  })

  it('DPI 3955 : utilise les bits hauts au-delà de 65536', () => {
    const b = encode3955Stage(42000, 42000) // brut 41999 < 65536
    expect(b[4] & 0b1100).toBe(0)
    expect(() => encode3955Stage(42001, 42001)).toThrow()
  })

  it('config par défaut du simulateur', () => {
    const m = new MockF01()
    const c = decodeConfig(m.flash)
    expect(c.reportRate).toBe(1000)
    expect(c.dpis.slice(0, 6).map((d) => d.x)).toEqual([400, 800, 1600, 3200, 6400, 12800])
    expect(c.dpis[0].color).toBe('#34f8f2')
    expect(c.debounce).toEqual({ value: 2, valid: true })
    expect(c.keys[0].label).toBe('Clic gauche')
    expect(c.keys[4].label).toBe('Suivant')
    expect(c.angleTune.valid).toBe(false)
  })
})

describe('PulsarMouse (simulateur)', () => {
  it('repère le canal de configuration', () => {
    expect(hasConfigChannel(new MockF01())).toBe(true)
  })

  it('lit identité, batterie, versions et configuration', async () => {
    const dev = new MockF01()
    const mouse = new PulsarMouse(dev)
    await mouse.open()
    const info = await mouse.handshake()
    expect(info).toMatchObject({ mid: 101, maxReportRate: 8000, wired: false })
    expect(await mouse.setOnline(1)).toBe(true)
    expect(await mouse.battery()).toEqual({ level: 87, charging: false, voltageMv: 4050 })
    expect(await mouse.firmwareVersion()).toBe('v5.09')
    const flash = await mouse.readConfigImage()
    expect(Array.from(flash.subarray(0, 256))).toEqual(Array.from(dev.flash.subarray(0, 256)))
    expect(decodeConfig(flash).dpis[3].x).toBe(3200)
    await mouse.close()
  })

  it("n'envoie jamais d'écriture", async () => {
    const dev = new MockF01()
    const mouse = new PulsarMouse(dev)
    await mouse.open()
    await expect(mouse.request({ cmd: Cmd.WriteFlashData, addr: Addr.LOD, data: [2, 0x53] })).rejects.toThrow(ProtocolError)
    await expect(mouse.request({ cmd: Cmd.EnterUsbUpdateMode })).rejects.toThrow(ProtocolError)
    await expect(mouse.request({ cmd: Cmd.ClearSetting })).rejects.toThrow(ProtocolError)
    expect(dev.sent).toHaveLength(0)
  })

  it('abandonne proprement sans réponse', async () => {
    const dev = new MockF01()
    dev.sendReport = async () => {}
    const mouse = new PulsarMouse(dev)
    mouse.timeoutMs = 5
    mouse.retries = 2
    await mouse.open()
    await expect(mouse.battery()).rejects.toThrow('Pas de réponse')
  })
})

describe('souris « Nordic » (X2 V2)', () => {
  // Réglages lus sur la X2 V2 d'Eric (MID 10, dongle 4K 3554:F509), diagnostic du 2026-09-29.
  const SETTINGS =
    '20 35 04 51 02 53 00 55 00 55 01 54 17 17 00 27 1f 1f 00 17 23 23 00 0f 07 07 88 bf 3f 3f 00 d7 3f 3f 00 d7 3f 3f 00 d7 3f 3f 00 d7 00 ff ff 57 00 00 ff 56 ff 00 ff 57 ff ff ff 58 ff ff ff 58 ff ff ff 58 ff ff ff 58 ff ff ff 58 02 53 80 d5 03 52 00 55 ff 00 ff 57 00 55 80 d5 03 52 00 55 01 01 00 53 01 02 00 52 01 04 00 50 01 08 00 4c 01 10 00 44 02 01 00 52 01 08 00 4c 01 10 00 44 07 00 00 4e 08 04 00 49 04 0a 03 44 00 00 00 55 00 00 00 55 00 00 00 55 00 00 00 55 00 00 00 55 01 ff 00 ff 07 09 46 00 55 03 52 01 54 06 4f 00 55 00 55 00 55 00 55 06 4f 01 54 0a 4b'
  const flash = new Uint8Array(Addr.Sensor3955Dpi + 48).fill(0xff)
  flash.set(SETTINGS.split(' ').map((h) => parseInt(h, 16)))

  it('lit les paliers DPI au format Nordic', () => {
    const c = decodeConfig(flash)
    expect(c.nordicDpi).toBe(true)
    expect(c.dpis.map((d) => [d.x, d.valid])).toEqual([[1200, true], [1600, true], [1800, true], [26000, true]])
    expect(c.maxDpiStage.value).toBe(4)
    expect(c.currentDpi.value).toBe(2)
    expect(c.reportRate).toBe(4000)
    expect(c.sleepTime).toEqual({ value: 6, valid: true })
  })

  it('décode un palier', () => {
    expect(decodeNordicStage([0x07, 0x07, 0x00, 0x55 - 14])).toMatchObject({ x: 400, valid: true })
    expect(decodeNordicStage([0x07, 0x07, 0x88, 0xbf])).toMatchObject({ x: 26000, valid: true })
    expect(decodeNordicStage([0x07, 0x07, 0x88, 0x00]).valid).toBe(false)
  })
})
