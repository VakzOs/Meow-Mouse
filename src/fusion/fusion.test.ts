import { describe, expect, it } from 'vitest'
import { FeinmannF01, FusionTimeoutError, hasFusionChannel } from './device'
import { MockFeinmannDongle } from './mock'
import { buildReadFrame, describeBinding, fusionChecksum, normalizeFeatureReply, replyMatches } from './protocol'

function fastMouse(dev = new MockFeinmannDongle()) {
  const m = new FeinmannF01(dev)
  m.initialDelayMs = 0
  m.pollIntervalMs = 0
  return { m, dev }
}

describe('trames Fusion', () => {
  it('construit une lecture (bit 7 du registre) avec checksum LE16', () => {
    const f = buildReadFrame({ cat: 0x01, reg: 0x09, sub: 0x02, profile: 0 })
    expect(f.length).toBe(64)
    expect(Array.from(f.subarray(0, 7))).toEqual([0, 0x01, 0x89, 0x02, 0, 0, 0])
    // 0x01 + 0x89 + 0x02 = 0x8c
    expect(f[62]).toBe(0x8c)
    expect(f[63]).toBe(0)
    expect(fusionChecksum(f)).toBe(0x8c)
  })

  it('reste une lecture même si le registre a déjà le bit 7', () => {
    expect(buildReadFrame({ cat: 5, reg: 0x84, sub: 0x15 })[2]).toBe(0x84)
  })

  it('checksum sur 16 bits', () => {
    const f = buildReadFrame({ cat: 0xff, reg: 0x7f, sub: 0xff, profile: 6, payload: new Array(55).fill(0xff) })
    const sum = 0xff + 0xff + 0xff + 6 + 55 * 0xff
    expect(f[62] | (f[63] << 8)).toBe(sum & 0xffff)
  })

  it('filtre les réponses périmées', () => {
    const q = { cat: 0x05, reg: 0x05, sub: 0x05, profile: 2, expectEcho: 3 }
    const r = new Uint8Array(64)
    r.set([0x01, 0x05, 0x85, 0x05, 0, 0, 2, 3])
    expect(replyMatches(r, q)).toBe(true)
    expect(replyMatches(Object.assign(r.slice(), { 7: 2 }), q)).toBe(false) // autre palier
    expect(replyMatches(Object.assign(r.slice(), { 6: 1 }), q)).toBe(false) // autre profil
    expect(replyMatches(Object.assign(r.slice(), { 0: 0x02 }), q)).toBe(false) // pas prête
    expect(replyMatches(Object.assign(r.slice(), { 2: 0x84 }), q)).toBe(false) // autre registre
  })

  it('retire le report ID ajouté en tête', () => {
    const buf = new Uint8Array(65)
    buf[1] = 0x01
    expect(normalizeFeatureReply(new DataView(buf.buffer)).length).toBe(64)
    expect(normalizeFeatureReply(new DataView(buf.buffer))[0]).toBe(0x01)
  })

  it('décrit les affectations', () => {
    expect(describeBinding(1, 1, 0)).toBe('Clic gauche')
    expect(describeBinding(9, 3, 0)).toBe('DPI en boucle')
    expect(describeBinding(2, 0x01, 0x06)).toBe('Ctrl + C')
    expect(describeBinding(0x0d, 0xe9, 0)).toBe('Volume +')
  })
})

describe('FeinmannF01 (dongle simulé)', () => {
  it('repère le canal de commande (page 0xFFFF + rapport feature)', () => {
    expect(hasFusionChannel(new MockFeinmannDongle())).toBe(true)
    const dev = new MockFeinmannDongle()
    expect(hasFusionChannel({ collections: dev.collections.slice(0, 2) })).toBe(false)
  })

  it('lit toute la configuration', async () => {
    const { m } = fastMouse()
    await m.open()
    const s = await m.readAll()
    expect(s.errors).toEqual([])
    expect(s.activeProfile).toBe(1)
    expect(s.battery).toEqual({ level: 88, charging: false })
    expect(s.pollingHz).toBe(1000)
    expect(s.debounceMs).toBe(2)
    expect(s.lodMm).toBe(1)
    expect(s.powerSavingSeconds).toBe(300)
    expect(s.dpi.active).toBe(2)
    expect(s.dpi.stages.map((d) => d.x)).toEqual([400, 800, 1600, 3200, 6400, 12800])
    expect(s.dpi.stages[0].color).toBe('#ff0000')
    expect(s.led).toEqual({ effect: 'Fixe', brightness: 128, breatheSpeed: 50 })
    expect(s.buttons.map((b) => b.binding)).toEqual([
      'Clic gauche', 'Clic droit', 'Clic molette', 'Suivant', 'Précédent', 'DPI en boucle',
    ])
  })

  it("ne fait que des lectures", async () => {
    const { m, dev } = fastMouse()
    await m.readAll()
    expect(dev.sent.length).toBeGreaterThan(20)
    for (const f of dev.sent) expect(f[2] & 0x80).toBe(0x80)
  })

  it('lit les étages du profil actif', async () => {
    const dev = new MockFeinmannDongle()
    dev.profile = 3
    const { m } = fastMouse(dev)
    const s = await m.readAll()
    expect(s.activeProfile).toBe(3)
    expect(dev.sent.filter((f) => f[1] === 5).every((f) => f[6] === 3)).toBe(true)
  })

  it('supporte un report ID en tête des réponses', async () => {
    const dev = new MockFeinmannDongle()
    dev.prefixReportId = true
    const { m } = fastMouse(dev)
    expect(await m.pollingHz()).toBe(1000)
  })

  it('attend plusieurs « pas prêt »', async () => {
    const dev = new MockFeinmannDongle()
    dev.notReadyPolls = 5
    const { m } = fastMouse(dev)
    expect(await m.batteryLevel()).toBe(88)
  })

  it('abandonne si la souris ne répond pas', async () => {
    const dev = new MockFeinmannDongle()
    dev.notReadyPolls = Infinity
    const { m } = fastMouse(dev)
    m.timeoutMs = 20
    await expect(m.readAll()).rejects.toThrow(FusionTimeoutError)
  })
})
