import { useCallback, useRef, useState } from 'react'
import { Addr, FEINMANN_F01_MID } from './protocol/constants'
import { decodeConfig, type MouseConfig, type Setting } from './protocol/decode'
import {
  PulsarMouse,
  REQUEST_FILTERS,
  hasConfigChannel,
  type Battery,
  type DeviceInfo,
  type HidLike,
  type LogDirection,
} from './protocol/device'
import { toHex } from './protocol/frame'
import { MockF01 } from './protocol/mock'

interface Snapshot {
  productName: string
  productId: number
  info: DeviceInfo
  online: boolean
  firmware: string
  dongle: string | null
  profile: number | null
  battery: Battery | null
  flash: Uint8Array
  config: MouseConfig
  demo: boolean
}

interface LogLine {
  t: number
  dir: LogDirection
  msg: string
}

const hex4 = (n: number) => '0x' + n.toString(16).padStart(4, '0').toUpperCase()

function SettingValue({ s, format }: { s: Setting; format?: (v: number) => string }) {
  if (!s.valid) return <span className="muted">non défini ({s.value})</span>
  return <>{format ? format(s.value) : s.value}</>
}

export default function App() {
  const [snap, setSnap] = useState<Snapshot | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [log, setLog] = useState<LogLine[]>([])
  const [showLog, setShowLog] = useState(false)
  const mouseRef = useRef<PulsarMouse | null>(null)
  const logRef = useRef<LogLine[]>([])

  const addLog = useCallback((dir: LogDirection, msg: string) => {
    logRef.current = [...logRef.current.slice(-1999), { t: performance.now(), dir, msg }]
    setLog(logRef.current)
  }, [])

  const readAll = useCallback(
    async (device: HidLike, demo: boolean) => {
      setBusy(true)
      setError(null)
      try {
        await mouseRef.current?.close()
        const mouse = new PulsarMouse(device, addLog)
        mouseRef.current = mouse
        await mouse.open()
        addLog('info', `ouvert : ${device.productName} (VID ${hex4(device.vendorId)} PID ${hex4(device.productId)})`)
        const info = await mouse.handshake()
        addLog('info', `poignée de main : MID ${info.mid}, CID ${info.cid}, ${info.connectionLabel}`)
        const online = await mouse.setOnline(1)
        if (!online) throw new Error('Le dongle répond mais la souris est éteinte ou hors de portée.')
        const flash = await mouse.readConfigImage()
        const battery = await mouse.battery().catch(() => null)
        const firmware = await mouse.firmwareVersion()
        const dongle = info.wired ? null : await mouse.dongleVersion()
        const profile = await mouse.currentProfile()
        await mouse.setOnline(0)
        setSnap({
          productName: device.productName,
          productId: device.productId,
          info,
          online,
          firmware,
          dongle,
          profile,
          battery,
          flash,
          config: decodeConfig(flash),
          demo,
        })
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

  const connect = async () => {
    try {
      const devices = await navigator.hid.requestDevice({ filters: REQUEST_FILTERS })
      const device = devices.find(hasConfigChannel)
      if (!device) {
        if (devices.length) setError("Appareil choisi, mais pas de canal de configuration (report ID 8). Envoie-moi le journal.")
        devices.forEach((d) =>
          addLog('info', `${d.productName} ${hex4(d.productId)} : ${JSON.stringify(d.collections.map((c) => ({ page: c.usagePage, usage: c.usage, in: c.inputReports?.map((r) => r.reportId), out: c.outputReports?.map((r) => r.reportId) })))}`),
        )
        return
      }
      await readAll(device, false)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const exportDiagnostic = () => {
    if (!snap) return
    const dump = {
      app: 'pulsar-vak 0.1.0',
      date: new Date().toISOString(),
      userAgent: navigator.userAgent,
      device: { productName: snap.productName, productId: hex4(snap.productId) },
      info: snap.info,
      firmware: snap.firmware,
      dongle: snap.dongle,
      profile: snap.profile,
      battery: snap.battery,
      flash_0_255: toHex(snap.flash.subarray(0, 256)),
      flash_dpi3955: toHex(snap.flash.subarray(Addr.Sensor3955Dpi, Addr.Sensor3955Dpi + 48)),
      decoded: snap.config,
      log: logRef.current.map((l) => `${l.t.toFixed(0).padStart(7)} ${l.dir.padEnd(5)} ${l.msg}`),
    }
    const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `pulsar-diagnostic-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const supported = 'hid' in navigator
  const c = snap?.config

  return (
    <div className="app">
      <header>
        <div>
          <h1>Pulsar-Vak</h1>
          <p className="muted">Configuration de la Feinmann F01, sans logiciel à installer.</p>
        </div>
        <span className="badge">Lecture seule</span>
      </header>

      {!supported && (
        <div className="card warn">
          Ce navigateur ne gère pas WebHID. Ouvre cette page dans <b>Chrome</b> ou <b>Edge</b> sur ton PC.
        </div>
      )}

      <div className="actions">
        <button onClick={connect} disabled={!supported || busy}>
          {busy ? 'Lecture…' : snap && !snap.demo ? 'Relire la souris' : 'Connecter la souris'}
        </button>
        <button className="secondary" onClick={() => readAll(new MockF01(), true)} disabled={busy}>
          Mode démo
        </button>
        {snap && (
          <button className="secondary" onClick={exportDiagnostic}>
            Exporter le diagnostic
          </button>
        )}
      </div>

      {error && <div className="card error">{error}</div>}

      {snap && c && (
        <>
          {snap.demo && <div className="card warn">Mode démo : données simulées, aucune souris n'est lue.</div>}
          {snap.info.mid !== FEINMANN_F01_MID && (
            <div className="card warn">
              Modèle MID {snap.info.mid} : ce n'est pas une F01 (MID {FEINMANN_F01_MID}). Les valeurs peuvent être mal décodées.
            </div>
          )}

          <section className="grid">
            <div className="card">
              <h2>Appareil</h2>
              <dl>
                <dt>Modèle</dt>
                <dd>{snap.info.mid === FEINMANN_F01_MID ? 'Feinmann F01' : `MID ${snap.info.mid}`}</dd>
                <dt>Via</dt>
                <dd>{snap.productName}</dd>
                <dt>Connexion</dt>
                <dd>{snap.info.connectionLabel}</dd>
                <dt>Firmware souris</dt>
                <dd>{snap.firmware}</dd>
                {snap.dongle && (
                  <>
                    <dt>Firmware dongle</dt>
                    <dd>{snap.dongle}</dd>
                  </>
                )}
                <dt>Profil actif</dt>
                <dd>{snap.profile ?? '—'}</dd>
              </dl>
            </div>

            <div className="card">
              <h2>Batterie</h2>
              {snap.battery ? (
                <>
                  <div className="big">{snap.battery.level} %</div>
                  <div className="bar">
                    <div style={{ width: `${Math.min(100, snap.battery.level)}%` }} />
                  </div>
                  <p className="muted">
                    {(snap.battery.voltageMv / 1000).toFixed(2)} V{snap.battery.charging ? ' · en charge' : ''}
                  </p>
                </>
              ) : (
                <p className="muted">Non lue</p>
              )}
            </div>

            <div className="card">
              <h2>Capteur</h2>
              <dl>
                <dt>Polling</dt>
                <dd>{c.reportRate ? `${c.reportRate} Hz` : '—'}</dd>
                <dt>LOD</dt>
                <dd><SettingValue s={c.lod} format={(v) => (v === 1 ? '1 mm' : v === 2 ? '2 mm' : `${v}`)} /></dd>
                <dt>Motion Sync</dt>
                <dd><SettingValue s={c.motionSync} format={(v) => (v ? 'Activé' : 'Désactivé')} /></dd>
                <dt>Angle snapping</dt>
                <dd><SettingValue s={c.angleSnapping} format={(v) => (v ? 'Activé' : 'Désactivé')} /></dd>
                <dt>Ripple control</dt>
                <dd><SettingValue s={c.ripple} format={(v) => (v ? 'Activé' : 'Désactivé')} /></dd>
                <dt>Mode capteur</dt>
                <dd><SettingValue s={c.sensorMode} /></dd>
                <dt>Réglage d'angle</dt>
                <dd>{c.angleTune.valid ? `${c.angleTune.degrees}°` : <span className="muted">non supporté</span>}</dd>
              </dl>
            </div>

            <div className="card">
              <h2>Boutons et énergie</h2>
              <dl>
                <dt>Debounce</dt>
                <dd><SettingValue s={c.debounce} format={(v) => `${v} ms`} /></dd>
                <dt>Veille</dt>
                <dd><SettingValue s={c.sleepTime} format={(v) => `valeur ${v}`} /></dd>
                <dt>Économie batterie</dt>
                <dd>{c.powerSaveBattery.valid ? `sous ${c.powerSaveBattery.value} %` : <span className="muted">non supporté</span>}</dd>
                <dt>Ventilateur</dt>
                <dd><SettingValue s={c.fanMode} /></dd>
              </dl>
            </div>
          </section>

          <section className="card">
            <h2>
              Paliers DPI{' '}
              <span className="muted small">
                (<SettingValue s={c.maxDpiStage} /> actifs, palier courant n° <SettingValue s={c.currentDpi} format={(v) => String(v + 1)} />)
              </span>
            </h2>
            <div className="dpis">
              {c.dpis.map((d, i) => {
                const enabled = !c.maxDpiStage.valid || i < c.maxDpiStage.value
                const current = c.currentDpi.valid && i === c.currentDpi.value
                return (
                  <div key={i} className={`dpi ${current ? 'current' : ''} ${enabled ? '' : 'disabled'}`}>
                    <span className="dot" style={{ background: d.color }} />
                    <span className="value">{d.valid ? (d.x === d.y ? d.x : `${d.x} × ${d.y}`) : '—'}</span>
                    <span className="muted small">n° {i + 1}</span>
                  </div>
                )
              })}
            </div>
          </section>

          <section className="card">
            <h2>Affectation des boutons</h2>
            <table>
              <tbody>
                {c.keys.map((k) => (
                  <tr key={k.index}>
                    <td className="muted">Bouton {k.index + 1}</td>
                    <td>{k.label}</td>
                    <td className="mono muted">
                      {k.type}:{hex4(k.value)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}

      <section className="card">
        <h2 className="clickable" onClick={() => setShowLog(!showLog)}>
          Journal HID {showLog ? '▾' : '▸'} <span className="muted small">({log.length} lignes)</span>
        </h2>
        {showLog && (
          <pre className="log">
            {log.map((l, i) => (
              <div key={i} className={l.dir}>
                {l.dir === 'out' ? '→ ' : l.dir === 'in' ? '← ' : '· '}
                {l.msg}
              </div>
            ))}
          </pre>
        )}
      </section>

      <footer className="muted small">
        Projet personnel, non affilié à Pulsar Gaming Gears. Cette version ne fait que lire la souris.
      </footer>
    </div>
  )
}
