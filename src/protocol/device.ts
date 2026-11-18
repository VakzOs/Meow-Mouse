import {
  Addr,
  CONNECTION_TYPES,
  Cmd,
  FLASH_SIZE,
  FORBIDDEN_CMDS,
  MAX_PAYLOAD,
  REPORT_ID,
  VENDOR_IDS,
} from './constants'
import { isAtkWritable } from './atk'
import { buildFrame, isValidFrame, toHex, type FrameFields } from './frame'
import { NORDIC_BUTTONS, NORDIC_BUTTON_BASE, isNordicWritable, nordicMacroHeader, nordicMacroRanges } from './nordic'

/** Sous-ensemble de HIDDevice utilisé ici (permet de le simuler en test). */
export interface HidLike {
  readonly opened: boolean
  readonly productId: number
  readonly vendorId: number
  readonly productName: string
  readonly collections: readonly HIDCollectionInfo[]
  open(): Promise<void>
  close(): Promise<void>
  sendReport(reportId: number, data: BufferSource): Promise<void>
  addEventListener(type: 'inputreport', listener: (e: HIDInputReportEvent) => void): void
  removeEventListener(type: 'inputreport', listener: (e: HIDInputReportEvent) => void): void
}

export type LogDirection = 'out' | 'in' | 'info' | 'error'
export type Logger = (direction: LogDirection, message: string) => void

export class ProtocolError extends Error {}

export interface DeviceInfo {
  cid: number
  mid: number
  connectionType: number
  connectionLabel: string
  wired: boolean
  maxReportRate: number
  dongleType: number
}

export interface Battery {
  level: number
  charging: boolean
  voltageMv: number
  /** Pourcentage brut renvoyé par la souris, quand `level` est calculé et lissé par l'appli. */
  measured?: number
}

interface Pending {
  match: (r: Uint8Array) => boolean
  resolve: (r: Uint8Array) => void
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Le canal de configuration a exactement un rapport d'entrée et un de sortie, ID 8. */
export function hasConfigChannel(device: Pick<HidLike, 'collections'>): boolean {
  return device.collections.some(
    (c) =>
      c.inputReports?.length === 1 &&
      c.outputReports?.length === 1 &&
      c.outputReports[0].reportId === REPORT_ID,
  )
}

export const REQUEST_FILTERS: HIDDeviceFilter[] = VENDOR_IDS.map((vendorId) => ({ vendorId }))

/**
 * Accès à une souris Pulsar. Lecture seule par défaut ; `allowNordicWrites`
 * autorise l'écriture (0x07) des seuls réglages connus des souris « Nordic »
 * (X2 V2…, voir nordic.ts). L'effacement (0x09) reste toujours interdit.
 */
export class PulsarMouse {
  private pending: Pending | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private readonly onReport = (e: HIDInputReportEvent) => this.handleReport(e)

  timeoutMs = 250
  retries = 5
  /** Écriture des réglages « Nordic » permise (souris reconnue, format vérifié). */
  allowNordicWrites = false
  /** Écriture des réglages d'une ATK vérifiée permise (voir atk.ts). */
  allowAtkWrites = false
  /** Pas de trace dans le journal (lectures périodiques de la batterie). */
  quiet = false
  /** Rapport spontané de la souris (0x0A : palier DPI ou profil changé sur la souris). */
  onEvent: ((r: Uint8Array) => void) | null = null

  constructor(
    readonly device: HidLike,
    private readonly log: Logger = () => {},
  ) {}

  async open(): Promise<void> {
    if (!this.device.opened) await this.device.open()
    this.device.addEventListener('inputreport', this.onReport)
  }

  async close(): Promise<void> {
    this.device.removeEventListener('inputreport', this.onReport)
    if (this.device.opened) await this.device.close()
  }

  private handleReport(e: HIDInputReportEvent) {
    if (e.reportId !== REPORT_ID) return
    const r = new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength).slice()
    if (!this.quiet || r[0] === Cmd.StatusChanged) this.log('in', toHex(r) + (isValidFrame(r) ? '' : '  (checksum invalide)'))
    if (this.pending?.match(r)) {
      const p = this.pending
      this.pending = null
      p.resolve(r)
    } else if (r[0] === Cmd.StatusChanged) this.onEvent?.(r)
  }

  /** Envoie une trame et attend la réponse correspondante (sérialisé). */
  request(fields: FrameFields, echoBytes = 3): Promise<Uint8Array> {
    const run = () => this.doRequest(fields, echoBytes)
    const p = this.queue.then(run, run)
    this.queue = p.catch(() => {})
    return p
  }

  private async doRequest(fields: FrameFields, echoBytes: number): Promise<Uint8Array> {
    if (FORBIDDEN_CMDS.has(fields.cmd)) throw new ProtocolError(`Commande 0x${fields.cmd.toString(16)} interdite`)
    if (fields.cmd === Cmd.ClearSetting) throw new ProtocolError('Effacement des réglages interdit')
    if (fields.cmd === Cmd.WriteFlashData) {
      const len = fields.data?.length ?? 0
      if (!this.allowNordicWrites && !this.allowAtkWrites) throw new ProtocolError('Écriture désactivée pour cette souris (lecture seule)')
      if (!(this.allowNordicWrites ? isNordicWritable : isAtkWritable)(fields.addr ?? 0, len)) throw new ProtocolError(`Écriture refusée à l'adresse 0x${(fields.addr ?? 0).toString(16)} (${len} octets)`)
    }
    const frame = buildFrame(fields)
    const match = (r: Uint8Array) => {
      if (r[0] !== frame[0]) return false
      if (r[1] === 1) return true // statut « non supporté »
      for (let i = 2; i < echoBytes; i++) if (r[i] !== frame[i]) return false
      return true
    }
    for (let attempt = 1; attempt <= this.retries; attempt++) {
      const response = new Promise<Uint8Array | null>((resolve) => {
        this.pending = { match, resolve }
        setTimeout(() => resolve(null), this.timeoutMs)
      })
      if (!this.quiet) this.log('out', toHex(frame))
      await this.device.sendReport(REPORT_ID, frame)
      const r = await response
      this.pending = null
      if (r) return r
      this.log('info', `pas de réponse (essai ${attempt}/${this.retries})`)
      await sleep(10)
    }
    throw new ProtocolError(`Pas de réponse à la commande 0x${fields.cmd.toString(16)}`)
  }

  /** Poignée de main : identifie le modèle (MID) et le type de connexion. */
  async handshake(): Promise<DeviceInfo> {
    const nonce = Array.from({ length: 4 }, () => Math.floor(Math.random() * 256))
    const r = await this.request({ cmd: Cmd.EncryptionData, data: [...nonce, 0, 0, 0, 0] })
    if (r[1] !== 0) throw new ProtocolError('Poignée de main refusée')
    const connectionType = r[11]
    const ct = CONNECTION_TYPES[connectionType] ?? { wired: false, maxRate: 1000, label: `Inconnu (${connectionType})` }
    return {
      cid: r[9],
      mid: r[10],
      connectionType,
      connectionLabel: ct.label,
      wired: ct.wired,
      maxReportRate: ct.maxRate,
      dongleType: r[12],
    }
  }

  /**
   * Réveille la souris (sans fil) et indique si elle répond.
   * `keepAwake` = 1 avant une série d'échanges, 0 après.
   */
  async setOnline(keepAwake: 0 | 1): Promise<boolean> {
    for (let i = 0; i < 100; i++) {
      const r = await this.request({ cmd: Cmd.DeviceOnLine, raw: [keepAwake] })
      if (r[9] !== 1) return r[5] === 1
      await sleep(10)
    }
    throw new ProtocolError('La souris reste occupée')
  }

  async battery(): Promise<Battery> {
    const r = await this.request({ cmd: Cmd.BatteryLevel })
    return { level: r[5], charging: r[6] === 1, voltageMv: (r[7] << 8) | r[8] }
  }

  async firmwareVersion(): Promise<string> {
    const r = await this.request({ cmd: Cmd.ReadVersionID })
    return `v${r[5]}.${r[6].toString(16).padStart(2, '0')}`
  }

  async dongleVersion(): Promise<string | null> {
    const r = await this.request({ cmd: Cmd.GetDongleVersion })
    return r[1] === 0 ? `v${r[5]}.${r[6].toString(16).padStart(2, '0')}` : null
  }

  async currentProfile(): Promise<number | null> {
    const r = await this.request({ cmd: Cmd.GetCurrentConfig })
    return r[1] === 0 ? r[5] : null
  }

  async rssi(): Promise<number | null> {
    const r = await this.request({ cmd: Cmd.GetRSSIValue })
    return r[1] === 0 ? r[5] : null
  }

  /** Lit une zone de la mémoire de configuration, par blocs de 10 octets. */
  async readFlash(start: number, end: number, into: Uint8Array): Promise<void> {
    for (let addr = start; addr < end; addr += MAX_PAYLOAD) {
      const len = Math.min(MAX_PAYLOAD, end - addr)
      const r = await this.request({ cmd: Cmd.ReadFlashData, addr, len }, 5)
      if (r[1] !== 0) throw new ProtocolError(`Lecture refusée à l'adresse ${addr}`)
      into.set(r.subarray(5, 5 + len), addr)
    }
  }

  /** Écrit des octets de réglages (10 au plus par trame), sur les seules adresses permises. */
  async writeFlash(addr: number, bytes: ArrayLike<number>): Promise<void> {
    for (let i = 0; i < bytes.length; i += MAX_PAYLOAD) {
      const chunk = Array.from(bytes).slice(i, i + MAX_PAYLOAD)
      const r = await this.request({ cmd: Cmd.WriteFlashData, addr: addr + i, data: chunk }, 4)
      if (r[1] !== 0) throw new ProtocolError(`Écriture refusée par la souris à l'adresse 0x${(addr + i).toString(16)}`)
    }
  }

  /** Souris « Nordic » : lit les macros des boutons qui en jouent une (mode 06). */
  async readNordicMacros(flash: Uint8Array): Promise<void> {
    for (const b of NORDIC_BUTTONS) {
      if (flash[NORDIC_BUTTON_BASE + 4 * b.slot] !== 0x06) continue
      const [h0, h1] = nordicMacroHeader(b.slot)
      await this.readFlash(h0, h1, flash)
      const r = nordicMacroRanges(flash, b.slot)
      if (r) await this.readFlash(r[0], r[1], flash)
    }
  }

  /** Lit les réglages (0..255), les raccourcis des boutons (0x100..0x1BF) et les DPI du capteur 3955. */
  async readConfigImage(): Promise<Uint8Array> {
    const flash = new Uint8Array(FLASH_SIZE).fill(0xff)
    await this.readFlash(0, 256, flash)
    // Raccourcis clavier des boutons (souris « Nordic » : 0x100 + 32 × bouton).
    await this.readFlash(0x100, 0x1c0, flash)
    await this.readFlash(Addr.Sensor3955Dpi, Addr.Sensor3955Dpi + 48, flash)
    return flash
  }
}
