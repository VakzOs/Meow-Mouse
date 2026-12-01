import { Addr, Cmd, FLASH_SIZE, REPORT_ID } from './constants'
import { encode3955Stage, encodeReportRate } from './decode'
import { encodeAtk3955Stage } from './atk'
import { checksum } from './frame'
import type { HidLike } from './device'

type Listener = (e: HIDInputReportEvent) => void

/** Fausse Feinmann F01 qui répond comme le firmware, pour les tests et le mode démo. */
export class MockF01 implements HidLike {
  opened = false
  productId = 0x5406
  vendorId = 0x3710
  productName = 'Pulsar 8K Dongle (simulé)'
  /** Réponse à la poignée de main : cid, mid, type de connexion, dongle. */
  protected hello = [0x55, 101, 5, 1]
  /** Rapports spontanés (tests) : envoie un 0x0A comme la souris. */
  emitEvent(kind: number) {
    const r = new Uint8Array(16)
    r.set([Cmd.StatusChanged, 0, 0, 0, 0x0a, kind])
    r[15] = checksum(r)
    const view = new DataView(r.buffer)
    for (const l of this.listeners) l({ reportId: REPORT_ID, data: view } as HIDInputReportEvent)
  }
  readonly collections = [
    { usagePage: 0xff02, usage: 0x02, inputReports: [{ reportId: 8 }], outputReports: [{ reportId: 8 }] },
  ] as unknown as HIDCollectionInfo[]
  readonly flash = new Uint8Array(FLASH_SIZE).fill(0xff)
  readonly sent: Uint8Array[] = []
  private listeners = new Set<Listener>()

  constructor() {
    const pair = (addr: number, v: number) => {
      this.flash[addr] = v
      this.flash[addr + 1] = (0x55 - v) & 0xff
    }
    pair(Addr.ReportRate, encodeReportRate(1000))
    pair(Addr.MaxDpiStage, 6)
    pair(Addr.CurrentDpi, 1)
    pair(Addr.LOD, 1)
    pair(Addr.DebounceTime, 2)
    pair(Addr.MotionSync, 0)
    pair(Addr.SleepTime, 6)
    const dpis = [400, 800, 1600, 3200, 6400, 12800, 25600, 42000]
    const colors = [
      [52, 248, 242], [0, 0, 255], [0, 255, 0], [255, 255, 0],
      [255, 163, 0], [242, 10, 234], [255, 255, 255], [255, 0, 0],
    ]
    dpis.forEach((d, i) => {
      this.flash.set(encode3955Stage(d, d), Addr.Sensor3955Dpi + 6 * i)
      this.flash.set(colors[i], Addr.DpiColor + 4 * i)
    })
    const keys = [0x0100, 0x0200, 0x0400, 0x0800, 0x1000]
    keys.forEach((k, i) => this.flash.set([1, k >> 8, k & 0xff], Addr.KeyFunction + 4 * i))
  }

  async open() { this.opened = true }
  async close() { this.opened = false }
  addEventListener(_: 'inputreport', l: Listener) { this.listeners.add(l) }
  removeEventListener(_: 'inputreport', l: Listener) { this.listeners.delete(l) }

  async sendReport(reportId: number, data: BufferSource) {
    if (reportId !== REPORT_ID) return
    const q = new Uint8Array(data as ArrayBuffer).slice()
    this.sent.push(q)
    const r = q.slice()
    r[1] = 0
    switch (q[0]) {
      case Cmd.EncryptionData:
        r.set(this.hello, 9) // F01 : cid, mid 101, sans fil 8 kHz, dongle Pulsar
        break
      case Cmd.DeviceOnLine:
        r[5] = 1
        r[9] = 0
        break
      case Cmd.BatteryLevel:
        r.set([87, 0, 0x0f, 0xd2], 5)
        break
      case Cmd.ReadVersionID:
        r.set([5, 0x09], 5)
        break
      case Cmd.GetDongleVersion:
        r.set([2, 0x25], 5)
        break
      case Cmd.GetCurrentConfig:
        r[5] = 0
        break
      case Cmd.WriteFlashData: {
        const addr = (q[2] << 8) | q[3]
        this.flash.set(q.subarray(5, 5 + q[4]), addr)
        break
      }
      case Cmd.ReadFlashData: {
        const addr = (q[2] << 8) | q[3]
        r.set(this.flash.subarray(addr, addr + q[4]), 5)
        break
      }
      default:
        r[1] = 1
    }
    r[15] = checksum(r)
    const view = new DataView(r.buffer)
    queueMicrotask(() => {
      for (const l of this.listeners) l({ reportId, data: view } as HIDInputReportEvent)
    })
  }
}

/** Réglages lus sur la X2 V2 d'Eric (MID 10, dongle 4K), diagnostic du 2026-09-29. */
export const X2V2_SETTINGS =
  '20 35 04 51 02 53 00 55 00 55 01 54 17 17 00 27 1f 1f 00 17 23 23 00 0f 07 07 88 bf 3f 3f 00 d7 3f 3f 00 d7 3f 3f 00 d7 3f 3f 00 d7 00 ff ff 57 00 00 ff 56 ff 00 ff 57 ff ff ff 58 ff ff ff 58 ff ff ff 58 ff ff ff 58 ff ff ff 58 02 53 80 d5 03 52 00 55 ff 00 ff 57 00 55 80 d5 03 52 00 55 01 01 00 53 01 02 00 52 01 04 00 50 01 08 00 4c 01 10 00 44 02 01 00 52 01 08 00 4c 01 10 00 44 07 00 00 4e 08 04 00 49 04 0a 03 44 00 00 00 55 00 00 00 55 00 00 00 55 00 00 00 55 00 00 00 55 01 ff 00 ff 07 09 46 00 55 03 52 01 54 06 4f 00 55 00 55 00 55 00 55 06 4f 01 54 0a 4b'

/** Fausse Pulsar X2 V2 (dongle 4K 3554:F509), mêmes réglages que celle d'Eric. */
export class MockX2V2 extends MockF01 {
  private dropped = false

  /** `dropOnRate` : comme le vrai dongle, disparaît après un changement de polling. */
  constructor(private readonly dropOnRate = false) {
    super()
    this.productId = 0xf509
    this.vendorId = 0x3554
    this.productName = 'Pulsar 4K Wireless Receiver (simulé)'
    this.hello = [6, 10, 1, 0]
    this.flash.fill(0xff)
    this.flash.set(X2V2_SETTINGS.split(' ').map((h) => parseInt(h, 16)))
  }

  override async sendReport(reportId: number, data: BufferSource) {
    if (this.dropped) throw new Error('Failed to write the report.')
    await super.sendReport(reportId, data)
    const q = new Uint8Array(data as ArrayBuffer)
    if (this.dropOnRate && q[0] === Cmd.WriteFlashData && q[2] === 0 && q[3] === 0) this.dropped = true
  }
}

/** Fausse ATK Ghost Ultimate + (dongle 8K), réglages lus sur celle d'Eric le 2026-12-01. */
export class MockAtkGhost extends MockX2V2 {
  constructor() {
    super()
    this.productId = 0x11d9
    this.vendorId = 0x373b
    this.productName = 'Wireless mouse 8k dongle-L (simulé)'
    this.hello = [1, 49, 5, 0]
    const pair = (addr: number, v: number) => this.flash.set([v, (0x55 - v) & 0xff], addr)
    pair(0, 1) // 1000 Hz
    pair(2, 4) // 4 paliers
    pair(4, 2) // palier 3 actif
    pair(169, 8) // antirebond 8 ms
    pair(10, 6) // LOD 1,2 mm
    pair(173, 6) // veille 1 min
    pair(183, 6)
    ;[400, 800, 1600, 3200].forEach((d, i) => this.flash.set(encodeAtk3955Stage(d), 6912 + 6 * i))
  }
}
