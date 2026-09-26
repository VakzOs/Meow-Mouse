import { describe, expect, it } from 'vitest'
import { Addr, Cmd } from './constants'
import {
  decode3955Stage,
  decodeConfig,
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
