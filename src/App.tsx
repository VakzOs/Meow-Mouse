import { useCallback, useEffect, useRef, useState } from 'react'
import MouseTester from './MouseTester'
import { backupFileName, copyProfile, diffBackup, fullBackupFileName, parseAnyBackup, readAllProfiles, restoreProfiles, toBackup, toFullBackup, type AnyBackup, type Backup, type FullBackup } from './fusion/backup'
import { FeinmannF01, hasFusionChannel, type FeatureHidLike, type FusionSnapshot } from './fusion/device'
import { MockFeinmannDongle } from './fusion/mock'
import { FUSION_PRODUCT_IDS, FUSION_VENDOR_ID, setKeyboardLayout } from './fusion/protocol'
import { fromBibimbap, fromFusion, isNordicModel, type BibimbapData, type MouseView } from './model'
import { NordicAddr, nordicWrites, type NordicPatch } from './protocol/nordic'
import { atkModel, atkOtherChip, atkWritable, atkWrites, type AtkModel } from './protocol/atk'
import NordicView from './ui/NordicView'
import { Addr, VENDOR_IDS } from './protocol/constants'
import { decodeConfig } from './protocol/decode'
import { MockAtkGhost, MockX2V2 } from './protocol/mock'
import { PulsarMouse, hasConfigChannel, type Battery, type DeviceInfo, type HidLike, type LogDirection } from './protocol/device'
import { stableLevel, type ShownBattery } from './protocol/nordicBattery'
import { toHex } from './protocol/frame'
import { addReading, chargeEta, etaFromRate, fastRate, formatEta, type ChargePoint } from './charge'
import { addDischarge, dischargeRate, dischargeSpan, formatRemaining, type DischargePoint } from './discharge'
import { TOOLS, desktop, profileFor, type AutoConfig, type ToolId, type FirmwareInfo, type UpdateState } from './desktop'
import { hasEventChannel, parseDongleEvent } from './fusion/events'
import { CHANGELOG, compareVersions, releasesSince, type Release } from './changelog'
import { normalizeHotkeys } from './hotkeys'
import { addSample, parseHistory, type Sample } from './batteryHistory'
import BatteryChart from './ui/BatteryChart'
import Games from './ui/Games'
import Zoom from './ui/Zoom'
import Cross from './ui/Cross'
import Scripts from './ui/Scripts'
import WindowBar from './ui/WindowBar'
import Macros from './ui/Macros'
import { CloseIcon, Hint, ICONS, Icon, Modal, Segmented, Select, type Toast } from './ui/common'
import { Buttons, Lighting, Performance, Power, type Apply } from './ui/sections'

/** Page web : l'appareil a disparu, le navigateur exige un clic pour le rouvrir. */
class ReauthNeeded extends Error {
  constructor() {
    super('autorisation du navigateur à renouveler')
  }
}

/** Souris Bibimbap ouverte : gardée pour relire et écrire sans reconnecter. */
interface BibimbapLink {
  mouse: PulsarMouse
  info: DeviceInfo
  device: HidLike
  demo: boolean
  /** Souris « Nordic » reconnue (X2 V2) ou ATK vérifiée : réglages modifiables. */
  writable: boolean
  /** Souris ATK reconnue : écritures au format ATK (atk.ts). */
  atk?: AtkModel | null
}

interface LogLine {
  t: number
  dir: LogDirection
  msg: string
}

type Section = 'perf' | 'btns' | 'led' | 'power' | 'macros' | 'games' | 'zoom' | 'cross' | 'scripts' | 'log' | 'tester' | 'settings'

const NAV: { id: Section; label: string; icon: string; subtitle: string }[] = [
  { id: 'perf', label: 'Performance', icon: ICONS.perf, subtitle: 'DPI, polling rate et capteur.' },
  { id: 'btns', label: 'Boutons', icon: ICONS.btns, subtitle: 'Affectation de chaque bouton de la souris.' },
  { id: 'led', label: 'Éclairage', icon: ICONS.led, subtitle: 'Effet, luminosité et couleur de chaque palier.' },
  { id: 'power', label: 'Énergie', icon: ICONS.power, subtitle: 'Mise en veille et économie de batterie.' },
  { id: 'macros', label: 'Macros', icon: ICONS.macros, subtitle: 'Suites de touches rejouées par un bouton.' },
  { id: 'games', label: 'Jeux', icon: ICONS.games, subtitle: 'Profil choisi automatiquement selon le jeu au premier plan.' },
  { id: 'log', label: 'Journal HID', icon: ICONS.log, subtitle: 'Échanges bruts avec la souris, pour le diagnostic.' },
  { id: 'scripts', label: 'MEOW/SCRIPT', icon: ICONS.scripts, subtitle: 'Scripts Lua compatibles Logitech : plusieurs par profil, changés à la volée.' },
  { id: 'zoom', label: 'MEOW/SCOPE', icon: ICONS.zoom, subtitle: 'Loupe : grossit le centre de l’écran en jeu.' },
  { id: 'cross', label: 'MEOW/CROSS', icon: ICONS.cross, subtitle: 'Réticule : un viseur au centre de l’écran en jeu.' },
  { id: 'tester', label: 'MEOW/TEST', icon: ICONS.tester, subtitle: 'Boutons, molette, doubles-clics parasites et fréquence réelle. Aucune connexion nécessaire.' },
  { id: 'settings', label: 'Réglages', icon: ICONS.settings, subtitle: 'Outils affichés et actifs dans l’appli.' },
]
/** Couleur du slash de chaque outil : rouge pour MEOW/SCOPE, jaune pour MEOW/CROSS. */
const SLASH: Record<string, string> = { SCOPE: 'slash-red', CROSS: 'slash-yellow', SCRIPT: 'slash-green', TEST: 'slash-blue' }

/** Nom affiché d'un outil (« MEOW/SCOPE », « MEOW/CROSS ») : police du logo, slash coloré. */
function Label({ text }: { text: string }) {
  const i = text.indexOf('/')
  if (i < 0) return <>{text}</>
  const slash = SLASH[text.slice(i + 1)] ?? 'slash-red'
  // Même police que le titre et le logo (Archivo grasse, élargie).
  return (
    <span className="logo">
      {text.slice(0, i)}
      <span className={slash}>/</span>
      {text.slice(i + 1)}
    </span>
  )
}

const NAV_SHOWN = NAV.filter((n) => !['games', 'zoom', 'cross', 'scripts'].includes(n.id) || desktop)
const NEEDS_MOUSE: Section[] = ['perf', 'btns', 'led', 'power', 'macros', 'games', 'scripts']
/** Sections qui n'écrivent pas de réglages (pas de « Lecture seule »). */
const NO_WRITE: Section[] = ['games', 'zoom', 'cross', 'scripts']

const hex4 = (n: number) => '0x' + n.toString(16).padStart(4, '0').toUpperCase()

const FILTERS: HIDDeviceFilter[] = [
  ...FUSION_PRODUCT_IDS.map((productId) => ({ vendorId: FUSION_VENDOR_ID, productId })),
  ...VENDOR_IDS.map((vendorId) => ({ vendorId })),
]

/** Appareils Pulsar déjà autorisés (l'application de bureau les autorise d'office). */
async function pulsarDevices(): Promise<HIDDevice[]> {
  if (!('hid' in navigator)) return []
  const all = await navigator.hid.getDevices()
  return all.filter((d) => FILTERS.some((f) => f.vendorId === d.vendorId && (f.productId === undefined || f.productId === d.productId)))
}

let lastProbeError = ''

/**
 * Le dongle expose plusieurs interfaces qui se ressemblent ; selon le système,
 * une seule accepte les rapports feature. On essaie chacune avec une lecture
 * sans effet (profil actif) et on garde la première qui répond.
 */
async function pickFusion(candidates: HIDDevice[], log: (dir: LogDirection, msg: string) => void): Promise<{ device: HIDDevice } | null> {
  for (const [i, device] of candidates.entries()) {
    const probe = new FeinmannF01(device, log)
    try {
      await probe.open()
      await probe.activeProfile()
      if (candidates.length > 1) log('info', `interface ${i + 1}/${candidates.length} retenue`)
      return { device }
    } catch (e) {
      lastProbeError = e instanceof Error ? e.message : String(e)
      log('info', `interface ${i + 1}/${candidates.length} ignorée : ${lastProbeError}`)
      await probe.close().catch(() => {})
    }
  }
  return null
}

function describeCollections(d: HIDDevice): string {
  return JSON.stringify(
    d.collections.map((c) => ({
      page: '0x' + (c.usagePage ?? 0).toString(16),
      usage: c.usage,
      in: c.inputReports?.map((r) => r.reportId),
      out: c.outputReports?.map((r) => r.reportId),
      feature: c.featureReports?.map((r) => r.reportId),
    })),
  )
}

const store = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem(key, value)
    } catch {
      // stockage indisponible
    }
  },
}

const NAMES_KEY = 'pulsar-vak:noms-profils'
/** Page web seulement : dans l'appli de bureau, la liste est dans ses réglages (toolsOff). */
const TOOLS_OFF_KEY = 'pulsar-vak:outils-off'
const CHARGE_RATE_KEY = 'pulsar-vak:vitesse-charge'
/** Rafraîchissement de la barre de signal (moyenne des mesures reçues entre deux). */
const SIGNAL_EVERY_MS = 4000
/** Dernière version dont les nouveautés ont été montrées. */
const SEEN_VERSION_KEY = 'pulsar-vak:version-vue'
const HISTORY_KEY = 'pulsar-vak:historique-batterie'
const DISCHARGE_KEY = 'pulsar-vak:decharge'
const DISCHARGE_RATE_KEY = 'pulsar-vak:vitesse-decharge'
const loadDischarge = (): DischargePoint[] => {
  try {
    const v = JSON.parse(store.get(DISCHARGE_KEY) ?? '[]')
    // Les versions 0.18-0.20 ont pu garder une lecture ratée à 255 % : on repart de zéro.
    return Array.isArray(v) && v.every((p) => p && p.level >= 0 && p.level <= 100) ? v : []
  } catch {
    return []
  }
}

/** Autonomie restante (ms) : mesure en cours, sinon vitesse de la dernière décharge. */
function remainingMs(points: DischargePoint[], level: number, rateKey = DISCHARGE_RATE_KEY): number | null {
  // Moins de 5 min par % sur batterie : valeur faussée (ancienne lecture à 255 %), ignorée.
  const saved = Number(store.get(rateKey))
  const rate = dischargeRate(points) ?? (saved >= 5 * 60_000 ? saved : null)
  return rate && level >= 0 ? rate * level : null
}
const loadNames = (): Record<number, string> => {
  try {
    return JSON.parse(store.get(NAMES_KEY) ?? '{}')
  } catch {
    return {}
  }
}

function download(name: string, data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  URL.revokeObjectURL(a.href)
}

export default function App() {
  const [view, setView] = useState<MouseView | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Page web : le dongle a redémarré ou a été rebranché, le navigateur redemande l'autorisation. */
  const [reauth, setReauth] = useState<string | null>(null)
  const [log, setLog] = useState<LogLine[]>([])
  const [showLog, setShowLog] = useState(false)
  const logRef = useRef<LogLine[]>([])
  const closeRef = useRef<(() => Promise<void>) | null>(null)
  const bibimbapRef = useRef<BibimbapLink | null>(null)
  const [bibimbap, setBibimbap] = useState<BibimbapLink | null>(null)
  const nordicBusyRef = useRef(false)
  const [fusion, setFusion] = useState<{ mouse: FeinmannF01; snap: FusionSnapshot; device: FeatureHidLike; demo: boolean } | null>(null)
  const [editing, setEditing] = useState(false)
  const [section, setSection] = useState<Section>('perf')
  const [dark, setDark] = useState(() => (store.get('pulsar-vak:theme') ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'sombre' : 'clair')) === 'sombre')
  const [batteryAt, setBatteryAt] = useState<number | null>(null)
  const [charge, setCharge] = useState<ChargePoint[]>([])
  const [discharge, setDischarge] = useState<DischargePoint[]>(loadDischarge)
  const [history, setHistory] = useState<Sample[]>(() => parseHistory(store.get(HISTORY_KEY)))
  /** Historique de la batterie d'une souris Bibimbap (X2 V2), à part de celui de la F01. */
  const [nordicHistory, setNordicHistory] = useState<Sample[]>([])
  /** Mesures de charge et de décharge de cette souris (estimations « 100 % dans » et autonomie). */
  const [nordicCharge, setNordicCharge] = useState<ChargePoint[]>([])
  const [nordicDischarge, setNordicDischarge] = useState<DischargePoint[] | null>(null)
  const nordicOffCharge = useRef(0)
  const [firmware, setFirmware] = useState<FirmwareInfo | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [toast, setToast] = useState<Toast>(null)
  const [writing, setWriting] = useState(false)
  const [names, setNames] = useState(loadNames)
  const [modal, setModal] = useState<'rename' | 'copy' | 'restore' | 'save' | null>(null)
  const [autoConfig, setAutoConfig] = useState<AutoConfig | null>(null)
  const [foreground, setForeground] = useState('')
  const [update, setUpdate] = useState<UpdateState | null>(null)
  const [news, setNews] = useState<Release[] | null>(null)
  const mainRef = useRef<HTMLElement>(null)

  // Nouvelle section : le contenu repart du haut.
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 })
  }, [section])

  // Après une mise à jour : les nouveautés depuis la dernière version vue.
  useEffect(() => {
    const seen = store.get(SEEN_VERSION_KEY)
    store.set(SEEN_VERSION_KEY, __APP_VERSION__)
    const list = seen ? releasesSince(seen, __APP_VERSION__) : CHANGELOG.filter((r) => r.version === __APP_VERSION__)
    if (list.length && (!seen || compareVersions(seen, __APP_VERSION__) < 0)) setNews(list)
  }, [])
  /**
   * Qualité du signal sans fil (0-100). Le dongle l'envoie environ une fois par
   * seconde ; on affiche la moyenne toutes les 4 s pour que la barre ne saute pas.
   */
  const [signal, setSignal] = useState<{ percent: number; at: number } | null>(null)
  const signalReadings = useRef<number[]>([])
  useEffect(() => {
    const t = setInterval(() => {
      const r = signalReadings.current
      signalReadings.current = []
      if (r.length) setSignal({ percent: Math.round(r.reduce((a, b) => a + b, 0) / r.length), at: Date.now() })
    }, SIGNAL_EVERY_MS)
    return () => clearInterval(t)
  }, [])

  useEffect(() => {
    store.set('pulsar-vak:theme', dark ? 'sombre' : 'clair')
    document.body.style.background = dark ? '#121211' : '#F4F4F1'
    // Barres de défilement de la page (hors de .theme) : suivent le thème.
    document.documentElement.classList.toggle('dark', dark)
  }, [dark])

  // Libellés des touches selon la disposition du clavier (AZERTY…), si le navigateur le permet.
  useEffect(() => {
    const kb = (navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } }).keyboard
    kb?.getLayoutMap?.()
      .then((map) => setKeyboardLayout((code) => map.get(code)))
      .catch(() => {})
  }, [])

  // Le message de réussite disparaît seul ; les erreurs restent affichées.
  useEffect(() => {
    if (toast?.kind !== 'ok') return
    const t = setTimeout(() => setToast(null), 4000)
    return () => clearTimeout(t)
  }, [toast])

  const addLog = useCallback((dir: LogDirection, msg: string) => {
    logRef.current = [...logRef.current.slice(-1999), { t: performance.now(), dir, msg }]
    setLog(logRef.current)
  }, [])

  const run = useCallback(
    async (task: () => Promise<MouseView>) => {
      setBusy(true)
      setError(null)
      try {
        await closeRef.current?.()
        closeRef.current = null
        setFusion(null)
        setEditing(false)
        setView(await task())
        setReauth(null)
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        addLog('error', msg)
        setError(msg)
      } finally {
        setBusy(false)
      }
    },
    [addLog],
  )

  const readFusion = (device: FeatureHidLike, demo: boolean) =>
    run(async () => {
      const mouse = new FeinmannF01(device, addLog)
      await mouse.open()
      closeRef.current = () => mouse.close()
      addLog('info', `ouvert : ${device.productName} (${hex4(device.vendorId)}:${hex4(device.productId)}), protocole Fusion`)
      if (demo) {
        mouse.initialDelayMs = 5
        mouse.writeSettleMs = 150
        mouse.verifyDelayMs = 50
        mouse.profileSettleMs = 100
      }
      const snap = await mouse.readAll()
      setFusion({ mouse, snap, device, demo })
      if (section === 'log' || section === 'tester') setSection('perf')
      return fromFusion(snap, device.productName, device.productId, demo)
    })

  /**
   * Batterie affichée comme pour la F01 : le pourcentage de la souris, sans les
   * petits tremblements à contre-sens ; mémorisé par souris (dongle et câble).
   */
  const shownBattery = (b: BibimbapLink, raw: Battery | null): Battery | null => {
    if (!raw) return null
    const measured = raw.level
    // Par souris (fabricant + modèle), pas par port : dongle et câble ont des identifiants USB différents.
    const key = `pv-bat-${hex4(b.device.vendorId)}-${b.info.mid}`
    let prev: ShownBattery | null = null
    try {
      prev = JSON.parse(localStorage.getItem(key) ?? 'null')
    } catch {
      prev = null
    }
    const now = Date.now()
    const level = stableLevel(prev, measured, raw.charging, now)
    try {
      localStorage.setItem(key, JSON.stringify({ level, at: now }))
    } catch {
      /* stockage indisponible : lissage limité à cette lecture */
    }
    // Historique (graphique d'Énergie), gardé 7 jours, une clé par souris.
    // « -s » : mesures de la souris (0.33.5) ; celles d'avant venaient du lissage abandonné.
    const hkey = `${HISTORY_KEY}:${hex4(b.device.vendorId)}-${b.info.mid}-s`
    setNordicHistory((h) => {
      const base = h.length ? h : parseHistory(store.get(hkey))
      const next = addSample(base, now, level, raw.charging)
      if (next !== base) store.set(hkey, JSON.stringify(next))
      return next
    })
    // Estimations, comme pour la F01 mais avec des clés propres à cette souris.
    const sfx = `:${hex4(b.device.vendorId)}-${b.info.mid}-s`
    // Une lecture « pas en charge » isolée ne remet pas l'estimation de charge à zéro : il en faut 10 d'affilée.
    nordicOffCharge.current = raw.charging ? 0 : nordicOffCharge.current + 1
    setNordicCharge((c) => {
      const next = raw.charging ? addReading(c, now, level) : nordicOffCharge.current >= 10 && c.length ? [] : c
      const rate = next !== c ? fastRate(next) : null
      if (rate) store.set(CHARGE_RATE_KEY + sfx, String(Math.round(rate)))
      return next
    })
    if (!raw.charging)
      setNordicDischarge((d) => {
        const base = d ?? (() => {
          try {
            const v = JSON.parse(store.get(DISCHARGE_KEY + sfx) ?? '[]')
            return Array.isArray(v) ? (v as DischargePoint[]) : []
          } catch {
            return []
          }
        })()
        const next = addDischarge(base, now, level)
        if (next === base) return base
        store.set(DISCHARGE_KEY + sfx, JSON.stringify(next))
        const rate = dischargeRate(next)
        if (rate && dischargeSpan(next) >= 3) store.set(DISCHARGE_RATE_KEY + sfx, String(Math.round(rate)))
        return next
      })
    setNow(now)
    return { ...raw, level, measured: raw.level }
  }

  /** Lecture complète d'une souris Bibimbap déjà ouverte (aussi après une écriture). */
  const readBibimbapView = async (b: BibimbapLink): Promise<{ view: MouseView; flash: Uint8Array }> => {
    const { mouse, info, device, demo } = b
    if (!(await mouse.setOnline(1))) throw new Error('Le dongle répond mais la souris est éteinte ou hors de portée.')
    try {
      const flash = await mouse.readConfigImage()
      if (decodeConfig(flash).nordicDpi) await mouse.readNordicMacros(flash)
      const battery = shownBattery(b, await mouse.battery().catch(() => null))
      const firmware = await mouse.firmwareVersion()
      const dongle = info.wired ? null : await mouse.dongleVersion()
      const profile = await mouse.currentProfile()
      const atk = atkModel(device.vendorId, info.cid, info.mid)
      const config = decodeConfig(flash, 5, atk?.sensor)
      // Écriture possible seulement sur une souris « Nordic » reconnue (X2 V2), format DPI vérifié.
      b.atk = atk
      b.writable = (config.nordicDpi && isNordicModel(info.mid, device.vendorId)) || atkWritable(atk, info.cid, info.mid, config.nordicDpi)
      const view = fromBibimbap(
        {
          info, firmware, dongle, profile, battery, config, atk,
          flashHex: {
            settings: toHex(flash.subarray(0, 256)),
            dpi3955: toHex(flash.subarray(Addr.Sensor3955Dpi, Addr.Sensor3955Dpi + 48)),
          },
        },
        device.productName, device.productId, demo,
      )
      return { view, flash }
    } finally {
      await mouse.setOnline(0).catch(() => {})
    }
  }

  /** Ouvre une souris Bibimbap et fait la poignée de main. */
  const openBibimbap = async (device: HidLike, demo: boolean): Promise<BibimbapLink> => {
    const mouse = new PulsarMouse(device, addLog)
    await mouse.open()
    addLog('info', `ouvert : ${device.productName} (${hex4(device.vendorId)}:${hex4(device.productId)}), protocole Bibimbap`)
    try {
      const info = await mouse.handshake()
      addLog('info', `poignée de main : MID ${info.mid}, CID ${info.cid}, ${info.connectionLabel}`)
      return { mouse, info, device, demo, writable: false }
    } catch (e) {
      await mouse.close().catch(() => {})
      throw e
    }
  }

  /** Souris ouverte gardée pour les relectures et écritures suivantes. */
  const attachBibimbap = (link: BibimbapLink) => {
    closeRef.current = async () => {
      bibimbapRef.current = null
      setBibimbap(null)
      await link.mouse.close()
    }
    bibimbapRef.current = link
    setBibimbap(link)
    // Palier DPI ou profil changé sur la souris : elle l'annonce (0x0A), on relit.
    let timer: ReturnType<typeof setTimeout> | undefined
    link.mouse.onEvent = () => {
      clearTimeout(timer)
      timer = setTimeout(() => void refreshBibimbap(), 300)
    }
  }

  const readBibimbap = (device: HidLike, demo: boolean) =>
    run(async () => {
      const link = await openBibimbap(device, demo)
      closeRef.current = () => link.mouse.close()
      const { view } = await readBibimbapView(link)
      attachBibimbap(link)
      return view
    })

  /**
   * Après un changement de polling, le dongle redémarre sa liaison USB :
   * l'ancienne connexion WebHID ne répond plus. On attend qu'il revienne
   * (même VID:PID), puis on rouvre et refait la poignée de main.
   */
  const reconnectBibimbap = async (old: BibimbapLink): Promise<BibimbapLink> => {
    if (old.demo) return old // la souris simulée ne redémarre pas
    await old.mouse.close().catch(() => {})
    const deadline = Date.now() + (desktop ? 8000 : 4000)
    let last = ''
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 400))
      const list = await navigator.hid.getDevices()
      const dev = list.find((d) => d.vendorId === old.device.vendorId && d.productId === old.device.productId && hasConfigChannel(d))
      if (!dev) continue
      try {
        const link = await openBibimbap(dev, false)
        attachBibimbap(link)
        addLog('info', 'dongle revenu après le changement de polling')
        return link
      } catch (e) {
        last = e instanceof Error ? e.message : String(e)
      }
    }
    if (!desktop) throw new ReauthNeeded()
    throw new Error(`le dongle ne revient pas après le changement de polling${last ? ` (${last})` : ''} : débranche et rebranche-le, puis reconnecte la souris`)
  }

  /** Relit la souris Bibimbap sans la refermer (événement, fin d'écriture). */
  const refreshBibimbap = async () => {
    const b = bibimbapRef.current
    if (!b || nordicBusyRef.current) return
    try {
      const { view } = await readBibimbapView(b)
      if (bibimbapRef.current === b) setView(view)
    } catch (e) {
      addLog('error', `relecture : ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  /** Écrit des réglages sur une souris « Nordic » (X2 V2), puis relit et vérifie. */
  const applyNordic = async (label: string, patch: NordicPatch): Promise<boolean> => {
    const b = bibimbapRef.current
    const cfg = (view?.raw as BibimbapData | undefined)?.config
    if (!b || !b.writable || !cfg) return false
    nordicBusyRef.current = true
    setWriting(true)
    setToast({ kind: 'busy', text: `Écriture : ${label}…` })
    try {
      const count = cfg.maxDpiStage.valid ? cfg.maxDpiStage.value : b.atk ? 8 : 4
      const writes = (b.atk ? atkWrites : nordicWrites)(patch, { maxRate: b.info.maxReportRate, count, active: cfg.currentDpi.valid ? cfg.currentDpi.value : 0 })
      // Le polling en dernier : son écriture fait redémarrer la liaison du dongle.
      const rate = writes.filter((w) => w.addr === NordicAddr.ReportRate)
      const others = writes.filter((w) => w.addr !== NordicAddr.ReportRate)
      let link = b
      b.mouse[b.atk ? 'allowAtkWrites' : 'allowNordicWrites'] = true
      try {
        if (!(await b.mouse.setOnline(1))) throw new Error('La souris est éteinte ou hors de portée.')
        for (const w of others) await b.mouse.writeFlash(w.addr, w.bytes)
        for (const w of rate) {
          // La liaison peut tomber avant ou après l'écho : c'est la relecture qui tranche.
          await b.mouse.writeFlash(w.addr, w.bytes).catch((e) => addLog('info', `polling : ${e instanceof Error ? e.message : e} (liaison redémarrée)`))
        }
      } finally {
        b.mouse.allowNordicWrites = b.mouse.allowAtkWrites = false
      }
      if (rate.length) {
        setToast({ kind: 'busy', text: `${label} : le dongle redémarre…` })
        link = await reconnectBibimbap(b)
      }
      const { view: next, flash } = await readBibimbapView(link)
      setView(next)
      const bad = writes.find((w) => w.bytes.some((v, i) => flash[w.addr + i] !== v))
      if (bad) throw new Error(`la souris n'a pas gardé la valeur écrite à 0x${bad.addr.toString(16)}`)
      setToast({ kind: 'ok', text: `${label} : enregistré et vérifié` })
      return true
    } catch (e) {
      if (e instanceof ReauthNeeded) {
        // Page web : le navigateur a retiré l'autorisation au redémarrage du dongle.
        bibimbapRef.current = null
        setBibimbap(null)
        closeRef.current = null
        setView(null) // pas d'anciennes valeurs affichées tant que la souris n'est pas relue
        setToast({ kind: 'ok', text: `${label} : écrit. Le dongle a redémarré.` })
        setReauth('Le dongle a redémarré pour changer de polling : le navigateur demande de le choisir à nouveau. Clique sur « Reconnecter la souris » pour vérifier le réglage.')
        return true
      }
      setToast({ kind: 'error', text: `${label} : ${e instanceof Error ? e.message : String(e)}` })
      return false
    } finally {
      nordicBusyRef.current = false
      setWriting(false)
    }
  }

  // Démo cachée de la X2 V2 simulée (tests de l'interface) : page ouverte avec « ?demo=x2v2 ».
  useEffect(() => {
    const demo = new URLSearchParams(location.search).get('demo')
    if (demo === 'x2v2') void readBibimbap(new MockX2V2(), true)
    if (demo === 'atk') void readBibimbap(new MockAtkGhost(), true)
    // Comme une vraie X2 V2 : le dongle disparaît au changement de polling (test de la reconnexion).
    if (demo === 'x2v2-drop') void readBibimbap(new MockX2V2(true), false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** `auto` : appareil (re)branché, sans clic ; seules les souris déjà autorisées sont ouvertes. */
  const connect = async (auto = false) => {
    let devices: HIDDevice[]
    try {
      devices = desktop || auto ? await pulsarDevices() : []
      if (!devices.length && !auto) devices = await navigator.hid.requestDevice({ filters: FILTERS })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return
    }
    if (!devices.length) return
    devices.forEach((d) => addLog('info', `${d.productName} ${hex4(d.productId)} : ${describeCollections(d)}`))
    const fusionCandidates = devices.filter(hasFusionChannel)
    if (fusionCandidates.length) {
      const f = await pickFusion(fusionCandidates, addLog)
      if (f) return readFusion(f.device, false)
      setError(`La souris ne répond sur aucune interface du dongle (${fusionCandidates.length} essayées) : ${lastProbeError}. Ferme Pulsar Fusion2, bouge la souris, puis réessaie.`)
      return
    }
    const b = devices.find(hasConfigChannel)
    if (b) return readBibimbap(b, false)
    const chip = devices.map(atkOtherChip).find(Boolean)
    if (chip) {
      setError(`Cette souris ATK utilise une autre puce (${chip}) que celles que MEOW/MOUSE sait lire : son protocole n'est pas encore géré. Exporte le diagnostic (Journal HID) et envoie-le-moi.`)
      return
    }
    setError('Aucun canal de configuration reconnu sur cet appareil. Exporte le diagnostic (Journal HID) et envoie-le-moi.')
    setSection('log')
    setShowLog(true)
  }

  const exportDiagnostic = () => {
    download(`pulsar-diagnostic-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`, {
      app: `meow-mouse ${__APP_VERSION__}`,
      date: new Date().toISOString(),
      userAgent: navigator.userAgent,
      view,
      log: logRef.current.map((l) => `${l.t.toFixed(0).padStart(7)} ${l.dir.padEnd(5)} ${l.msg}`),
    })
  }

  const saveBackup = () => {
    if (!fusion) return
    try {
      const b = toBackup(fusion.snap, `meow-mouse ${__APP_VERSION__}`)
      download(backupFileName(b), b)
      setToast({ kind: 'ok', text: `Réglages du profil ${b.profile} sauvegardés dans ${backupFileName(b)}` })
    } catch (e) {
      setToast({ kind: 'error', text: e instanceof Error ? e.message : String(e) })
    }
  }

  const saveAllBackup = async () => {
    if (!fusion) return
    setWriting(true)
    try {
      const snaps = await readAllProfiles(fusion.mouse, fusion.snap.activeProfile, (p) => setToast({ kind: 'busy', text: `Lecture du profil ${p}/6…` }))
      const b = toFullBackup(snaps, fusion.snap.activeProfile, names, `meow-mouse ${__APP_VERSION__}`)
      download(fullBackupFileName(b), b)
      setToast({ kind: 'ok', text: `6 profils sauvegardés dans ${fullBackupFileName(b)}` })
    } catch (e) {
      setToast({ kind: 'error', text: e instanceof Error ? e.message : String(e) })
    } finally {
      setWriting(false)
    }
  }

  // La vue suit toujours l'état lu de la souris.
  useEffect(() => {
    if (fusion) setView(fromFusion(fusion.snap, fusion.device.productName, fusion.device.productId, fusion.demo))
  }, [fusion])

  // Batterie et charge relues chaque seconde (branchement détecté tout de suite).
  const fusionMouse = fusion?.mouse
  // En jeu (programme de la liste Jeux au premier plan) : batterie relue toutes les 10 s au lieu de chaque seconde.
  const inGame = !!autoConfig?.rules.some((r) => r.exe.toLowerCase() === foreground.trim().replace(/\.exe$/i, '').toLowerCase())
  const inGameRef = useRef(inGame)
  inGameRef.current = inGame
  useEffect(() => {
    if (!fusionMouse) return
    setBatteryAt(Date.now())
    let stopped = false
    let running = false
    let offCharge = 0 // lectures « pas en charge » d'affilée
    let lastRead = 0
    const tick = async () => {
      // L'application de bureau relit aussi fenêtre cachée (alerte batterie).
      if (running || (document.hidden && !desktop)) return
      if (inGameRef.current && Date.now() - lastRead < 10_000) return
      lastRead = Date.now()
      running = true
      try {
        const battery = await fusionMouse.batteryStatus()
        if (stopped) return
        setFusion((f) => (f && f.mouse === fusionMouse ? { ...f, snap: { ...f.snap, battery } } : f))
        setBatteryAt(Date.now())
        // Une lecture « pas en charge » isolée ne remet pas l'estimation à zéro : il en faut 10 d'affilée.
        offCharge = battery?.charging ? 0 : offCharge + 1
        setCharge((c) => {
          const next = battery?.charging && battery.level >= 0 ? addReading(c, Date.now(), battery.level) : offCharge >= 10 && c.length ? [] : c
          // Vitesse mesurée gardée pour estimer dès le branchement la prochaine fois.
          const rate = next !== c ? fastRate(next) : null
          if (rate) store.set(CHARGE_RATE_KEY, String(Math.round(rate)))
          return next
        })
        // Historique (graphique d'Énergie), gardé 7 jours.
        if (battery && battery.level >= 0)
          setHistory((h) => {
            const next = addSample(h, Date.now(), battery.level, battery.charging)
            if (next !== h) store.set(HISTORY_KEY, JSON.stringify(next))
            return next
          })
        // Sur batterie : autonomie mesurée d'une session à l'autre (gardée si l'appli redémarre).
        if (battery && !battery.charging && battery.level >= 0)
          setDischarge((d) => {
            const next = addDischarge(d, Date.now(), battery.level)
            if (next === d) return d
            store.set(DISCHARGE_KEY, JSON.stringify(next))
            const rate = dischargeRate(next)
            if (rate && dischargeSpan(next) >= 3) store.set(DISCHARGE_RATE_KEY, String(Math.round(rate)))
            return next
          })
      } catch {
        // souris en veille : on réessaiera au prochain tour
      } finally {
        running = false
      }
    }
    const poll = setInterval(tick, 1_000)
    const clock = setInterval(() => setNow(Date.now()), 1_000)
    return () => {
      stopped = true
      clearInterval(poll)
      clearInterval(clock)
    }
  }, [fusionMouse])

  // ── Application de bureau : connexion automatique, zone de notification, profils par jeu ──
  const connectRef = useRef(connect)
  connectRef.current = connect
  const fusionRef = useRef(fusion)
  fusionRef.current = fusion
  useEffect(() => {
    if (!desktop) return
    desktop.getConfig().then(setAutoConfig)
    desktop.getForeground().then(setForeground)
    const offs = [desktop.onForeground(setForeground), desktop.onConfig(setAutoConfig)]
    // Au lancement, puis quand le dongle est rebranché.
    pulsarDevices().then((d) => { if (d.length) connectRef.current() })
    return () => offs.forEach((off) => off())
  }, [])

  // Batterie d'une souris Bibimbap (X2 V2), au même rythme que la F01 : chaque seconde,
  // en pause page cachée (page web), toutes les 10 s en jeu. Le pilote Pulsar le fait
  // toutes les 5 s avec la même séquence (réveil, batterie, fin) : la souris peut dormir.
  useEffect(() => {
    if (!bibimbap) return
    let running = false
    let lastRead = 0
    const t = setInterval(async () => {
      const b = bibimbapRef.current
      if (!b || b !== bibimbap || running || nordicBusyRef.current || (document.hidden && !desktop)) return
      if (inGameRef.current && Date.now() - lastRead < 10_000) return
      lastRead = Date.now()
      running = true
      b.mouse.quiet = true // chaque seconde : pas dans le Journal HID
      try {
        if (!(await b.mouse.setOnline(1))) return // souris en veille : rien à lire
        const raw = await b.mouse.battery()
        await b.mouse.setOnline(0)
        const battery = shownBattery(b, raw)
        setView((v) => (v && v.protocol === 'bibimbap' && bibimbapRef.current === b ? { ...v, battery } : v))
      } catch {
        /* hors de portée ou débranchée : on réessaiera */
      } finally {
        b.mouse.quiet = false
        running = false
      }
    }, 1_000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bibimbap])

  // Souris ou dongle débranché / rebranché (appli et page web) : on relit tout seul.
  // Page web : seulement les appareils déjà autorisés une fois (sinon « Connecter la souris »).
  useEffect(() => {
    if (!navigator.hid) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const ours = (d: HIDDevice) => FILTERS.some((f) => f.vendorId === d.vendorId)
    const onConnect = (e: HIDConnectionEvent) => {
      // Pendant une écriture X2 V2, le dongle redémarre au changement de polling : l'écriture s'en charge.
      if (!ours(e.device) || nordicBusyRef.current || fusionRef.current || bibimbapRef.current) return
      clearTimeout(timer)
      timer = setTimeout(() => void connectRef.current(true), 1000)
    }
    const onDisconnect = (e: HIDConnectionEvent) => {
      const b = bibimbapRef.current
      if (!b || nordicBusyRef.current || b.device !== e.device) return
      addLog('info', `${e.device.productName} débranché`)
      void closeRef.current?.().catch(() => {})
      closeRef.current = null
      setView(null)
      if (desktop) setError('Souris débranchée : rebranche le dongle ou le câble, elle sera relue automatiquement.')
      else setReauth('Souris débranchée. Rebranche le dongle ou le câble, puis clique sur « Reconnecter la souris » (le navigateur redemande l’autorisation pour ce dongle).')
    }
    navigator.hid.addEventListener('connect', onConnect)
    navigator.hid.addEventListener('disconnect', onDisconnect)
    return () => {
      clearTimeout(timer)
      navigator.hid.removeEventListener('connect', onConnect)
      navigator.hid.removeEventListener('disconnect', onDisconnect)
    }
  }, [addLog])

  // Mise à jour disponible (vérifiée par l'application de bureau) : rappel sous la version.
  useEffect(() => {
    if (!desktop) return
    desktop.update.get().then(setUpdate)
    return desktop.update.onChange(setUpdate)
  }, [])

  // Palier DPI changé sur la souris (bouton DPI) : le dongle l'envoie de lui-même
  // sur son interface « souris ». On suit le palier actif et on l'affiche à l'écran.
  const fusionDevice = fusion && !fusion.demo ? fusion.device : null
  useEffect(() => {
    if (!fusionDevice || !('hid' in navigator)) return
    let dev: HIDDevice | null = null
    let openedHere = false
    let logged = false
    const onReport = (e: HIDInputReportEvent) => {
      const ev = parseDongleEvent(e.reportId, new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength))
      if (ev?.kind === 'signal') {
        signalReadings.current.push(Math.min(100, ev.percent))
        return
      }
      if (ev?.kind !== 'dpi') return
      const f = fusionRef.current
      if (!f || f.demo) return
      if (!logged) addLog('info', `Événement du dongle : palier ${ev.stage} (${ev.dpi} DPI)`)
      logged = true
      const stages = f.snap.dpi.stages
      if (ev.stage < 1 || ev.stage > stages.length) return
      setFusion((x) => (x && x.mouse === f.mouse ? { ...x, snap: { ...x.snap, dpi: { ...x.snap.dpi, active: ev.stage } } } : x))
      desktop?.osd({ kind: 'dpi', dpi: ev.dpi, stage: ev.stage, count: stages.length, color: stages[ev.stage - 1]?.color ?? null })
    }
    ;(async () => {
      const all = await navigator.hid.getDevices()
      dev = all.find((d) => d !== (fusionDevice as unknown) && d.vendorId === fusionDevice.vendorId && d.productId === fusionDevice.productId && hasEventChannel(d)) ?? null
      if (!dev) return
      if (!dev.opened) {
        await dev.open()
        openedHere = true
      }
      dev.addEventListener('inputreport', onReport)
    })().catch((e) => addLog('info', `Événements DPI indisponibles : ${e instanceof Error ? e.message : String(e)}`))
    return () => {
      setSignal(null)
      signalReadings.current = []
      dev?.removeEventListener('inputreport', onReport)
      if (openedHere) dev?.close().catch(() => {})
    }
  }, [fusionDevice, addLog])

  const saveAutoConfig = async (c: AutoConfig) => {
    setAutoConfig(c)
    setAutoConfig(await desktop!.setConfig(c))
  }

  // Outils coupés dans Réglages : cachés du menu (et inactifs, côté appli de bureau).
  const [webToolsOff, setWebToolsOff] = useState<ToolId[]>(() => TOOLS.filter((t) => (store.get(TOOLS_OFF_KEY) ?? '').split(',').includes(t)))
  const toolsOff = desktop ? autoConfig?.toolsOff ?? [] : webToolsOff
  const setTool = (t: ToolId, on: boolean) => {
    const next = TOOLS.filter((x) => (x === t ? !on : toolsOff.includes(x)))
    if (desktop) {
      if (autoConfig) saveAutoConfig({ ...autoConfig, toolsOff: next })
    } else {
      setWebToolsOff(next)
      store.set(TOOLS_OFF_KEY, next.join(','))
    }
  }

  // Dernière batterie valide : une lecture ratée (souris occupée) ne fait pas sauter l'affichage.
  const goodBattery = useRef<{ mouse: FeinmannF01; battery: FusionSnapshot['battery'] } | null>(null)
  const snapBattery = fusion?.snap.battery
  if (fusion && snapBattery && snapBattery.level >= 0 && snapBattery.level <= 100) goodBattery.current = { mouse: fusion.mouse, battery: snapBattery }
  const bat = fusion && goodBattery.current?.mouse === fusion.mouse ? goodBattery.current.battery : undefined
  const remaining = bat && !bat.charging && bat.level >= 0 ? remainingMs(discharge, bat.level) : null
  const remainingText = remaining === null ? null : formatRemaining(remaining)
  // Souris Bibimbap (X2 V2) : ses propres mesures et vitesses mémorisées.
  const nordicSfx = bibimbap ? `:${hex4(bibimbap.device.vendorId)}-${bibimbap.info.mid}-s` : ''
  const nordicBat = bibimbap && view?.protocol === 'bibimbap' ? view.battery : null
  const nordicRemaining = nordicBat && !nordicBat.charging ? remainingMs(nordicDischarge ?? [], nordicBat.level, DISCHARGE_RATE_KEY + nordicSfx) : null
  const nordicRemainingText = nordicRemaining === null || view?.demo ? null : formatRemaining(nordicRemaining)
  useEffect(() => {
    desktop?.setStatus({
      profile: fusion && !fusion.demo ? fusion.snap.activeProfile : 0,
      battery: fusion && !fusion.demo ? bat?.level ?? null : null,
      charging: !!bat?.charging,
      remaining: fusion && !fusion.demo ? remainingText : null,
      names,
    })
  }, [fusion, names, remainingText, bat?.level, bat?.charging])

  // SetMouseDPITableIndex d'un script Lua : palier actif du profil en cours.
  useEffect(
    () =>
      desktop?.scripts.onDpi(async (index) => {
        const f = fusionRef.current
        if (!f || f.demo) return
        try {
          const p = f.snap.activeProfile
          const active = await f.mouse.setActiveStage(index, p, true)
          setFusion((x) => (x && x.mouse === f.mouse ? { ...x, snap: { ...x.snap, dpi: { ...x.snap.dpi, active } } } : x))
        } catch (e) {
          addLog('error', `Script : palier ${index} refusé (${e instanceof Error ? e.message : String(e)})`)
        }
      }),
    [addLog],
  )

  // Scripts Lua : macros de la souris lues en arrière-plan à la connexion (PlayMacro).
  useEffect(() => {
    if (!desktop || !fusionMouse || fusion?.demo) return
    let cancelled = false
    ;(async () => {
      try {
        const items = []
        for (const id of await fusionMouse.listMacros()) items.push(await fusionMouse.readMacro(id))
        if (!cancelled) desktop.scripts.setMacros(items.map((m) => ({ name: m.name, events: m.events })))
      } catch (e) {
        addLog('info', `Macros non lues pour les scripts : ${e instanceof Error ? e.message : String(e)}`)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [fusionMouse])

  // Filet de sécurité : Ctrl + Alt + Maj + R remet les boutons d'usine (profil actif).
  useEffect(() => {
    const run = async () => {
      const f = fusionRef.current
      if (!f) return
      setToast({ kind: 'busy', text: "Remise des boutons d'usine…" })
      try {
        const n = await f.mouse.emergencyResetButtons(f.snap.activeProfile)
        const snap = await f.mouse.readAll()
        setFusion((x) => (x && x.mouse === f.mouse ? { ...x, snap } : x))
        setToast({ kind: 'ok', text: n ? `Boutons d'usine rétablis (${n}) sur le profil ${f.snap.activeProfile}` : 'Les boutons étaient déjà d’usine' })
      } catch (e) {
        setToast({ kind: 'error', text: `Remise d'usine : ${e instanceof Error ? e.message : String(e)}` })
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (!desktop && e.ctrlKey && e.altKey && e.shiftKey && e.code === 'KeyR') {
        e.preventDefault()
        run()
      }
    }
    window.addEventListener('keydown', onKey)
    const off = desktop?.onEmergencyReset(run)
    return () => {
      window.removeEventListener('keydown', onKey)
      off?.()
    }
  }, [])

  const switchRef = useRef<(p: number) => Promise<void>>(async () => {})
  useEffect(() => desktop?.onTrayProfile((p) => switchRef.current(p)), [])

  // Un seul essai par changement de programme au premier plan (pas de boucle si la souris dort).
  const tried = useRef('')
  useEffect(() => {
    if (!autoConfig || !fusion || fusion.demo || busy || writing) return
    const target = profileFor(autoConfig, foreground)
    const key = `${foreground}>${target}`
    if (target === null || target === fusion.snap.activeProfile || tried.current === key) return
    tried.current = key
    addLog('info', `Profil automatique : ${foreground} → profil ${target}`)
    // Bulle au moment de la demande (raccourcis et zone de notification : affichée par l'appli de bureau).
    desktop?.osd({ kind: 'profile', profile: target, name: nameOf(target) })
    switchRef.current(target)
  }, [autoConfig, foreground, fusion, busy, writing, addLog])

  const toggleEditing = () => {
    if (!fusion) return
    const next = !editing
    fusion.mouse.writesEnabled = next
    setEditing(next)
  }

  const apply: Apply = async (label, write, update) => {
    setWriting(true)
    setToast({ kind: 'busy', text: `Écriture : ${label}…` })
    try {
      const v = await write()
      setFusion((f) => (f ? { ...f, snap: update(f.snap, v) } : f))
      setToast({ kind: 'ok', text: `${label} : enregistré et vérifié` })
      return true
    } catch (e) {
      setToast({ kind: 'error', text: `${label} : ${e instanceof Error ? e.message : String(e)}` })
      return false
    } finally {
      setWriting(false)
    }
  }

  // Changements de profil à la suite (raccourci pressé plusieurs fois, jeu…) :
  // un seul à la fois, et seule la dernière demande arrivée entre-temps compte.
  // Sans ça, la relecture d'un profil déjà quitté réaffichait l'ancien profil.
  const switching = useRef(false)
  const nextProfile = useRef<number | null>(null)
  const switchProfile = async (p: number) => {
    if (!fusion) return
    if (switching.current) {
      nextProfile.current = p
      return
    }
    if (p === fusionRef.current?.snap.activeProfile) return
    switching.current = true
    setWriting(true)
    const mouse = fusion.mouse
    const newer = (t: number) => {
      const n = nextProfile.current
      nextProfile.current = null
      return n !== null && n !== t ? n : null
    }
    try {
      let target: number | null = p
      while (target !== null) {
        const t: number = target
        nextProfile.current = null
        setToast({ kind: 'busy', text: `Passage à « ${nameOf(t)} »…` })
        await mouse.switchProfile(t)
        // Profil confirmé par la souris : l'afficher tout de suite, puis relire ses réglages.
        setFusion((f) => (f && f.mouse === mouse ? { ...f, snap: { ...f.snap, activeProfile: t } } : f))
        target = newer(t)
        if (target !== null) continue
        setToast({ kind: 'busy', text: `« ${nameOf(t)} » actif, lecture de ses réglages…` })
        const snap = await mouse.readAll(t)
        target = newer(t)
        if (target !== null) continue // relecture périmée : on passe à la demande suivante
        setFusion((f) => (f && f.mouse === mouse ? { ...f, snap } : f))
        setToast({ kind: 'ok', text: `« ${nameOf(t)} » actif, réglages relus` })
      }
    } catch (e) {
      setToast({ kind: 'error', text: e instanceof Error ? e.message : String(e) })
    } finally {
      switching.current = false
      nextProfile.current = null
      setWriting(false)
    }
  }

  switchRef.current = switchProfile

  const nameOf = (p: number) => names[p]?.trim() || `Profil ${p}`
  const rename = (p: number, name: string) => {
    const next = { ...names, [p]: name.trim().slice(0, 24) }
    if (!next[p]) delete next[p]
    setNames(next)
    store.set(NAMES_KEY, JSON.stringify(next))
  }

  const supported = 'hid' in navigator
  const snap = fusion?.snap
  const ro = !editing
  const current = NAV.find((n) => n.id === section)!
  const locked = busy || writing
  const bibimbapOnly = view?.protocol === 'bibimbap'

  return (
    <div className={`theme shell ${dark ? 'dark' : ''} sans ${desktop ? 'framed' : ''}`}>
      <WindowBar />
      <aside className="side">
        <span className="logo brand">
          MEOW<span>/</span>MOUSE
        </span>

        <DeviceCard view={view} snap={snap} battery={bat} batteryAt={batteryAt} now={now} busy={busy} charge={bibimbap ? nordicCharge : charge} chargeRateKey={CHARGE_RATE_KEY + nordicSfx} remaining={bibimbap ? nordicRemainingText : remainingText} signal={signal && now - signal.at < 2.5 * SIGNAL_EVERY_MS ? signal.percent : null} />

        <nav className="nav" aria-label="Réglages">
          {NAV_SHOWN.filter((n) => !toolsOff.includes(n.id as ToolId)).map((n) => (
            <button key={n.id} aria-current={section === n.id ? 'page' : undefined} onClick={() => setSection(n.id)}>
              <Icon d={n.icon} />
              <Label text={n.label} />
            </button>
          ))}
        </nav>

        <div className="bottom">
          <div role="group" aria-label="Thème" className="seg" style={{ gridTemplateColumns: '1fr 1fr', marginBottom: 6 }}>
            <button aria-pressed={!dark} onClick={() => setDark(false)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
              <Icon d={ICONS.sun} size={14} />
              Clair
            </button>
            <button aria-pressed={dark} onClick={() => setDark(true)} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
              <Icon d={ICONS.moon} size={14} />
              Sombre
            </button>
          </div>
          <button className="btn tall" disabled={busy} onClick={() => readFusion(MockFeinmannDongle.demo(), true)}>
            Mode démo
          </button>
          <button className="btn tall inv" disabled={!supported || busy} onClick={() => connect()}>
            {busy ? 'Lecture…' : view && !view.demo ? 'Relire la souris' : 'Connecter la souris'}
          </button>
          {update?.available && (
            <button className="btn update-btn" onClick={() => desktop?.update.install()}>
              Mise à jour {update.version ? `v${update.version} ` : ''}disponible
            </button>
          )}
          <div className="version">
            <span className="logo">
              MEOW<span>/</span>MOUSE
            </span>
            <span>v{__APP_VERSION__}</span>
            <button className="linkish" onClick={() => setNews(CHANGELOG.slice(0, 6))}>
              Nouveautés
            </button>
          </div>
        </div>
      </aside>

      <svg className={`bg-slash ${section === 'zoom' ? 'red' : section === 'cross' ? 'yellow' : section === 'scripts' ? 'green' : ''}`} viewBox="0 0 240 260" aria-hidden="true">
        <path d="M168 0h52L72 260H20z" />
      </svg>
      <main className="main" ref={mainRef}>
        {fusion && snap && (
          <div className="topbar">
            <Segmented
              label="Profil"
              className="inline"
              options={[1, 2, 3, 4, 5, 6].map((p) => ({ value: p, label: nameOf(p) }))}
              value={snap.activeProfile}
              disabled={locked}
              onPick={(p) => switchProfile(p)}
            />
            <button className="btn ghost" disabled={locked} onClick={() => setModal('rename')}>
              Renommer
            </button>
            <button className="btn ghost" disabled={locked || ro} onClick={() => setModal('copy')}>
              Copier vers…
            </button>
            <div className="grow" />
            <label>
              Modifier
              <Hint text="Autorise l'écriture des réglages sur la souris. Désactivé, l'appli ne fait que lire : rien ne peut être changé par erreur." />
              <input className="sw" type="checkbox" checked={editing} onChange={toggleEditing} disabled={locked} />
            </label>
            <button className="btn tall" disabled={locked || ro} onClick={() => setModal('restore')} title={ro ? 'Active « Modifier » pour restaurer' : undefined}>
              Restaurer…
            </button>
            <button className="btn accent" disabled={locked} onClick={() => setModal('save')}>
              Sauvegarder
            </button>
          </div>
        )}

        <div className="page-head">
          <div>
            <h1>
              <Label text={current.label} />
            </h1>
            {(() => {
              const text = fusion && ro && NEEDS_MOUSE.includes(section) && !NO_WRITE.includes(section)
                ? 'Lecture seule : rien ne sera écrit sur la souris. Active « Modifier » pour changer les réglages.'
                : current.subtitle + (NEEDS_MOUSE.includes(section) && !NO_WRITE.includes(section) ? ' Chaque modification est relue sur la souris.' : '')
              return text ? <p>{text}</p> : null
            })()}
          </div>
          {fusion?.demo && <span className="notice">Mode démo : données simulées, aucune souris n'est lue.</span>}
        </div>

        {!supported && <div className="notice error">Ce navigateur ne gère pas WebHID. Ouvre cette page dans Chrome ou Edge sur ton PC.</div>}
        {error && <div className="notice error">{error}</div>}
        {reauth && !busy && (
          <div className="notice reauth">
            <span>{reauth}</span>
            <button className="btn inv" onClick={() => connect()}>
              Reconnecter la souris
            </button>
          </div>
        )}

        {NEEDS_MOUSE.includes(section) && !fusion && (bibimbapOnly ? (
          // ATK : Performance, Boutons et Énergie sont modifiables, le reste est affiché en lecture seule.
          bibimbap?.writable && (!bibimbap.atk || ['perf', 'btns', 'power'].includes(section)) ? (
            <>
              <NordicView atk={!!bibimbap.atk} view={view!} section={section} busy={busy || writing} maxRate={bibimbap.info.maxReportRate} apply={applyNordic} />
              {section === 'power' && !view!.demo && <BatteryChart history={nordicHistory} now={now} />}
            </>
          ) : (
            <LegacyView view={view!} />
          )
        ) : <Welcome busy={busy} supported={supported} onConnect={() => connect()} onDemo={() => readFusion(MockFeinmannDongle.demo(), true)} />)}

        {fusion && snap && (
          <>
            {section === 'perf' && <Performance mouse={fusion.mouse} snap={snap} ro={ro} busy={locked} apply={apply} />}
            {section === 'btns' && <Buttons mouse={fusion.mouse} snap={snap} ro={ro} busy={locked} apply={apply} />}
            {section === 'led' && <Lighting mouse={fusion.mouse} snap={snap} ro={ro} busy={locked} apply={apply} />}
            {section === 'power' && <Power mouse={fusion.mouse} snap={snap} ro={ro} busy={locked} apply={apply} />}
            {section === 'power' && !fusion.demo && <BatteryChart history={history} now={now} />}
            {section === 'power' && desktop && autoConfig && (
              <section className="card w-560">
                <div className="row" style={{ borderTop: 'none', minHeight: 56 }}>
                  <span>
                    Alerte batterie faible
                    <Hint text="Prévient quand la batterie passe sous 20 %, puis sous 10 %. Réglage de l'appli : pas besoin d'activer « Modifier »." />
                  </span>
                  <div className="inline">
                    <Segmented
                      label="Alerte batterie faible"
                      className="inline"
                      options={[
                        { value: 'bubble', label: 'Bulle' },
                        { value: 'notification', label: 'Notification' },
                        { value: 'off', label: 'Aucune' },
                      ]}
                      value={autoConfig.batteryAlert ?? 'bubble'}
                      onPick={(v) => saveAutoConfig({ ...autoConfig, batteryAlert: v })}
                    />
                    <button className="btn" disabled={(autoConfig.batteryAlert ?? 'bubble') === 'off'} onClick={() => desktop?.testBatteryAlert()}>
                      Essayer
                    </button>
                  </div>
                </div>
              </section>
            )}
            {section === 'games' && autoConfig && <Games config={autoConfig} onChange={saveAutoConfig} foreground={foreground} activeProfile={snap.activeProfile} nameOf={nameOf} />}
            {section === 'scripts' && (
              <Scripts
                profile={snap.activeProfile}
                nameOf={nameOf}
                reservedKeys={[...(autoConfig?.hotkeys !== false ? normalizeHotkeys(autoConfig?.hotkeyKeys) : []), autoConfig?.zoom?.key ?? ''].filter(Boolean)}
              />
            )}
            {section === 'macros' && <Macros key={fusion.snap.activeProfile + (fusion.demo ? 'd' : 'r')} mouse={fusion.mouse} snap={snap} ro={ro} busy={locked} apply={apply} />}
          </>
        )}

        {section === 'log' && (
          <section className="card w-760" style={{ maxWidth: 960 }}>
            <div className="row" style={{ borderTop: 'none', minHeight: 60 }}>
              <span>
                Journal des échanges HID <span className="muted small" style={{ paddingLeft: 6 }}>{log.length} lignes</span>
              </span>
              <div className="inline">
                <button className="btn" aria-expanded={showLog} onClick={() => setShowLog(!showLog)}>
                  {showLog ? 'Masquer' : 'Afficher'}
                </button>
                <button className="btn inv" disabled={!log.length && !view} onClick={exportDiagnostic}>
                  Exporter le diagnostic
                </button>
              </div>
            </div>
            {showLog && (
              <pre className="log">
                {log.length === 0 && <span className="info">Rien pour l'instant : connecte la souris.</span>}
                {log.map((l, i) => (
                  <div key={i} className={l.dir}>
                    {l.dir === 'out' ? '→ ' : l.dir === 'in' ? '← ' : '· '}
                    {l.msg}
                  </div>
                ))}
              </pre>
            )}
          </section>
        )}

        {section === 'log' && desktop && (
          <FirmwareCard
            info={firmware}
            onLoad={() => desktop!.firmware.info().then(setFirmware)}
            onUpdate={async () => {
              if (!window.confirm("Ouvrir Pulsar Fusion2 pour mettre à jour le firmware ?\n\nMEOW/MOUSE se déconnecte de la souris : un seul logiciel doit lui parler pendant la mise à jour. Suis ensuite les étapes de Fusion2, puis referme-le et clique sur « Connecter la souris ».")) return
              await closeRef.current?.().catch(() => {})
              setFusion(null)
              setView(null)
              if (!(await desktop!.firmware.openFusion2())) setToast({ kind: 'error', text: 'Fusion2 introuvable : installe-le depuis pulsar.gg/download.' })
            }}
          />
        )}

        {section === 'zoom' && desktop && autoConfig && <Zoom config={autoConfig} onChange={saveAutoConfig} />}
        {section === 'cross' && desktop && autoConfig && <Cross config={autoConfig} onChange={saveAutoConfig} />}
        {section === 'settings' && (
          <div className="stack" style={{ maxWidth: 960 }}>
            <section className="card">
              <h2>Outils</h2>
              <p className="muted small" style={{ margin: 0, padding: '0 20px 14px' }}>Un outil coupé disparaît du menu et ne fait plus rien : ni loupe, ni réticule, ni script, ni raccourci. Ses réglages sont gardés.</p>
              {NAV_SHOWN.filter((n) => (TOOLS as readonly string[]).includes(n.id)).map((n) => (
                <div key={n.id} className="row">
                  <span>
                    <Label text={n.label} />
                    <span className="muted small" style={{ display: 'block' }}>{n.subtitle}</span>
                  </span>
                  <input className="sw" type="checkbox" aria-label={`Afficher ${n.label}`} disabled={!!desktop && !autoConfig} checked={!toolsOff.includes(n.id as ToolId)} onChange={(e) => setTool(n.id as ToolId, e.target.checked)} />
                </div>
              ))}
            </section>
          </div>
        )}
        {section === 'tester' && (
          <MouseTester
            mouse={
              snap && !fusion?.demo
                ? { model: 'Feinmann F01', pollingHz: snap.pollingHz, dpi: snap.dpi.stages[snap.dpi.active - 1]?.x ?? null, debounceMs: snap.debounceMs }
                : null
            }
          />
        )}
      </main>

      {toast && (
        <div className={`toast ${toast.kind}`} role="status">
          <b>{toast.kind === 'ok' ? '✓' : toast.kind === 'error' ? '✗' : '…'}</b>
          <span>{toast.text}</span>
          {toast.kind !== 'busy' && (
            <button className="icon-btn" aria-label="Fermer" onClick={() => setToast(null)}>
              <CloseIcon />
            </button>
          )}
        </div>
      )}

      {modal === 'rename' && snap && (
        <RenameModal initial={names[snap.activeProfile] ?? ''} profile={snap.activeProfile} onClose={() => setModal(null)} onSave={(n) => { rename(snap.activeProfile, n); setModal(null) }} />
      )}
      {modal === 'copy' && fusion && snap && (
        <CopyModal
          active={snap.activeProfile}
          nameOf={nameOf}
          onClose={() => setModal(null)}
          onCopy={async (target) => {
            setModal(null)
            const ok = await apply(
              `Copie vers « ${nameOf(target)} »`,
              async () => (await copyProfile(fusion.mouse, snap, target, (label, i, total) => setToast({ kind: 'busy', text: total > 1 ? `Copie ${i}/${total} : ${label}` : label }))).snapshot,
              (_s, v) => v,
            )
            if (ok && names[snap.activeProfile] && !names[target]) rename(target, `${nameOf(snap.activeProfile)} (copie)`)
          }}
        />
      )}
      {news && (
        <Modal title="Nouveautés" onClose={() => setNews(null)} footer={<button className="btn inv" onClick={() => setNews(null)}>OK</button>}>
          <div className="news">
            {news.map((r) => (
              <section key={r.version}>
                <h3>Version {r.version}</h3>
                <ul>
                  {r.items.map((it) => (
                    <li key={it}>{it}</li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </Modal>
      )}
      {modal === 'save' && fusion && snap && (
        <Modal title="Sauvegarder" onClose={() => setModal(null)} footer={<button className="btn ghost" onClick={() => setModal(null)}>Annuler</button>}>
          <p>Enregistre les réglages dans un fichier, à garder ou à partager. « Restaurer… » les réapplique.</p>
          <div className="save-choices">
            <button className="btn tall" onClick={() => { setModal(null); saveBackup() }}>
              <b>Ce profil</b>
              <span className="muted small">« {nameOf(snap.activeProfile)} », immédiat</span>
            </button>
            <button className="btn tall" onClick={() => { setModal(null); saveAllBackup() }}>
              <b>Les 6 profils</b>
              <span className="muted small">avec leurs noms, environ 30 s</span>
            </button>
          </div>
        </Modal>
      )}
      {modal === 'restore' && fusion && snap && (
        <RestoreModal
          snap={snap}
          nameOf={nameOf}
          onClose={() => setModal(null)}
          onApplyAll={async (full) => {
            setModal(null)
            const ok = await apply(
              `Restauration de ${full.profiles.length} profils`,
              async () => (await restoreProfiles(fusion.mouse, full.profiles, snap.activeProfile, (text) => setToast({ kind: 'busy', text: `Restauration · ${text}` }))).snapshot,
              (_s, v) => v,
            )
            if (ok && Object.keys(full.names).length) {
              const next = { ...names, ...full.names }
              setNames(next)
              store.set(NAMES_KEY, JSON.stringify(next))
            }
          }}
          onApply={async (b) => {
            setModal(null)
            const changes = diffBackup(snap, b)
            await apply(
              `Restauration (${changes.length} réglage${changes.length > 1 ? 's' : ''})`,
              async () => {
                let cur = snap
                for (const [i, c] of changes.entries()) {
                  setToast({ kind: 'busy', text: `Restauration ${i + 1}/${changes.length} : ${c.label}` })
                  await c.apply(fusion.mouse, cur.activeProfile)
                  cur = c.update(cur)
                }
                return cur
              },
              (_s, v) => v,
            )
          }}
        />
      )}
    </div>
  )
}

function DeviceCard({ view, snap, battery, batteryAt, now, busy, charge, chargeRateKey, remaining, signal }: { view: MouseView | null; snap?: FusionSnapshot; battery?: FusionSnapshot['battery']; batteryAt: number | null; now: number; busy: boolean; charge: ChargePoint[]; chargeRateKey: string; remaining: string | null; signal: number | null }) {
  if (!view)
    return (
      <div className="device-card">
        <div className="head">
          <span className="model">{busy ? 'Lecture…' : 'Aucune souris'}</span>
        </div>
        <span className="small muted">Connecte la souris ou lance le mode démo.</span>
      </div>
    )
  const model = view.identity.find((r) => r.label === 'Modèle')?.value ?? 'Souris Pulsar'
  const bat = battery ?? view.battery
  // Qualité du signal sans fil (liaison souris-dongle), en bleu sous la batterie.
  const signalMeter = signal !== null && (
    <div className="meter signal" title="Signal sans fil entre la souris et le dongle. Faible : rapproche le dongle (rallonge USB).">
      <div className="bar">
        <div style={{ width: `${signal}%` }} />
      </div>
      <span>{signal} %</span>
    </div>
  )
  return (
    <div className="device-card">
      <div className="head">
        <span className="model">{model}</span>
        {view.demo && <span className="tag">Démo</span>}
      </div>
      <span className="small muted">
        {view.productName.replace(' (simulé)', '')} · {view.protocol === 'fusion' ? 'Fusion' : 'Bibimbap'}
      </span>
      {bat && bat.level >= 0 ? (
        <>
          <div className="meter">
            <div className="bar">
              <div style={{ width: `${Math.min(100, bat.level)}%` }} />
            </div>
            <span>{bat.level} %</span>
          </div>
          {signalMeter}
          <span className="muted" style={{ fontSize: 11 }}>
            {bat.charging ? (
              <span className="charging">
                <Icon d={ICONS.plug} size={12} />
                {bat.level >= 100 ? 'Chargée' : 'En charge'}
              </span>
            ) : (
              <>Sur batterie{remaining && ` · ~${remaining} restantes`}</>
            )}
            {bat.charging && bat.level < 100 && (() => {
              const eta = chargeEta(charge, bat.level)
              if (eta !== null) return ` · 100 % dans ~${formatEta(eta)}`
              // Pas encore de mesure : vitesse de la dernière charge, si on la connaît.
              const saved = Number(store.get(chargeRateKey))
              // Moins de 15 s par % : valeur faussée (ancienne lecture à 255 %), ignorée.
              if (saved >= 15_000) return ` · 100 % dans ~${formatEta(etaFromRate(saved, bat.level))}`
              // Il faut voir passer un pourcentage entier : on dit où on en est.
              const seen = charge.length
              return seen <= 1 ? ' · estimation au prochain %…' : ' · estimation au % suivant…'
            })()}
            {/* Lecture chaque seconde : l'âge n'est utile que si la souris ne répond plus (veille). */}
            {snap && batteryAt && now - batteryAt > 15_000 && ` · lu il y a ${Math.round((now - batteryAt) / 1000)} s`}
          </span>
        </>
      ) : (
        <>
          {signalMeter}
          <span className="muted" style={{ fontSize: 11 }}>Batterie non lue</span>
        </>
      )}
    </div>
  )
}

function Welcome({ busy, supported, onConnect, onDemo }: { busy: boolean; supported: boolean; onConnect: () => void; onDemo: () => void }) {
  return (
    <section className="card welcome">
      <h2>Pour commencer</h2>
      <div className="card-pad">
        <ol>
          <li>Ferme Pulsar Fusion2 : un seul logiciel à la fois doit parler à la souris.</li>
          <li>Bouge la souris pour la réveiller.</li>
          <li>Clique sur « Connecter la souris » et choisis « Feinmann 8K Dongle ».</li>
          <li>Active « Modifier » en haut à droite pour changer les réglages.</li>
        </ol>
        <div className="inline">
          <button className="btn inv tall" disabled={busy || !supported} onClick={onConnect}>
            Connecter la souris
          </button>
          <button className="btn tall" disabled={busy} onClick={onDemo}>
            Essayer le mode démo
          </button>
        </div>
      </div>
    </section>
  )
}

/** Souris gérées par le protocole Bibimbap : affichage en lecture seule. */
function LegacyView({ view }: { view: MouseView }) {
  return (
    <div className="grid-2">
      {[
        { title: 'Appareil', rows: view.identity },
        { title: 'Capteur', rows: view.sensor },
        { title: 'Énergie', rows: view.power },
        { title: 'DPI', rows: view.dpi.stages.map((s, i) => ({ label: `Palier ${i + 1}${i === view.dpi.active ? ' (actif)' : ''}`, value: `${s.x}`, muted: false })) },
      ].map((c) => (
        <section key={c.title} className="card">
          <h2>{c.title}</h2>
          {c.rows.map((r) => (
            <div key={r.label} className="row">
              <span>{r.label}</span>
              <span className={r.muted ? 'muted' : ''}>{r.value}</span>
            </div>
          ))}
        </section>
      ))}
    </div>
  )
}

function RenameModal({ initial, profile, onClose, onSave }: { initial: string; profile: number; onClose: () => void; onSave: (n: string) => void }) {
  const [v, setV] = useState(initial)
  return (
    <Modal
      title={`Renommer le profil ${profile}`}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>Annuler</button>
          <button className="btn inv" onClick={() => onSave(v)}>Enregistrer</button>
        </>
      }
    >
      <p>Le nom est gardé dans ce navigateur : la souris ne stocke pas de nom de profil.</p>
      <input className="input" autoFocus maxLength={24} value={v} placeholder={`Profil ${profile}`} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && onSave(v)} />
    </Modal>
  )
}

function CopyModal({ active, nameOf, onClose, onCopy }: { active: number; nameOf: (p: number) => string; onClose: () => void; onCopy: (t: number) => void }) {
  const others = [1, 2, 3, 4, 5, 6].filter((p) => p !== active)
  const [target, setTarget] = useState(others[0])
  return (
    <Modal
      title={`Copier « ${nameOf(active)} »`}
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>Annuler</button>
          <button className="btn inv" onClick={() => onCopy(target)}>Copier</button>
        </>
      }
    >
      <p>
        Tous les réglages du profil cible (DPI, polling, LED, boutons…) seront remplacés, puis la souris passera sur ce profil. Seules les
        différences sont écrites, chacune vérifiée.
      </p>
      <Select value={target} onChange={(v) => setTarget(Number(v))} minWidth={260} label="Profil cible">
        {others.map((p) => (
          <option key={p} value={p}>
            {p} · {nameOf(p)}
          </option>
        ))}
      </Select>
    </Modal>
  )
}

function RestoreModal({ snap, nameOf, onClose, onApply, onApplyAll }: {
  snap: FusionSnapshot
  nameOf: (p: number) => string
  onClose: () => void
  onApply: (b: Backup) => void
  onApplyAll: (f: FullBackup) => void
}) {
  const [file, setFile] = useState<AnyBackup | null>(null)
  const [pick, setPick] = useState<'all' | number>('all')
  const [error, setError] = useState<string | null>(null)
  const [fileLabel, setFileLabel] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const backup = file?.kind === 'one' ? file.backup : file?.kind === 'all' && pick !== 'all' ? file.full.profiles.find((p) => p.profile === pick) ?? null : null
  const all = file?.kind === 'all' && pick === 'all' ? file.full : null
  const changes = backup ? diffBackup(snap, backup) : []
  const load = async (f: File | undefined) => {
    setFile(null)
    setPick('all')
    setError(null)
    if (!f) return
    setFileLabel(f.name)
    try {
      setFile(parseAnyBackup(await f.text()))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  const fileName = (p: number) => (file?.kind === 'all' && file.full.names[p]) || `Profil ${p}`
  return (
    <Modal
      title="Restaurer une sauvegarde"
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>Annuler</button>
          {all ? (
            <button className="btn inv" onClick={() => onApplyAll(all)}>
              Restaurer les {all.profiles.length} profils
            </button>
          ) : (
            <button className="btn inv" disabled={!changes.length} onClick={() => backup && onApply(backup)}>
              {changes.length ? `Appliquer ${changes.length} changement${changes.length > 1 ? 's' : ''}` : 'Appliquer'}
            </button>
          )}
        </>
      }
    >
      <p>Choisis un fichier créé par « Sauvegarder » (un profil ou les 6). Seul ce qui diffère de la souris sera écrit, puis vérifié.</p>
      <div className="inline">
        <input ref={input} type="file" accept=".json,application/json" hidden onChange={(e) => { load(e.target.files?.[0]); e.target.value = '' }} />
        <button className="btn" onClick={() => input.current?.click()}>
          Choisir un fichier
        </button>
        <span className="small muted file-name">{fileLabel || 'aucun fichier choisi'}</span>
      </div>
      {error && <p style={{ color: 'var(--bad)' }}>{error}</p>}
      {file?.kind === 'all' && (
        <>
          <p className="small muted">
            Sauvegarde de {file.full.profiles.length} profils du {new Date(file.full.date).toLocaleString('fr-FR')}.
          </p>
          <Select value={pick} onChange={(v) => setPick(v === 'all' ? 'all' : Number(v))} minWidth={320} label="Que restaurer">
            <option value="all">Tous les profils, avec leurs noms</option>
            {file.full.profiles.map((p) => (
              <option key={p.profile} value={p.profile}>
                {fileName(p.profile)} → profil actif ({nameOf(snap.activeProfile)})
              </option>
            ))}
          </Select>
          {all && (
            <p className="small muted">
              Chaque profil est activé à son tour pour écrire ce qui diffère, puis la souris revient sur « {nameOf(snap.activeProfile)} ». Compte environ
              10 s par profil.
            </p>
          )}
        </>
      )}
      {backup && (
        <>
          {file?.kind === 'one' && (
            <p className="small muted">
              Sauvegarde du {new Date(backup.date).toLocaleString('fr-FR')} (profil {backup.profile})
              {backup.profile !== snap.activeProfile && `, appliquée au profil actif (${snap.activeProfile})`}.
            </p>
          )}
          {changes.length === 0 ? (
            <p style={{ color: 'var(--ok)' }}>Identique aux réglages actuels : rien à faire.</p>
          ) : (
            <table className="diff-table">
              <tbody>
                {changes.map((c) => (
                  <tr key={c.label}>
                    <td>{c.label}</td>
                    <td className="muted">{c.from}</td>
                    <td>→ {c.to}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </Modal>
  )
}

/** Version du firmware (dongle) et mise à jour via l'outil officiel Fusion2. */
function FirmwareCard({ info, onLoad, onUpdate }: { info: FirmwareInfo | null; onLoad: () => void; onUpdate: () => void }) {
  useEffect(() => {
    onLoad()
  }, [])
  return (
    <section className="card w-760" style={{ maxWidth: 960 }}>
      <div className="card-head">
        <h2>
          Firmware
          <Hint text="MEOW/MOUSE n'écrit jamais de firmware (risque de rendre la souris inutilisable). La mise à jour se fait avec Pulsar Fusion2, l'outil officiel, qui contient les derniers firmwares." />
        </h2>
        <button className="btn inv" disabled={!info?.fusion2} onClick={onUpdate}>
          Mettre à jour avec Fusion2
        </button>
      </div>
      <div className="row">
        <span>Dongle Feinmann 8K</span>
        <span className="small">{info === null ? 'lecture…' : info.dongle ? `${info.dongle.version} (REV ${info.dongle.rev})` : 'non détecté'}</span>
      </div>
      <div className="row">
        <span>Pulsar Fusion2</span>
        <span className="small">
          {info === null ? 'recherche…' : info.fusion2 ? `installé${info.fusion2.version ? ` (version ${info.fusion2.version})` : ''}` : (
            <a href="https://www.pulsar.gg/pages/download">non installé : télécharger</a>
          )}
        </span>
      </div>
    </section>
  )
}

