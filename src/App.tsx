import { useCallback, useEffect, useRef, useState } from 'react'
import FusionEditor from './FusionEditor'
import MouseTester from './MouseTester'
import ProfileBar from './ProfileBar'
import { backupFileName, toBackup } from './fusion/backup'
import { FeinmannF01, hasFusionChannel, type FeatureHidLike, type FusionSnapshot } from './fusion/device'
import { MockFeinmannDongle } from './fusion/mock'
import { FUSION_PRODUCT_IDS, FUSION_VENDOR_ID, setKeyboardLayout } from './fusion/protocol'
import { fromBibimbap, fromFusion, type MouseView, type Row } from './model'
import { Addr, VENDOR_IDS } from './protocol/constants'
import { decodeConfig } from './protocol/decode'
import { PulsarMouse, hasConfigChannel, type HidLike, type LogDirection } from './protocol/device'
import { toHex } from './protocol/frame'

interface LogLine {
  t: number
  dir: LogDirection
  msg: string
}

const hex4 = (n: number) => '0x' + n.toString(16).padStart(4, '0').toUpperCase()

const FILTERS: HIDDeviceFilter[] = [
  ...FUSION_PRODUCT_IDS.map((productId) => ({ vendorId: FUSION_VENDOR_ID, productId })),
  ...VENDOR_IDS.map((vendorId) => ({ vendorId })),
]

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

function Rows({ rows }: { rows: Row[] }) {
  return (
    <dl>
      {rows.map((r) => (
        <div key={r.label} className="row">
          <dt>{r.label}</dt>
          <dd className={r.muted ? 'muted' : ''}>{r.value}</dd>
        </div>
      ))}
    </dl>
  )
}

export default function App() {
  const [view, setView] = useState<MouseView | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [log, setLog] = useState<LogLine[]>([])
  const [showLog, setShowLog] = useState(false)
  const logRef = useRef<LogLine[]>([])
  const closeRef = useRef<(() => Promise<void>) | null>(null)
  const [fusion, setFusion] = useState<{ mouse: FeinmannF01; snap: FusionSnapshot; device: FeatureHidLike; demo: boolean } | null>(null)
  const [editing, setEditing] = useState(false)
  const [tab, setTab] = useState<'config' | 'tester'>('config')
  const [batteryAt, setBatteryAt] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())

  // Libellés des touches selon la disposition du clavier (AZERTY…), si le navigateur le permet.
  useEffect(() => {
    const kb = (navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } }).keyboard
    kb?.getLayoutMap?.()
      .then((map) => setKeyboardLayout((code) => map.get(code)))
      .catch(() => {})
  }, [])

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
      return fromFusion(snap, device.productName, device.productId, demo)
    })

  const readBibimbap = (device: HidLike, demo: boolean) =>
    run(async () => {
      const mouse = new PulsarMouse(device, addLog)
      await mouse.open()
      closeRef.current = () => mouse.close()
      addLog('info', `ouvert : ${device.productName} (${hex4(device.vendorId)}:${hex4(device.productId)}), protocole Bibimbap`)
      const info = await mouse.handshake()
      addLog('info', `poignée de main : MID ${info.mid}, CID ${info.cid}, ${info.connectionLabel}`)
      if (!(await mouse.setOnline(1))) throw new Error('Le dongle répond mais la souris est éteinte ou hors de portée.')
      const flash = await mouse.readConfigImage()
      const battery = await mouse.battery().catch(() => null)
      const firmware = await mouse.firmwareVersion()
      const dongle = info.wired ? null : await mouse.dongleVersion()
      const profile = await mouse.currentProfile()
      await mouse.setOnline(0)
      return fromBibimbap(
        {
          info, firmware, dongle, profile, battery,
          config: decodeConfig(flash),
          flashHex: {
            settings: toHex(flash.subarray(0, 256)),
            dpi3955: toHex(flash.subarray(Addr.Sensor3955Dpi, Addr.Sensor3955Dpi + 48)),
          },
        },
        device.productName, device.productId, demo,
      )
    })

  const connect = async () => {
    let devices: HIDDevice[]
    try {
      devices = await navigator.hid.requestDevice({ filters: FILTERS })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      return
    }
    if (!devices.length) return
    devices.forEach((d) => addLog('info', `${d.productName} ${hex4(d.productId)} : ${describeCollections(d)}`))
    const fusion = devices.find(hasFusionChannel)
    if (fusion) return readFusion(fusion, false)
    const bibimbap = devices.find(hasConfigChannel)
    if (bibimbap) return readBibimbap(bibimbap, false)
    setError("Aucun canal de configuration reconnu sur cet appareil. Ouvre le journal HID et envoie-le-moi.")
    setShowLog(true)
  }

  const download = (name: string, data: unknown) => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = name
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const saveBackup = () => {
    if (!fusion) return
    try {
      const b = toBackup(fusion.snap, `pulsar-vak ${__APP_VERSION__}`)
      download(backupFileName(b), b)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const exportDiagnostic = () => {
    const dump = {
      app: `pulsar-vak ${__APP_VERSION__}`,
      date: new Date().toISOString(),
      userAgent: navigator.userAgent,
      view,
      log: logRef.current.map((l) => `${l.t.toFixed(0).padStart(7)} ${l.dir.padEnd(5)} ${l.msg}`),
    }
    download(`pulsar-diagnostic-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`, dump)
  }

  const supported = 'hid' in navigator

  const onFusionChange = (snap: FusionSnapshot) => {
    setFusion((f) => (f ? { ...f, snap } : f))
  }

  // La vue suit toujours l'état lu de la souris.
  useEffect(() => {
    if (fusion) setView(fromFusion(fusion.snap, fusion.device.productName, fusion.device.productId, fusion.demo))
  }, [fusion])

  // Batterie et charge relues toutes les 10 s (onglet visible seulement).
  const fusionMouse = fusion?.mouse
  useEffect(() => {
    if (!fusionMouse) return
    setBatteryAt(Date.now())
    let stopped = false
    const tick = async () => {
      if (document.hidden) return
      try {
        const battery = await fusionMouse.batteryStatus()
        if (stopped) return
        setFusion((f) => (f && f.mouse === fusionMouse ? { ...f, snap: { ...f.snap, battery } } : f))
        setBatteryAt(Date.now())
      } catch {
        // souris en veille : on réessaiera au prochain tour
      }
    }
    const poll = setInterval(tick, 10_000)
    const clock = setInterval(() => setNow(Date.now()), 1_000)
    return () => {
      stopped = true
      clearInterval(poll)
      clearInterval(clock)
    }
  }, [fusionMouse])

  const toggleEditing = () => {
    if (!fusion) return
    const next = !editing
    fusion.mouse.writesEnabled = next
    setEditing(next)
  }

  return (
    <div className="app">
      <header>
        <div>
          <h1>Pulsar-Vak</h1>
          <p className="muted">Configuration de la Feinmann F01, sans logiciel à installer.</p>
        </div>
        <span className={`badge ${editing ? 'edit' : ''}`}>{editing ? 'Modifications actives' : 'Lecture seule'}</span>
      </header>

      <nav className="tabs">
        <button className={tab === 'config' ? 'on' : ''} onClick={() => setTab('config')}>
          Configuration
        </button>
        <button className={tab === 'tester' ? 'on' : ''} onClick={() => setTab('tester')}>
          Testeur de souris
        </button>
      </nav>

      {tab === 'config' && (
        <>
        {!supported && (
          <div className="card warn">
            Ce navigateur ne gère pas WebHID. Ouvre cette page dans <b>Chrome</b> ou <b>Edge</b> sur ton PC.
          </div>
        )}

        <div className="actions">
          <button onClick={connect} disabled={!supported || busy}>
            {busy ? 'Lecture…' : view && !view.demo ? 'Relire la souris' : 'Connecter la souris'}
          </button>
          <button className="secondary" onClick={() => readFusion(new MockFeinmannDongle(), true)} disabled={busy}>
            Mode démo
          </button>
          {fusion && (
            <button className={editing ? 'danger' : 'secondary'} onClick={toggleEditing} disabled={busy}>
              {editing ? 'Terminer les modifications' : 'Modifier les réglages'}
            </button>
          )}
          {fusion && (
            <button className="secondary" onClick={saveBackup} disabled={busy}>
              Sauvegarder les réglages
            </button>
          )}
          {(view || log.length > 0) && (
            <button className="secondary" onClick={exportDiagnostic}>
              Exporter le diagnostic
            </button>
          )}
        </div>

        {busy && <p className="muted small">La souris répond par radio : la lecture complète prend quelques secondes.</p>}
        {error && <div className="card error">{error}</div>}

        {view && (
          <>
            {view.demo && <div className="card warn">Mode démo : données simulées, aucune souris n'est lue.</div>}
            {view.warnings.length > 0 && (
              <div className="card warn">
                {view.warnings.map((w) => (
                  <div key={w}>{w}</div>
                ))}
              </div>
            )}

            {fusion && <ProfileBar mouse={fusion.mouse} snap={fusion.snap} editing={editing} onSnap={onFusionChange} />}
          {editing && fusion && <FusionEditor mouse={fusion.mouse} snap={fusion.snap} onChange={onFusionChange} />}

            <section className="grid">
              <div className="card">
                <h2>Appareil</h2>
                <Rows rows={view.identity} />
              </div>

              <div className="card">
                <h2>Batterie</h2>
                {view.battery ? (
                  <>
                    <div className="big">{view.battery.level} %</div>
                    <div className="bar">
                      <div style={{ width: `${Math.min(100, view.battery.level)}%` }} />
                    </div>
                    <p className="muted">
                      {view.battery.voltageMv ? `${(view.battery.voltageMv / 1000).toFixed(2)} V · ` : ''}
                      {view.battery.charging ? '⚡ en charge' : 'sur batterie'}
                      {fusion && batteryAt && ` · lu il y a ${Math.max(0, Math.round((now - batteryAt) / 1000))} s`}
                    </p>
                  </>
                ) : (
                  <p className="muted">Non lue</p>
                )}
              </div>

              <div className="card">
                <h2>Capteur</h2>
                <Rows rows={view.sensor} />
              </div>

              <div className="card">
                <h2>Boutons, énergie et LED</h2>
                <Rows rows={view.power} />
              </div>
            </section>

            <section className="card">
              <h2>
                Paliers DPI{' '}
                <span className="muted small">
                  ({view.dpi.count} actifs{view.dpi.active !== null ? `, palier courant n° ${view.dpi.active + 1}` : ''})
                </span>
              </h2>
              <div className="dpis">
                {view.dpi.stages.map((d, i) => (
                  <div key={i} className={`dpi ${i === view.dpi.active ? 'current' : ''}`}>
                    <span className="dot" style={{ background: d.color ?? 'transparent' }} />
                    <span className="value">{d.x === d.y ? d.x : `${d.x} × ${d.y}`}</span>
                    <span className="muted small">n° {i + 1}</span>
                  </div>
                ))}
              </div>
            </section>

            <section className="card">
              <h2>Affectation des boutons</h2>
              <table>
                <tbody>
                  {view.buttons.map((b) => (
                    <tr key={b.label}>
                      <td className="muted">{b.label}</td>
                      <td>{b.binding}</td>
                      <td className="mono muted">{b.raw}</td>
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
        </>
      )}

      {tab === 'tester' && <MouseTester />}

      <footer className="muted small">
        Projet personnel, non affilié à Pulsar Gaming Gears. Protocole Fusion repris de{' '}
        <a href="https://github.com/packerlschupfer/pulsar-mouse-linux">pulsar-mouse-linux</a> (MIT).
      </footer>
    </div>
  )
}
