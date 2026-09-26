import type { FeatureHidLike } from './device'
import { FUSION_REPORT_SIZE, fusionChecksum } from './protocol'
import { encodeMacro, encodeName, keyStroke } from './macro'

function defaultState() {
  return {
    battery: 88,
    charging: 0,
    polling: 0x08,
    debounce: 2,
    motionSync: 0,
    angle: 0,
    ripple: 0,
    lowPower: 10,
    powerSaving: 300,
    lod: 10,
    dpis: [400, 800, 1600, 3200, 6400, 12800],
    activeStage: 2,
    colors: [[255, 0, 0], [0, 0, 255], [0, 255, 0], [255, 255, 0], [0, 255, 255], [255, 0, 255]],
    brightness: 128,
    effect: 1,
    speedRaw: 50,
    buttons: { 1: [1, 1, 0], 2: [1, 2, 0], 3: [1, 3, 0], 4: [1, 4, 0], 5: [1, 5, 0], 11: [9, 3, 0] } as Record<number, number[]>,
  }
}

export type MockState = ReturnType<typeof defaultState>

/**
 * Faux dongle Feinmann 8K : répond « pas prêt » (0x02) au premier
 * GET_REPORT, puis la vraie réponse, comme le matériel.
 */
export class MockFeinmannDongle implements FeatureHidLike {
  opened = false
  readonly vendorId = 0x3710
  readonly productId = 0x5404
  readonly productName = 'Feinmann 8K Dongle (simulé)'
  readonly collections = [
    { usagePage: 0x000c, usage: 1, inputReports: [{ reportId: 2 }], outputReports: [], featureReports: [] },
    { usagePage: 0xffff, usage: 1, inputReports: [{ reportId: 0 }], outputReports: [{ reportId: 0 }], featureReports: [] },
    { usagePage: 0xffff, usage: 1, inputReports: [], outputReports: [], featureReports: [{ reportId: 0 }] },
  ] as unknown as HIDCollectionInfo[]

  readonly sent: Uint8Array[] = []
  /** Nombre de « pas prêt » avant chaque réponse. */
  notReadyPolls = 1
  /** Préfixer les réponses du report ID (comportement possible de Chrome). */
  prefixReportId = false

  profile = 1

  /** Réglages de chacun des 6 profils (index 1 à 6). */
  readonly profiles: MockState[] = Array.from({ length: 7 }, () => defaultState())

  /** Réglages du profil actif. */
  get state(): MockState {
    return this.profiles[this.profile]
  }

  /** Profil visé par une trame : octet 6, ou le profil actif si 0. */
  private stateFor(profileByte: number): MockState {
    return this.profiles[profileByte >= 1 && profileByte <= 6 ? profileByte : this.profile]
  }

  private pending: Uint8Array | null = null
  private polls = 0

  async open() { this.opened = true }
  async close() { this.opened = false }

  async sendFeatureReport(_id: number, data: BufferSource) {
    const q = new Uint8Array(data as ArrayBuffer).slice()
    this.sent.push(q)
    this.pending = this.answer(q)
    this.polls = 0
  }

  async receiveFeatureReport(): Promise<DataView> {
    let r: Uint8Array
    if (!this.pending || this.polls++ < this.notReadyPolls) {
      r = new Uint8Array(FUSION_REPORT_SIZE)
      r[0] = 0x02
    } else r = this.pending
    if (this.prefixReportId) {
      const p = new Uint8Array(FUSION_REPORT_SIZE + 1)
      p.set(r, 1)
      r = p
    }
    return new DataView(r.buffer.slice(0))
  }

  /** Écritures reçues (catégorie, registre, sous-registre, profil, données). */
  readonly writes: Uint8Array[] = []

  /** Macros stockées (numéro → flux et nom). */
  readonly macros = new Map<number, { data: number[]; name: number[]; length: number }>()

  /** Souris du mode démo : une macro « TEST » déjà enregistrée. */
  static demo(): MockFeinmannDongle {
    const d = new MockFeinmannDongle()
    const data = [...encodeMacro([0x17, 0x08, 0x16, 0x17].flatMap((k) => keyStroke(k, 100, 101)))]
    d.macros.set(1, { data, name: [...encodeName('TEST')], length: data.length })
    return d
  }

  private macroFor(id: number) {
    let m = this.macros.get(id)
    if (!m) this.macros.set(id, (m = { data: [], name: [], length: 0 }))
    return m
  }

  private applyWrite(q: Uint8Array) {
    const s = this.stateFor(q[6])
    this.writes.push(q)
    const key = `${q[1]}:${q[2]}:${q[3]}`
    const d = q.subarray(7)
    if (q[1] === 6 && q[2] === 6) {
      const m = this.macroFor(q[6])
      const off = (q[7] << 8) | q[8]
      Array.from(q.subarray(12, 12 + q[3] - 6)).forEach((b, i) => (m.data[off + i] = b))
      return
    }
    switch (key) {
      case '2:6:1': if (q[6] >= 1 && q[6] <= 6) this.profile = q[6]; break
      case '6:4:2': this.macros.set(q[6], { data: [], name: [], length: 0 }); break
      case '6:3:6': this.macroFor(q[6]).length = (q[7] << 8) | q[8]; break
      case '6:5:58': this.macroFor(q[6]).name = Array.from(q.subarray(12, 12 + ((q[9] << 8) | q[10]))); break
      case '1:9:2': s.polling = d[0]; break
      case '4:3:3': s.debounce = d[0]; break
      case '7:5:2': s.motionSync = d[0]; break
      case '7:4:2': s.angle = d[0]; break
      case '7:3:2': s.ripple = d[0]; break
      case '8:8:2': s.lowPower = d[0]; break
      case '8:5:3': s.powerSaving = d[0] | (d[1] << 8); break
      case '7:2:3': s.lod = d[1]; break
      case '5:1:2': s.activeStage = d[0]; break
      case '5:5:5': s.colors[d[0] - 1] = [d[1], d[2], d[3]]; break
      case '4:1:6': s.buttons[d[0]] = d[1] >= 4 && d[1] <= 6 ? [d[1], d[2], d[3], d[4]] : [d[1], d[2], d[3]]; break
      case '3:3:3': s.brightness = d[1]; break
      case '3:4:15': s.effect = d[1]; s.speedRaw = d[4]; break
      case '5:4:33': {
        s.activeStage = d[0]
        s.dpis = Array.from({ length: d[1] }, (_, i) => d[2 + 5 * i + 1] | (d[2 + 5 * i + 2] << 8))
        break
      }
    }
  }

  private answer(q: Uint8Array): Uint8Array {
    const s = this.stateFor(q[6])
    if (!(q[2] & 0x80)) {
      this.applyWrite(q)
      const ack = q.slice()
      ack[0] = 0x02
      return ack
    }
    const r = q.slice()
    r[0] = 0x01
    const key = `${q[1]}:${q[2] & 0x7f}:${q[3]}`
    const put = (off: number, ...v: number[]) => r.set(v, off)
    switch (key) {
      case '2:6:1': put(6, this.profile); put(7, 0); break
      case '8:1:1': put(6, s.battery); break
      case '8:3:1': put(6, s.charging); break
      case '1:9:2': put(7, s.polling); break
      case '4:3:3': put(7, s.debounce); break
      case '7:5:2': put(7, s.motionSync); break
      case '7:4:2': put(7, s.angle); break
      case '7:3:2': put(7, s.ripple); break
      case '8:8:2': put(7, s.lowPower); break
      case '8:5:3': put(7, s.powerSaving & 0xff, s.powerSaving >> 8); break
      case '7:2:3': put(8, s.lod); break
      case '5:4:21': {
        r[3] = 0x21 // le dongle répond avec un autre sous-registre
        put(7, s.activeStage, s.dpis.length)
        s.dpis.forEach((d, i) => put(9 + 5 * i, i + 1, d & 0xff, d >> 8, d & 0xff, d >> 8))
        break
      }
      case '5:5:5': put(8, ...s.colors[q[7] - 1]); break
      case '5:1:2': put(7, s.activeStage); break
      case '3:3:3': put(8, s.brightness); break
      case '3:4:15': put(8, s.effect); put(11, s.speedRaw); break
      case '4:1:6': put(8, ...(s.buttons[q[7]] ?? [0, 0, 0])); break
      case '6:2:56': {
        const ids = [...this.macros.keys()].filter((id) => this.macros.get(id)!.length > 0).sort()
        // Comme la vraie souris : seulement le nombre, pas les numéros.
        r[6] = ids.length
        break
      }
      case '6:3:6': {
        // Comme la vraie souris : aucune réponse pour un emplacement vide.
        const m = this.macros.get(q[6])
        if (!m?.length) { r[0] = 0x02; break }
        put(7, m.length >> 8, m.length & 0xff)
        break
      }
      case '6:6:' + q[3]: {
        const m = this.macros.get(q[6])
        const off = (q[7] << 8) | q[8]
        put(12, ...(m?.data.slice(off, off + q[3] - 6) ?? []))
        break
      }
      case '6:5:58': { const m = this.macros.get(q[6]); const n = m?.name ?? []; put(9, n.length >> 8, n.length & 0xff); put(12, ...n); break }
      default: r[0] = 0x02 // jamais de réponse
    }
    const sum = fusionChecksum(r)
    r[62] = sum & 0xff
    r[63] = sum >> 8
    return r
  }
}
