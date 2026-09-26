import type { Logger } from '../protocol/device'
import { MACRO_LIMITS, MacroError, decodeMacro, decodeName, encodeMacro, encodeName, type MacroEvent } from './macro'
import { toHex } from '../protocol/frame'
import {
  BUTTONS,
  FUSION_REPORT_ID,
  FUSION_USAGE_PAGE,
  DEFAULT_BINDINGS,
  LED_EFFECTS,
  LIMITS,
  LOCKED_BUTTON,
  buttonTitle,
  isMacroType,
  isValidBinding,
  type Binding,
  POLLING_FROM_BYTE,
  POLLING_TO_BYTE,
  buildReadFrame,
  buildWriteFrame,
  describe,
  le16,
  normalizeFeatureReply,
  replyMatches,
  type FusionCommand,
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

/** La valeur relue après une écriture n'est pas celle écrite. */
export class WriteVerifyError extends Error {}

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
  /** effectCode : 0 éteint, 1 fixe, 2 respiration (-1 si non lu). */
  led: { effect: string; effectCode: number; brightness: number; breatheSpeed: number }
  buttons: { id: number; label: string; binding: string; raw: Binding }[]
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
  /** Le dongle n'a qu'un emplacement radio : délai obligatoire entre deux écritures. */
  writeSettleMs = 300
  /** Délai supplémentaire avant de relire une valeur écrite. */
  verifyDelayMs = 200
  /** Garde-fou : aucune écriture tant que l'interface ne l'a pas autorisé. */
  writesEnabled = false
  /** Délai supplémentaire après un changement de profil (sinon la lecture suivante vise l'ancien). */
  profileSettleMs = 500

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
    if (!q.quiet) this.log('out', toHex(frame.subarray(0, 16)) + ' … ' + toHex(frame.subarray(62)))
    await this.device.sendFeatureReport(FUSION_REPORT_ID, frame)
    await sleep(this.initialDelayMs)
    const deadline = performance.now() + (q.timeoutMs ?? this.timeoutMs)
    let last: Uint8Array | null = null
    while (performance.now() < deadline) {
      const resp = normalizeFeatureReply(await this.device.receiveFeatureReport(FUSION_REPORT_ID))
      last = resp
      if (replyMatches(resp, q)) {
        if (!q.quiet) this.log('in', toHex(resp.subarray(0, 24)))
        return resp
      }
      await sleep(this.pollIntervalMs)
    }
    if (last && !q.quiet) this.log('info', `dernière réponse ignorée : ${toHex(last.subarray(0, 16))}`)
    throw new FusionTimeoutError(
      `Pas de réponse (cat 0x${q.cat.toString(16)}, reg 0x${q.reg.toString(16)}). ` +
        'La souris est peut-être en veille : bouge-la et réessaie.',
    )
  }

  private command(c: FusionCommand, allowLocked = false): Promise<void> {
    const run = () => this.doCommand(c, allowLocked)
    const p = this.queue.then(run, run)
    this.queue = p.catch(() => {})
    return p
  }

  private async doCommand(c: FusionCommand, allowLocked: boolean): Promise<void> {
    if (!this.writesEnabled && !allowLocked) throw new Error('Écritures désactivées')
    const frame = buildWriteFrame(c)
    this.log('out', 'ÉCRITURE ' + toHex(frame.subarray(0, 16 + Math.min(32, c.payload.length))))
    await this.device.sendFeatureReport(FUSION_REPORT_ID, frame)
    // Le GET_REPORT qui suit est nécessaire pour que le dongle exécute la commande.
    await this.device.receiveFeatureReport(FUSION_REPORT_ID)
    await sleep(this.writeSettleMs)
  }

  /** Écrit, attend, relit et vérifie. */
  private async writeVerified<T>(label: string, c: FusionCommand, read: () => Promise<T>, expected: T, allowLocked = false): Promise<T> {
    await this.command(c, allowLocked)
    await sleep(this.verifyDelayMs)
    const got = await read()
    if (JSON.stringify(got) !== JSON.stringify(expected)) {
      throw new WriteVerifyError(`${label} : écrit ${JSON.stringify(expected)}, relu ${JSON.stringify(got)}`)
    }
    this.log('info', `${label} = ${JSON.stringify(got)} (vérifié)`)
    return got
  }

  // ── Écritures ──

  /**
   * Change le profil actif (1 à 6). Autorisé hors mode Modifier : aucun
   * réglage n'est modifié, la souris utilise simplement un autre profil.
   */
  async switchProfile(profile: number): Promise<number> {
    checkProfile(profile)
    await this.command({ cat: 0x02, reg: 0x06, sub: 0x01, profile, payload: [] }, true)
    await sleep(this.profileSettleMs)
    const got = await this.activeProfile()
    if (got !== profile) throw new WriteVerifyError(`Profil actif : demandé ${profile}, relu ${got}`)
    this.log('info', `Profil actif = ${got} (vérifié)`)
    return got
  }

  async setPolling(hz: number) {
    const v = POLLING_TO_BYTE[hz]
    if (v === undefined) throw new RangeError(`Polling invalide : ${hz}`)
    return this.writeVerified('Polling', { cat: 0x01, reg: 0x09, sub: 0x02, profile: 0, payload: [v] }, () => this.pollingHz(), hz)
  }

  async setDebounce(ms: number) {
    checkInt('Debounce', ms, LIMITS.debounce.min, LIMITS.debounce.max)
    return this.writeVerified('Debounce', { cat: 0x04, reg: 0x03, sub: 0x03, profile: 0, payload: [ms] }, () => this.debounceMs(), ms)
  }

  async setMotionSync(on: boolean) {
    return this.writeVerified('Motion Sync', { cat: 0x07, reg: 0x05, sub: 0x02, profile: 0, payload: [on ? 1 : 0] }, () => this.motionSync(), on)
  }

  async setAngleSnap(on: boolean) {
    return this.writeVerified('Angle snapping', { cat: 0x07, reg: 0x04, sub: 0x02, profile: 0, payload: [on ? 1 : 0] }, () => this.angleSnap(), on)
  }

  async setRipple(on: boolean) {
    return this.writeVerified('Ripple', { cat: 0x07, reg: 0x03, sub: 0x02, profile: 0, payload: [on ? 1 : 0] }, () => this.ripple(), on)
  }

  async setPowerSaving(seconds: number) {
    checkInt('Veille', seconds, LIMITS.powerSaving.min, LIMITS.powerSaving.max)
    return this.writeVerified(
      'Veille',
      { cat: 0x08, reg: 0x05, sub: 0x03, profile: 0, payload: [seconds & 0xff, seconds >> 8] },
      () => this.powerSavingSeconds(),
      seconds,
    )
  }

  async setLowPowerThreshold(percent: number) {
    checkInt('Mode économie', percent, LIMITS.lowPower.min, LIMITS.lowPower.max)
    return this.writeVerified('Mode économie', { cat: 0x08, reg: 0x08, sub: 0x02, profile: 0, payload: [percent] }, () => this.lowPowerThreshold(), percent)
  }

  async setLod(mm: number, profile: number) {
    const raw = Math.round(mm * 10)
    checkInt('LOD (dixièmes de mm)', raw, LIMITS.lod.min * 10, LIMITS.lod.max * 10)
    checkProfile(profile)
    return this.writeVerified('LOD', { cat: 0x07, reg: 0x02, sub: 0x03, profile, payload: [0x02, raw] }, () => this.lodMm(profile), raw / 10)
  }

  /** Remplace la liste des paliers (X = Y) et choisit le palier actif (à partir de 1). */
  async setDpiStages(dpis: number[], active: number, profile: number) {
    checkProfile(profile)
    checkInt('Nombre de paliers', dpis.length, LIMITS.stages.min, LIMITS.stages.max)
    checkInt('Palier actif', active, 1, dpis.length)
    for (const d of dpis) {
      checkInt('DPI', d, LIMITS.dpi.min, LIMITS.dpi.max)
      if (d % LIMITS.dpi.step) throw new RangeError(`DPI ${d} : doit être un multiple de ${LIMITS.dpi.step}`)
    }
    const payload = [active, dpis.length]
    dpis.forEach((d, i) => payload.push(i + 1, d & 0xff, d >> 8, d & 0xff, d >> 8))
    const read = async () => {
      const r = await this.dpiStages(profile)
      return { active: r.active, dpis: r.stages.map((s) => s.x) }
    }
    return this.writeVerified('Paliers DPI', { cat: 0x05, reg: 0x04, sub: 0x21, profile, payload }, read, { active, dpis })
  }

  async setStageColor(stage: number, color: string, profile: number) {
    checkProfile(profile)
    checkInt('Palier', stage, 1, LIMITS.stages.max)
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color)
    if (!m) throw new RangeError(`Couleur invalide : ${color}`)
    const rgb = m.slice(1).map((h) => parseInt(h, 16))
    const hex = color.toLowerCase()
    return this.writeVerified(
      `Couleur du palier ${stage}`,
      { cat: 0x05, reg: 0x05, sub: 0x05, profile, payload: [stage, ...rgb] },
      () => this.stageColor(stage, profile),
      hex,
    )
  }

  async setBrightness(value: number, profile: number) {
    checkProfile(profile)
    checkInt('Luminosité', value, LIMITS.brightness.min, LIMITS.brightness.max)
    return this.writeVerified('Luminosité LED', { cat: 0x03, reg: 0x03, sub: 0x03, profile, payload: [0x01, value] }, () => this.brightness(profile), value)
  }

  /**
   * Effet et vitesse partagent la même commande : on relit le bloc pour ne
   * modifier que le champ demandé.
   */
  async setLed(change: { effectCode?: number; breatheSpeed?: number }, profile: number) {
    checkProfile(profile)
    const cur = await this.ledBlock(profile)
    const effectCode = change.effectCode ?? cur.effectCode
    const breatheSpeed = change.breatheSpeed ?? cur.breatheSpeed
    checkInt('Effet LED', effectCode, 0, 2)
    checkInt('Vitesse de respiration', breatheSpeed, LIMITS.breatheSpeed.min, LIMITS.breatheSpeed.max)
    const read = async () => {
      const b = await this.ledBlock(profile)
      return { effectCode: b.effectCode, breatheSpeed: b.breatheSpeed }
    }
    return this.writeVerified(
      'LED',
      { cat: 0x03, reg: 0x04, sub: 0x0f, profile, payload: [0x01, effectCode, 0x00, 0x00, 100 - breatheSpeed] },
      read,
      { effectCode, breatheSpeed },
    )
  }

  /**
   * Réaffecte un bouton. Le clic gauche est verrouillé. Si la relecture ne
   * correspond pas, l'ancienne affectation est réécrite.
   */
  /** Garde-fou : le clic gauche ne peut être réaffecté qu'après déverrouillage explicite. */
  leftClickUnlocked = false

  /** `emergency` : remise d'usine d'urgence, autorisée hors mode Modifier. */
  async setButton(id: number, binding: Binding, profile: number, emergency = false): Promise<Binding> {
    checkProfile(profile)
    const known = BUTTONS.find((b) => b.id === id)
    if (!known) throw new RangeError(`Bouton inconnu : ${id}`)
    if (!isValidBinding(binding)) throw new RangeError(`Affectation non reconnue : ${binding.join(':')}`)
    if (id === LOCKED_BUTTON && !this.leftClickUnlocked && binding.join(':') !== DEFAULT_BINDINGS[LOCKED_BUTTON].join(':'))
      throw new RangeError('Le clic gauche est verrouillé (garde-fou) : déverrouille-le dans la page Boutons')
    const previous = await this.button(id, profile)
    try {
      return await this.writeVerified(
        buttonTitle(known.label),
        { cat: 0x04, reg: 0x01, sub: 0x06, profile, payload: [id, ...binding] },
        () => this.button(id, profile),
        [...binding] as Binding,
        emergency,
      )
    } catch (e) {
      // Remet l'affectation d'origine, puis signale l'échec.
      await this.command({ cat: 0x04, reg: 0x01, sub: 0x06, profile, payload: [id, ...previous] }, emergency).catch(() => {})
      throw e
    }
  }

  /**
   * Remise d'usine d'urgence (Ctrl + Alt + Maj + R) : tous les boutons du
   * profil, y compris le clic gauche, même hors mode Modifier. Renvoie le
   * nombre de boutons rétablis.
   */
  async emergencyResetButtons(profile: number): Promise<number> {
    let n = 0
    for (const b of BUTTONS) {
      const def = DEFAULT_BINDINGS[b.id]
      if (!def) continue
      const cur = await this.button(b.id, profile)
      if (cur.join(':') === def.join(':')) continue
      await this.setButton(b.id, def, profile, true)
      n++
    }
    this.log('info', `Remise d'usine d'urgence : ${n} bouton(s) rétabli(s) sur le profil ${profile}`)
    return n
  }

  // ── Macros (catégorie 0x06 ; l'octet 6 porte le numéro de macro) ──

  /**
   * Numéros des macros enregistrées. La réponse de 06/82/38 ne donne que leur
   * nombre (octet 6) : les octets suivants sont des restes de la réponse
   * précédente (vérifié sur captures). On interroge donc chaque emplacement :
   * une longueur non nulle = macro présente.
   */
  async listMacros(): Promise<number[]> {
    const count = await this.macroCount()
    const ids: number[] = []
    for (let id = 1; id <= MACRO_LIMITS.maxId; id++) if ((await this.slotLength(id)) > 0) ids.push(id)
    this.log('info', `Macros trouvées : ${ids.join(', ') || 'aucune'} (la souris en annonce ${count})`)
    return ids
  }

  /**
   * Longueur de la macro n, ou 0 si l'emplacement est vide : la souris ne
   * répond pas à 06/83/06 pour un emplacement vide (vu en réel, v0.9.2).
   */
  async slotLength(id: number): Promise<number> {
    try {
      const r = await this.query({ cat: 0x06, reg: 0x03, sub: 0x06, profile: id, timeoutMs: 250 })
      return (r[7] << 8) | r[8]
    } catch (e) {
      if (e instanceof FusionTimeoutError) return 0
      throw e
    }
  }

  /** Nombre de macros annoncé par la souris (06/82/38, octet 6), pour le diagnostic. */
  async macroCount(): Promise<number> {
    return (await this.query({ cat: 0x06, reg: 0x02, sub: 0x38, profile: 0 }))[6]
  }

  async macroLength(id: number): Promise<number> {
    const r = await this.query({ cat: 0x06, reg: 0x03, sub: 0x06, profile: id })
    return (r[7] << 8) | r[8]
  }

  async macroName(id: number): Promise<string> {
    const r = await this.query({ cat: 0x06, reg: 0x05, sub: 0x3a, profile: id, payload: [0, 0, 0, 0] })
    const len = Math.min((r[9] << 8) | r[10], 50)
    return decodeName(r.subarray(12, 12 + len))
  }

  async macroBytes(id: number): Promise<Uint8Array> {
    const total = await this.macroLength(id)
    if (total > 1024) throw new MacroError(`Longueur de macro invalide : ${total}`)
    const out = new Uint8Array(total)
    for (let off = 0; off < total; off += MACRO_LIMITS.chunk) {
      const n = Math.min(MACRO_LIMITS.chunk, total - off)
      const r = await this.query({ cat: 0x06, reg: 0x06, sub: 6 + n, profile: id, payload: [off >> 8, off & 0xff] })
      if (((r[7] << 8) | r[8]) !== off) throw new MacroError(`Bloc de macro inattendu (position ${off})`)
      out.set(r.subarray(12, 12 + n), off)
    }
    return out
  }

  async readMacro(id: number): Promise<{ id: number; name: string; events: MacroEvent[]; bytes: number }> {
    checkInt('Macro', id, 1, MACRO_LIMITS.maxId)
    const bytes = await this.macroBytes(id)
    return { id, name: await this.macroName(id), events: decodeMacro(bytes), bytes: bytes.length }
  }

  /**
   * Écrit une macro comme Fusion2 : réinitialisation, longueur, blocs de
   * données, nom ; puis relit tout et compare.
   */
  async writeMacro(id: number, name: string, events: MacroEvent[]): Promise<{ id: number; name: string; events: MacroEvent[]; bytes: number }> {
    checkInt('Macro', id, 1, MACRO_LIMITS.maxId)
    const data = encodeMacro(events)
    const nameBytes = encodeName(name)
    await this.command({ cat: 0x06, reg: 0x04, sub: 0x02, profile: id, payload: [] })
    await this.command({ cat: 0x06, reg: 0x03, sub: 0x06, profile: id, payload: [data.length >> 8, data.length & 0xff] })
    for (let off = 0; off < data.length; off += MACRO_LIMITS.chunk) {
      const chunk = data.subarray(off, off + MACRO_LIMITS.chunk)
      await this.command({ cat: 0x06, reg: 0x06, sub: 6 + chunk.length, profile: id, payload: [off >> 8, off & 0xff, 0, 0, 0, ...chunk] })
    }
    await this.command({
      cat: 0x06, reg: 0x05, sub: 0x3a, profile: id,
      payload: [0, 0, nameBytes.length >> 8, nameBytes.length & 0xff, 0, ...nameBytes],
    })
    await sleep(this.verifyDelayMs)
    const back = await this.macroBytes(id)
    const same = back.length === data.length && back.every((b, i) => b === data[i])
    if (!same) throw new WriteVerifyError(`Macro ${id} : le contenu relu ne correspond pas`)
    const backName = await this.macroName(id)
    if (backName !== name.trim()) throw new WriteVerifyError(`Macro ${id} : nom relu « ${backName} »`)
    this.log('info', `Macro ${id} « ${backName} » = ${data.length} octets (vérifié)`)
    return { id, name: backName, events: decodeMacro(back), bytes: back.length }
  }

  /**
   * Supprime une macro. Aucune capture de Fusion2 ne montre de suppression :
   * on envoie la réinitialisation (06/04/02, celle qui précède chaque
   * réécriture), puis une longueur nulle, et on vérifie par relecture de la
   * liste que la macro n'y est plus.
   */
  async deleteMacro(id: number): Promise<void> {
    checkInt('Macro', id, 1, MACRO_LIMITS.maxId)
    await this.command({ cat: 0x06, reg: 0x04, sub: 0x02, profile: id, payload: [] })
    await sleep(this.verifyDelayMs)
    if ((await this.slotLength(id)) === 0) {
      this.log('info', `Macro ${id} supprimée par réinitialisation (vérifié, ${await this.macroCount()} macro(s) annoncée(s))`)
      return
    }
    this.log('info', `Macro ${id} toujours présente après réinitialisation : écriture d'une longueur nulle`)
    await this.command({ cat: 0x06, reg: 0x03, sub: 0x06, profile: id, payload: [0, 0] })
    await sleep(this.verifyDelayMs)
    const len = await this.slotLength(id)
    if (len !== 0) throw new WriteVerifyError(`Macro ${id} toujours présente sur la souris (longueur relue : ${len} octets)`)
    this.log('info', `Macro ${id} supprimée (vérifié, ${await this.macroCount()} macro(s) annoncée(s))`)
  }

  async activeStage(profile: number): Promise<number> {
    return (await this.query({ cat: 0x05, reg: 0x01, sub: 0x02, profile }))[7]
  }

  /** `fromScript` : autorisé hors mode Modifier (SetMouseDPITableIndex d'un script Lua). */
  async setActiveStage(stage: number, profile: number, fromScript = false) {
    checkProfile(profile)
    checkInt('Palier actif', stage, 1, LIMITS.stages.max)
    return this.writeVerified('Palier actif', { cat: 0x05, reg: 0x01, sub: 0x02, profile, payload: [stage] }, () => this.activeStage(profile), stage, fromScript)
  }

  // ── Lectures ──

  async activeProfile(): Promise<number> {
    const r = await this.query({ cat: 0x02, reg: 0x06, sub: 0x01, profile: 0 })
    return r[7] || r[6]
  }

  async batteryLevel(quiet = false): Promise<number> {
    return (await this.query({ cat: 0x08, reg: 0x01, sub: 0x01, profile: 0, quiet }))[6]
  }

  async charging(quiet = false): Promise<boolean> {
    return (await this.query({ cat: 0x08, reg: 0x03, sub: 0x01, profile: 0, quiet }))[6] !== 0
  }

  /** Lecture légère pour le rafraîchissement périodique (hors journal). */
  /**
   * Sonde de la catégorie batterie (0x08) : LECTURES seulement (registre | 0x80),
   * pour chercher une tension ou une capacité. Registres 0 à 15, plusieurs
   * longueurs de réponse ; renvoie les octets 6 à 23 de chaque réponse.
   */
  async probeBattery(): Promise<{ reg: number; sub: number; bytes: number[] | null }[]> {
    const out: { reg: number; sub: number; bytes: number[] | null }[] = []
    for (let reg = 0; reg <= 0x0f; reg++) {
      // Réponse longue d'abord ; courte seulement si le registre n'a pas répondu.
      for (const sub of [8, 1]) {
        try {
          const r = await this.query({ cat: 0x08, reg, sub, profile: 0, timeoutMs: 300, quiet: true })
          out.push({ reg, sub, bytes: Array.from(r.subarray(6, 24)) })
          break
        } catch {
          if (sub === 1) out.push({ reg, sub, bytes: null })
        }
      }
    }
    const answered = out.filter((x) => x.bytes)
    this.log('info', `Sonde batterie : ${answered.length} réponse(s) sur ${out.length}`)
    for (const x of answered) this.log('in', `08/${(x.reg | 0x80).toString(16)}/${x.sub.toString(16).padStart(2, '0')} → ${toHex(Uint8Array.from(x.bytes!))}`)
    return out
  }

  async batteryStatus(): Promise<{ level: number; charging: boolean }> {
    return { level: await this.batteryLevel(true), charging: await this.charging(true) }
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
    return { effect: LED_EFFECTS[r[8]] ?? `Inconnu (${r[8]})`, effectCode: r[8], breatheSpeed: 100 - r[11] }
  }

  async button(id: number, profile: number): Promise<Binding> {
    const r = await this.query({ cat: 0x04, reg: 0x01, sub: 0x06, profile, payload: [id, 0xff], expectEcho: id })
    return isMacroType(r[8]) ? [r[8], r[9], r[10], r[11]] : [r[8], r[9], r[10]]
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
    const led = await safe('LED', () => this.ledBlock(p), { effect: '—', effectCode: -1, breatheSpeed: 0 })
    const buttons = []
    for (const b of BUTTONS) {
      const raw = await safe(buttonTitle(b.label), () => this.button(b.id, p), null)
      if (raw) buttons.push({ id: b.id, label: b.label, binding: describe(raw), raw })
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

function checkInt(label: string, v: number, min: number, max: number) {
  if (!Number.isInteger(v) || v < min || v > max) throw new RangeError(`${label} : ${v} hors de [${min}, ${max}]`)
}

function checkProfile(p: number) {
  checkInt('Profil', p, 1, 6)
}
