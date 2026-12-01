import { ATK_VENDOR_ID, ATK_VERIFIED, atkDpiKnown, atkLodMm, type AtkModel } from './protocol/atk'
import { FEINMANN_F01_MID } from './protocol/constants'
import type { MouseConfig, Setting } from './protocol/decode'
import type { Battery, DeviceInfo } from './protocol/device'
import type { FusionSnapshot } from './fusion/device'

/** Vue commune aux deux protocoles, pour l'interface. */
export interface MouseView {
  protocol: 'fusion' | 'bibimbap'
  demo: boolean
  productName: string
  productId: number
  identity: Row[]
  battery: { level: number; charging: boolean; voltageMv?: number } | null
  sensor: Row[]
  power: Row[]
  dpi: { stages: { x: number; y: number; color: string | null }[]; active: number | null; count: number }
  buttons: { label: string; binding: string; raw: string }[]
  warnings: string[]
  /** Données brutes pour le diagnostic. */
  raw: unknown
}

export interface Row {
  label: string
  value: string
  muted?: boolean
}

const onOff = (v: boolean) => (v ? 'Activé' : 'Désactivé')
const hex4 = (n: number) => '0x' + n.toString(16).padStart(4, '0').toUpperCase()

export function fromFusion(s: FusionSnapshot, productName: string, productId: number, demo: boolean): MouseView {
  const num = (v: number, unit: string) => (v < 0 ? { value: '—', muted: true } : { value: `${v}${unit}` })
  return {
    protocol: 'fusion',
    demo,
    productName,
    productId,
    identity: [
      { label: 'Modèle', value: 'Feinmann F01' },
      { label: 'Via', value: productName },
      { label: 'Protocole', value: 'Fusion (dongle 8K)' },
      { label: 'Profil actif', value: `${s.activeProfile} / 6` },
    ],
    battery: s.battery.level >= 0 ? { level: s.battery.level, charging: s.battery.charging } : null,
    sensor: [
      { label: 'Polling', value: s.pollingHz ? `${s.pollingHz} Hz` : '—' },
      { label: 'LOD', ...num(s.lodMm, ' mm') },
      { label: 'Motion Sync', value: onOff(s.motionSync) },
      { label: 'Angle snapping', value: onOff(s.angleSnap) },
      { label: 'Ripple control', value: onOff(s.ripple) },
    ],
    power: [
      { label: 'Debounce', ...num(s.debounceMs, ' ms') },
      { label: 'Veille après', ...(s.powerSavingSeconds < 0 ? { value: '—', muted: true } : { value: formatSeconds(s.powerSavingSeconds) }) },
      { label: 'Mode économie sous', ...num(s.lowPowerThreshold, ' %') },
      { label: 'LED', value: s.led.effect },
      { label: 'Luminosité LED', ...num(s.led.brightness, ' / 255') },
    ],
    dpi: { stages: s.dpi.stages, active: s.dpi.active ? s.dpi.active - 1 : null, count: s.dpi.count },
    buttons: s.buttons.map((b) => ({ label: b.label, binding: b.binding, raw: b.raw.join(':') })),
    warnings: s.errors.map((e) => `Non lu — ${e}`),
    raw: s,
  }
}

function formatSeconds(sec: number): string {
  if (sec < 60) return `${sec} s`
  const m = Math.floor(sec / 60)
  const r = sec % 60
  return r ? `${m} min ${r} s` : `${m} min`
}

export interface BibimbapData {
  info: DeviceInfo
  firmware: string
  dongle: string | null
  profile: number | null
  battery: Battery | null
  config: MouseConfig
  flashHex: { settings: string; dpi3955: string }
  /** Souris ATK reconnue (poignée de main derrière le vendor ID ATK). */
  atk?: AtkModel | null
}

/** Modèles « Bibimbap » identifiés (MID de la poignée de main). */
const KNOWN_MIDS: Record<number, string> = {
  10: 'Pulsar X2 V2', // relevé sur la X2 V2 d'Eric (dongle 4K 3554:F509), 2026-09-29
}

/** Souris dont l'appli sait écrire les réglages (format « Nordic » vérifié en réel). */
// Pas derrière un dongle ATK : l'ATK X1 Ultimate 2.0 a aussi le MID 10, avec un autre format de DPI.
export const isNordicModel = (mid: number, vendorId: number) => mid === 10 && vendorId !== ATK_VENDOR_ID

export function fromBibimbap(d: BibimbapData, productName: string, productId: number, demo: boolean): MouseView {
  const c = d.config
  const set = (s: Setting, f: (v: number) => string = String): Pick<Row, 'value' | 'muted'> =>
    s.valid ? { value: f(s.value) } : { value: 'non défini', muted: true }
  const warnings: string[] = []
  const known = d.atk ? `${d.atk.name} · ${d.atk.sensor}` : KNOWN_MIDS[d.info.mid]
  if (d.atk)
    warnings.push(
      `${ATK_VERIFIED.has(`${d.info.cid},${d.info.mid}`) ? 'Souris ATK : Performance, Boutons et Énergie sont modifiables ; éclairage et macros restent en lecture seule.' : "Souris ATK : lecture seule pour l'instant, valeurs à comparer avec ATK Hub."}${atkDpiKnown(d.atk.sensor) ? '' : ` Les DPI du capteur ${d.atk.sensor} ne sont pas encore décodés : ceux affichés sont faux.`}`,
    )
  else if (d.info.mid !== FEINMANN_F01_MID && !known)
    warnings.push(`Modèle MID ${d.info.mid} : ce n'est pas une F01 (MID ${FEINMANN_F01_MID}). Les valeurs peuvent être mal décodées.`)
  const stageCount = c.maxDpiStage.valid ? c.maxDpiStage.value : 8
  return {
    protocol: 'bibimbap',
    demo,
    productName,
    productId,
    identity: [
      { label: 'Modèle', value: d.info.mid === FEINMANN_F01_MID ? 'Feinmann F01' : known ? `${known} (${d.atk ? `CID ${d.info.cid}, ` : ''}MID ${d.info.mid})` : `MID ${d.info.mid}` },
      { label: 'Via', value: productName },
      { label: 'Connexion', value: d.info.connectionLabel },
      { label: 'Firmware souris', value: d.firmware },
      ...(d.dongle ? [{ label: 'Firmware dongle', value: d.dongle }] : []),
      { label: 'Profil actif', value: d.profile === null ? '—' : String(d.profile) },
    ],
    battery: d.battery,
    sensor: [
      { label: 'Polling', value: c.reportRate ? `${c.reportRate} Hz` : '—' },
      // ATK « Ultimate » : 1 à 11 = 0,7 à 1,7 mm ; autres capteurs ATK : pas encore décodé.
      { label: 'LOD', ...set(c.lod, (v) => (!d.atk ? `${v} mm` : ['PAW3955MASTER', 'PAW3950Ultra'].includes(d.atk.sensor) ? `${atkLodMm(v).toFixed(1).replace('.', ',')} mm` : `non décodé (valeur ${v})`)) },
      { label: 'Motion Sync', ...set(c.motionSync, (v) => onOff(!!v)) },
      { label: 'Angle snapping', ...set(c.angleSnapping, (v) => onOff(!!v)) },
      { label: 'Ripple control', ...set(c.ripple, (v) => onOff(!!v)) },
    ],
    power: [
      { label: 'Debounce', ...set(c.debounce, (v) => `${v} ms`) },
      // Par pas de 10 s (drivers/nordic.py de pulsar-mouse-linux ; X2 V2 : 6 = 1 min).
      { label: 'Veille après', ...set(c.sleepTime, (v) => formatSeconds(v * 10)) },
      ...(d.atk ? [] : [{ label: 'Économie batterie', ...set(c.powerSaveBattery, (v) => `sous ${v} %`) }]),
    ],
    dpi: {
      stages: c.dpis.slice(0, stageCount).map((s) => ({ x: s.x, y: s.y, color: s.color })),
      active: c.currentDpi.valid ? c.currentDpi.value : null,
      count: stageCount,
    },
    buttons: c.keys.map((k) => ({ label: `Bouton ${k.index + 1}`, binding: k.label, raw: `${k.type}:${hex4(k.value)}` })),
    warnings,
    raw: d,
  }
}
