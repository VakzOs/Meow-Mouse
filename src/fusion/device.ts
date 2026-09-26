import type { Logger } from '../protocol/device'
import { toHex } from '../protocol/frame'
import {
  BUTTONS,
  FUSION_REPORT_ID,
  FUSION_USAGE_PAGE,
  LED_EFFECTS,
  POLLING_FROM_BYTE,
  buildReadFrame,
  describeBinding,
  le16,
  normalizeFeatureReply,
  replyMatches,
  type FusionQuery,
} from './protocol'

/** Sous-ensemble de HIDDevice utilisé par ce pilote. */
export interface FeatureHidLike {
  readonly opened: boolean
  readonly productId: number
  readonly vendorId: number
  readonly productName: string
  readonly collections: readonly HIDCollectionInfo[]
  open(): Promise<void>
  close(): Promise<void>
  sendFeatureReport(reportId: number, data: BufferSource): Promise<void>
  receiveFeatureReport(reportId: number): Promise<DataView>
}

/** Collection de commande : page vendeur 0xFFFF avec un rapport feature. */
export function isFusionCommandCollection(c: HIDCollectionInfo): boolean {
  return c.usagePage === FUSION_USAGE_PAGE && (c.featureReports?.length ?? 0) > 0
}

export function hasFusionChannel(device: Pick<FeatureHidLike, 'collections'>): boolean {
  return device.collections.some(isFusionCommandCollection)
}

export class FusionTimeoutError extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export interface FusionSnapshot {
  activeProfile: number
  battery: { level: number; charging: boolean }
  pollingHz: number | null
  debounceMs: number
  motionSync: boolean
  angleSnap: boolean
  ripple: boolean
  lodMm: number
  lowPowerThreshold: number
  powerSavingSeconds: number
  dpi: { active: number; count: number; stages: { x: number; y: number; color: string | null }[] }
  led: { effect: string; brightness: number; breatheSpeed: number }
  buttons: { id: number; label: string; binding: string; raw: [number, number, number] }[]
  /** Réglages qui n'ont pas répondu. */
  errors: string[]
}

/**
 * Pilote en lecture seule du dongle Feinmann 8K. Chaque requête est un
 * SET_REPORT feature suivi d'interrogations GET_REPORT jusqu'à la vraie
 * réponse (la souris répond par radio en 15 à 250 ms).
 */
export class FeinmannF01 {
  private queue: Promise<unknown> = Promise.resolve()

  initialDelayMs = 50
  pollIntervalMs = 20
  timeoutMs = 1000

  constructor(
    readonly device: FeatureHidLike,
    private readonly log: Logger = () => {},
  ) {}

  async open() {
    if (!this.device.opened) await this.device.open()
  }

  async close() {
    if (this.device.opened) await this.device.close()
  }

  query(q: FusionQuery): Promise<Uint8Array> {
    const run = () => this.doQuery(q)
    const p = this.queue.then(run, run)
    this.queue = p.catch(() => {})
    return p
  }

  private async doQuery(q: FusionQuery): Promise<Uint8Array> {
    const frame = buildReadFrame(q)
    this.log('out', toHex(frame.subarray(0, 16)) + ' … ' + toHex(frame.subarray(62)))
    await this.device.sendFeatureReport(FUSION_REPORT_ID, frame)
    await sleep(this.initialDelayMs)
    const deadline = performance.now() + this.timeoutMs
    let last: Uint8Array | null = null
    while (performance.now() < deadline) {
      const resp = normalizeFeatureReply(await this.device.receiveFeatureReport(FUSION_REPORT_ID))
      last = resp
      if (replyMatches(resp, q)) {
        this.log('in', toHex(resp.subarray(0, 24)))
        return resp
      }
      await sleep(this.pollIntervalMs)
    }
    if (last) this.log('info', `dernière réponse ignorée : ${toHex(last.subarray(0, 16))}`)
    throw new FusionTimeoutError(
      `Pas de réponse (cat 0x${q.cat.toString(16)}, reg 0x${q.reg.toString(16)}). ` +
        'La souris est peut-être en veille : bouge-la et réessaie.',
    )
  }

  // ── Lectures ──

  async activeProfile(): Promise<number> {
    const r = await this.query({ cat: 0x02, reg: 0x06, sub: 0x01, profile: 0 })
    return r[7] || r[6]
  }

  async batteryLevel(): Promise<number> {
    return (await this.query({ cat: 0x08, reg: 0x01, sub: 0x01, profile: 0 }))[6]
  }

  async charging(): Promise<boolean> {
    return (await this.query({ cat: 0x08, reg: 0x03, sub: 0x01, profile: 0 }))[6] !== 0
  }

  async pollingHz(): Promise<number | null> {
    const v = (await this.query({ cat: 0x01, reg: 0x09, sub: 0x02, profile: 0 }))[7]
    return POLLING_FROM_BYTE[v] ?? null
  }

  async debounceMs(): Promise<number> {
    return (await this.query({ cat: 0x04, reg: 0x03, sub: 0x03, profile: 0 }))[7]
  }

  async motionSync(): Promise<boolean> {
    return (await this.query({ cat: 0x07, reg: 0x05, sub: 0x02, profile: 0 }))[7] !== 0
  }

  async angleSnap(): Promise<boolean> {
    return (await this.query({ cat: 0x07, reg: 0x04, sub: 0x02, profile: 0 }))[7] !== 0
  }

  async ripple(): Promise<boolean> {
    return (await this.query({ cat: 0x07, reg: 0x03, sub: 0x02, profile: 0 }))[7] !== 0
  }

  async lowPowerThreshold(): Promise<number> {
    return (await this.query({ cat: 0x08, reg: 0x08, sub: 0x02, profile: 0 }))[7]
  }

  async powerSavingSeconds(): Promise<number> {
    return le16(await this.query({ cat: 0x08, reg: 0x05, sub: 0x03, profile: 0, payload: [0x01] }), 7)
  }

  async lodMm(profile: number): Promise<number> {
    return (await this.query({ cat: 0x07, reg: 0x02, sub: 0x03, profile }))[8] / 10
  }

  async dpiStages(profile: number) {
    const r = await this.query({ cat: 0x05, reg: 0x04, sub: 0x15, profile })
    const count = Math.min(r[8], 6)
    const stages: { x: number; y: number }[] = []
    for (let i = 0, off = 9; i < count; i++, off += 5) stages.push({ x: le16(r, off + 1), y: le16(r, off + 3) })
    return { active: r[7], count, stages }
  }

  async stageColor(stage: number, profile: number): Promise<string> {
    const r = await this.query({ cat: 0x05, reg: 0x05, sub: 0x05, profile, payload: [stage], expectEcho: stage })
    return '#' + [r[8], r[9], r[10]].map((v) => v.toString(16).padStart(2, '0')).join('')
  }

  async brightness(profile: number): Promise<number> {
    return (await this.query({ cat: 0x03, reg: 0x03, sub: 0x03, profile, payload: [0x01] }))[8]
  }

  async ledBlock(profile: number) {
    const r = await this.query({ cat: 0x03, reg: 0x04, sub: 0x0f, profile, payload: [0x01] })
    return { effect: LED_EFFECTS[r[8]] ?? `Inconnu (${r[8]})`, breatheSpeed: 100 - r[11] }
  }

  async button(id: number, profile: number): Promise<[number, number, number]> {
    const r = await this.query({ cat: 0x04, reg: 0x01, sub: 0x06, profile, payload: [id, 0xff], expectEcho: id })
    return [r[8], r[9], r[10]]
  }

  /** Lit tout ce qui est connu. Un réglage qui échoue n'arrête pas la lecture. */
  async readAll(): Promise<FusionSnapshot> {
    const errors: string[] = []
    const safe = async <T,>(label: string, f: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        return await f()
      } catch (e) {
        errors.push(`${label} : ${e instanceof Error ? e.message : String(e)}`)
        return fallback
      }
    }
    // Le profil actif conditionne toutes les lectures par profil : s'il ne
    // répond pas, la souris est hors ligne et on s'arrête là.
    const activeProfile = await this.activeProfile()
    const p = activeProfile >= 1 && activeProfile <= 6 ? activeProfile : 1

    const dpi = await safe('DPI', () => this.dpiStages(p), { active: 0, count: 0, stages: [] })
    const stages = []
    for (let i = 0; i < dpi.stages.length; i++) {
      const color = await safe(`Couleur palier ${i + 1}`, () => this.stageColor(i + 1, p), null)
      stages.push({ ...dpi.stages[i], color })
    }
    const led = await safe('LED', () => this.ledBlock(p), { effect: '—', breatheSpeed: 0 })
    const buttons = []
    for (const b of BUTTONS) {
      const raw = await safe(`Bouton ${b.label}`, () => this.button(b.id, p), null)
      if (raw) buttons.push({ id: b.id, label: b.label, binding: describeBinding(...raw), raw })
    }
    return {
      activeProfile,
      battery: {
        level: await safe('Batterie', () => this.batteryLevel(), -1),
        charging: await safe('Charge', () => this.charging(), false),
      },
      pollingHz: await safe('Polling', () => this.pollingHz(), null),
      debounceMs: await safe('Debounce', () => this.debounceMs(), -1),
      motionSync: await safe('Motion Sync', () => this.motionSync(), false),
      angleSnap: await safe('Angle snapping', () => this.angleSnap(), false),
      ripple: await safe('Ripple', () => this.ripple(), false),
      lodMm: await safe('LOD', () => this.lodMm(p), -1),
      lowPowerThreshold: await safe('Mode économie', () => this.lowPowerThreshold(), -1),
      powerSavingSeconds: await safe('Veille', () => this.powerSavingSeconds(), -1),
      dpi: { active: dpi.active, count: dpi.count, stages },
      led: { ...led, brightness: await safe('Luminosité', () => this.brightness(p), -1) },
      buttons,
      errors,
    }
  }
}
