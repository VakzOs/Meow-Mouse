import { Addr, Cmd, FLASH_SIZE, REPORT_ID } from './constants'
import { encode3955Stage, encodeReportRate } from './decode'
import { checksum } from './frame'
import type { HidLike } from './device'

type Listener = (e: HIDInputReportEvent) => void

/** Fausse Feinmann F01 qui répond comme le firmware, pour les tests et le mode démo. */
export class MockF01 implements HidLike {
  opened = false
  readonly productId = 0x5406
  readonly vendorId = 0x3710
  readonly productName = 'Pulsar 8K Dongle (simulé)'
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
        r.set([0x55, 101, 5, 1], 9) // cid, mid F01, sans fil 8 kHz, dongle Pulsar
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
