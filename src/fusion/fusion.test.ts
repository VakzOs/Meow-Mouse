import { describe, expect, it } from 'vitest'
import { FeinmannF01, FusionTimeoutError, WriteVerifyError, hasFusionChannel } from './device'
import { MockFeinmannDongle } from './mock'
import { describe as describeB } from './protocol'
import { buildReadFrame, buildWriteFrame, describeBinding, fusionChecksum, normalizeFeatureReply, replyMatches } from './protocol'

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
    expect(s.led).toEqual({ effect: 'Fixe', effectCode: 1, brightness: 128, breatheSpeed: 50 })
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

/** Réponses réelles du dongle d'Eric (diagnostic du 2026-09-26), 24 premiers octets. */
const REAL = {
  dpi: '01 05 84 21 00 00 01 03 06 01 90 01 90 01 02 20 03 20 03 03 b0 04 b0 04',
  color1: '01 05 85 05 00 00 01 01 0a 0a dc 00 00 00 00 20 03 20 03 03 b0 04 b0 04',
  battery: '01 08 81 01 00 00 4a 00 00 00 00 00 00 00 00 20 03 20 03 03 b0 04 b0 04',
  debounce: '01 04 83 03 00 00 00 03 03 00 00 00 00 00 00 00 00 00 00 00 00 00 b0 04',
  lod: '01 07 82 03 00 00 01 02 0a 00 00 00 00 00 00 00 00 00 00 00 00 00 b0 04',
  sleep: '01 08 85 03 00 00 00 84 03 00 00 00 00 00 00 00 00 00 00 00 00 00 b0 04',
  button: '01 04 81 06 00 00 01 0b 09 03 00 00 00 00 00 20 03 20 03 03 b0 04 b0 04',
}

/** Dongle qui rejoue une réponse enregistrée, complétée à 64 octets. */
function replay(hex: string): FeinmannF01 {
  const bytes = new Uint8Array(64)
  bytes.set(hex.split(' ').map((h) => parseInt(h, 16)))
  const dev = new MockFeinmannDongle()
  dev.receiveFeatureReport = async () => new DataView(bytes.buffer.slice(0))
  dev.sendFeatureReport = async () => {}
  return fastMouse(dev).m
}

describe('réponses réelles de la F01', () => {
  it('décode les paliers DPI', async () => {
    const r = await replay(REAL.dpi).dpiStages(1)
    expect(r.active).toBe(3)
    expect(r.count).toBe(6)
    // La trace ne contient que les 3 premiers paliers (24 octets)
    expect(r.stages.slice(0, 3).map((s) => s.x)).toEqual([400, 800, 1200])
  })
  it('décode la couleur du palier 1', async () => {
    expect(await replay(REAL.color1).stageColor(1, 1)).toBe('#0a0adc')
  })
  it('décode batterie, debounce, LOD, veille, bouton DPI', async () => {
    expect(await replay(REAL.battery).batteryLevel()).toBe(74)
    expect(await replay(REAL.debounce).debounceMs()).toBe(3)
    expect(await replay(REAL.lod).lodMm(1)).toBe(1)
    expect(await replay(REAL.sleep).powerSavingSeconds()).toBe(900)
    expect(describeB(await replay(REAL.button).button(0x0b, 1))).toBe('DPI en boucle')
  })
})

describe('écritures', () => {
  function writable() {
    const { m, dev } = fastMouse()
    m.writeSettleMs = 0
    m.verifyDelayMs = 0
    m.writesEnabled = true
    return { m, dev }
  }

  it('refuse toute écriture tant que ce n’est pas autorisé', async () => {
    const { m, dev } = fastMouse()
    await expect(m.setPolling(4000)).rejects.toThrow('Écritures désactivées')
    expect(dev.writes).toHaveLength(0)
  })

  it('trame d’écriture : registre sans bit 7, checksum LE16', () => {
    const f = buildWriteFrame({ cat: 0x01, reg: 0x09, sub: 0x02, profile: 0, payload: [0x40] })
    expect(Array.from(f.subarray(0, 8))).toEqual([0, 1, 9, 2, 0, 0, 0, 0x40])
    expect(f[62] | (f[63] << 8)).toBe(1 + 9 + 2 + 0x40)
    expect(() => buildWriteFrame({ cat: 1, reg: 0x89, sub: 2, profile: 0, payload: [] })).toThrow()
  })

  it('écrit puis vérifie chaque réglage', async () => {
    const { m, dev } = writable()
    expect(await m.setPolling(4000)).toBe(4000)
    expect(dev.state.polling).toBe(0x20)
    expect(await m.setDebounce(5)).toBe(5)
    expect(await m.setMotionSync(true)).toBe(true)
    expect(await m.setAngleSnap(true)).toBe(true)
    expect(await m.setRipple(true)).toBe(true)
    expect(await m.setPowerSaving(600)).toBe(600)
    expect(await m.setLowPowerThreshold(20)).toBe(20)
    expect(await m.setLod(0.7, 1)).toBe(0.7)
    expect(dev.state.lod).toBe(7)
    expect(await m.setActiveStage(4, 1)).toBe(4)
  })

  it('écrit les paliers DPI au format Fusion', async () => {
    const { m, dev } = writable()
    await m.setDpiStages([400, 1600, 32000], 2, 1)
    const w = dev.writes.at(-1)!
    expect(Array.from(w.subarray(1, 4))).toEqual([0x05, 0x04, 0x21])
    expect(Array.from(w.subarray(7, 7 + 2 + 15))).toEqual([
      2, 3,
      1, 0x90, 0x01, 0x90, 0x01,
      2, 0x40, 0x06, 0x40, 0x06,
      3, 0x00, 0x7d, 0x00, 0x7d,
    ])
    expect(dev.state.dpis).toEqual([400, 1600, 32000])
  })

  it('valide les valeurs avant d’envoyer quoi que ce soit', async () => {
    const { m, dev } = writable()
    await expect(m.setPolling(3000)).rejects.toThrow(RangeError)
    await expect(m.setDebounce(16)).rejects.toThrow(RangeError)
    await expect(m.setLod(2.5, 1)).rejects.toThrow(RangeError)
    await expect(m.setDpiStages([40], 1, 1)).rejects.toThrow(RangeError)
    await expect(m.setDpiStages([32010], 1, 1)).rejects.toThrow(RangeError)
    await expect(m.setDpiStages([805], 1, 1)).rejects.toThrow('multiple de 10')
    await expect(m.setDpiStages([400, 800], 3, 1)).rejects.toThrow(RangeError)
    await expect(m.setDpiStages(new Array(7).fill(800), 1, 1)).rejects.toThrow(RangeError)
    await expect(m.setPowerSaving(10)).rejects.toThrow(RangeError)
    expect(dev.writes).toHaveLength(0)
  })

  it('signale une écriture non prise en compte', async () => {
    const { m, dev } = writable()
    dev.sendFeatureReport = (async (id: number, data: BufferSource) => {
      const q = new Uint8Array(data as ArrayBuffer)
      if (!(q[2] & 0x80)) q[7] = 0x08 // la souris « ignore » l'écriture
      return MockFeinmannDongle.prototype.sendFeatureReport.call(dev, id, q)
    }) as typeof dev.sendFeatureReport
    await expect(m.setPolling(4000)).rejects.toThrow(WriteVerifyError)
  })
})

describe('trames d’écriture acceptées par la vraie F01', () => {
  const hex = (b: Uint8Array, n: number) => Array.from(b.subarray(0, n), (x) => x.toString(16).padStart(2, '0')).join(' ')

  it('polling 2000 Hz', () => {
    const f = buildWriteFrame({ cat: 0x01, reg: 0x09, sub: 0x02, profile: 0, payload: [0x10] })
    expect(hex(f, 17)).toBe('00 01 09 02 00 00 00 10 00 00 00 00 00 00 00 00 00')
  })

  it('table des DPI, palier actif 3', async () => {
    const { m, dev } = fastMouse()
    m.writeSettleMs = 0
    m.verifyDelayMs = 0
    m.writesEnabled = true
    await m.setDpiStages([400, 800, 1200, 3200, 6400, 12800], 3, 1)
    expect(hex(dev.writes[0], 48)).toBe(
      '00 05 04 21 00 00 01 03 06 01 90 01 90 01 02 20 03 20 03 03 b0 04 b0 04 04 80 0c 80 0c 05 00 19 00 19 06 00 32 00 32 00 00 00 00 00 00 00 00 00',
    )
  })
})

describe('écritures LED et couleurs', () => {
  function writable() {
    const { m, dev } = fastMouse()
    m.writeSettleMs = 0
    m.verifyDelayMs = 0
    m.writesEnabled = true
    return { m, dev }
  }

  it('couleur d’un palier : [palier, R, V, B]', async () => {
    const { m, dev } = writable()
    expect(await m.setStageColor(3, '#0AC80A', 1)).toBe('#0ac80a')
    expect(Array.from(dev.writes[0].subarray(1, 11))).toEqual([5, 5, 5, 0, 0, 1, 3, 0x0a, 0xc8, 0x0a])
    await expect(m.setStageColor(3, 'vert', 1)).rejects.toThrow(RangeError)
    await expect(m.setStageColor(7, '#000000', 1)).rejects.toThrow(RangeError)
  })

  it('luminosité : [0x01, valeur]', async () => {
    const { m, dev } = writable()
    expect(await m.setBrightness(64, 1)).toBe(64)
    expect(Array.from(dev.writes[0].subarray(1, 9))).toEqual([3, 3, 3, 0, 0, 1, 1, 64])
    await expect(m.setBrightness(256, 1)).rejects.toThrow(RangeError)
  })

  it('effet et vitesse : lecture-modification-écriture, vitesse inversée', async () => {
    const { m, dev } = writable()
    // état simulé : fixe, vitesse brute 50
    expect(await m.setLed({ effectCode: 2 }, 1)).toEqual({ effectCode: 2, breatheSpeed: 50 })
    expect(Array.from(dev.writes[0].subarray(7, 12))).toEqual([1, 2, 0, 0, 50])
    expect(await m.setLed({ breatheSpeed: 80 }, 1)).toEqual({ effectCode: 2, breatheSpeed: 80 })
    expect(dev.state.speedRaw).toBe(20)
    expect(dev.state.effect).toBe(2)
    await expect(m.setLed({ effectCode: 3 }, 1)).rejects.toThrow(RangeError)
  })
})

describe('réaffectation des boutons', () => {
  function writable() {
    const { m, dev } = fastMouse()
    m.writeSettleMs = 0
    m.verifyDelayMs = 0
    m.writesEnabled = true
    return { m, dev }
  }

  it('trame [id, type, a1, a2] et relecture', async () => {
    const { m, dev } = writable()
    expect(await m.setButton(0x04, [9, 1, 0], 1)).toEqual([9, 1, 0])
    expect(Array.from(dev.writes[0].subarray(1, 11))).toEqual([4, 1, 6, 0, 0, 1, 4, 9, 1, 0])
    expect(dev.state.buttons[4]).toEqual([9, 1, 0])
  })

  it('raccourci clavier Ctrl + C', async () => {
    const { m } = writable()
    expect(await m.setButton(0x05, [2, 0x01, 0x06], 1)).toEqual([2, 1, 6])
    expect(describeBinding(2, 0x01, 0x06)).toBe('Ctrl + C')
  })

  it('le clic gauche est verrouillé', async () => {
    const { m, dev } = writable()
    await expect(m.setButton(0x01, [1, 2, 0], 1)).rejects.toThrow('clic gauche')
    await expect(m.setButton(0x01, [0, 0, 0], 1)).rejects.toThrow('clic gauche')
    expect(dev.writes).toHaveLength(0)
  })

  it('refuse les affectations inconnues et les boutons inconnus', async () => {
    const { m, dev } = writable()
    await expect(m.setButton(0x02, [7, 1, 0], 1)).rejects.toThrow(RangeError)
    await expect(m.setButton(0x02, [2, 0, 0xee], 1)).rejects.toThrow(RangeError)
    await expect(m.setButton(0x02, [1, 9, 0], 1)).rejects.toThrow(RangeError)
    await expect(m.setButton(0x07, [1, 2, 0], 1)).rejects.toThrow('Bouton inconnu')
    expect(dev.writes).toHaveLength(0)
  })

  it('remet l’ancienne affectation si la relecture échoue', async () => {
    const { m, dev } = writable()
    const send = dev.sendFeatureReport.bind(dev)
    let first = true
    dev.sendFeatureReport = async (id, data) => {
      const q = new Uint8Array(data as ArrayBuffer)
      if (first && q[2] === 0x01) {
        first = false
        q[8] = 0x02 // la souris enregistre autre chose que demandé
      }
      return send(id, q)
    }
    await expect(m.setButton(0x03, [9, 1, 0], 1)).rejects.toThrow(WriteVerifyError)
    expect(dev.state.buttons[3]).toEqual([1, 3, 0])
  })
})

describe('libellés', () => {
  it('pas de « Bouton Bouton DPI »', async () => {
    const { buttonTitle } = await import('./protocol')
    expect(buttonTitle('Bouton DPI')).toBe('Bouton DPI')
    expect(buttonTitle('Clic droit')).toBe('Bouton Clic droit')
  })
})

describe('rafraîchissement de la batterie', () => {
  it('lit niveau et charge sans remplir le journal', async () => {
    const dev = new MockFeinmannDongle()
    const lines: string[] = []
    const m = new FeinmannF01(dev, (_d, msg) => lines.push(msg))
    m.initialDelayMs = 0
    m.pollIntervalMs = 0
    expect(await m.batteryStatus()).toEqual({ level: 88, charging: false })
    dev.state.charging = 1
    dev.state.battery = 90
    expect(await m.batteryStatus()).toEqual({ level: 90, charging: true })
    expect(lines).toEqual([])
    await m.batteryLevel()
    expect(lines.length).toBeGreaterThan(0)
  })
})
