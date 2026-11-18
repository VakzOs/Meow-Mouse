import { useCallback, useEffect, useRef, useState } from 'react'
import { LIMITS } from './fusion/protocol'
import { addWheel, buildReport, emptyWheel, fmtHz, minSpeedCm, statsFromStamps, type PollPoint, type PreciseStats, type WheelStats } from './testerReport'
import { Hint } from './ui/common'
import PollChart from './ui/tester/PollChart'
import TraceZone from './ui/tester/TraceZone'

// MEOW/TEST (testeur de souris) : n'utilise que les événements du navigateur, aucune
// connexion à la souris n'est nécessaire.

const BUTTONS = [
  { id: 0, label: 'Clic gauche' },
  { id: 2, label: 'Clic droit' },
  { id: 1, label: 'Clic molette' },
  { id: 4, label: 'Latéral avant' },
  { id: 3, label: 'Latéral arrière' },
] as const

/**
 * Un appui qui suit le relâchement précédent de moins que ce délai est suspect.
 * Un rebond de contacteur se produit en quelques ms. Un double-clic humain très
 * rapide (deux doigts) peut descendre sous 20 ms : 10 ms sépare les deux.
 */
export const DEFAULT_CHATTER_MS = 10

export interface ButtonStats {
  down: boolean
  presses: number
  /** Appuis arrivés trop vite après le relâchement précédent (double-clic parasite). */
  chatters: number
  /** Plus court intervalle relâchement → appui observé (ms). */
  minGap: number | null
  /** Plus long écart parmi les doubles-clics parasites (durée du rebond, ms). */
  maxChatterGap: number | null
  /** Dernière durée d'appui (ms). */
  lastHold: number | null
  lastUp: number | null
  lastDown: number | null
}

const emptyStats = (): ButtonStats => ({
  down: false, presses: 0, chatters: 0, minGap: null, maxChatterGap: null, lastHold: null, lastUp: null, lastDown: null,
})

/** Met à jour les statistiques d'un bouton (pur, testable). */
export function onPress(s: ButtonStats, t: number, chatterMs: number): ButtonStats {
  const gap = s.lastUp === null ? null : t - s.lastUp
  const chatter = gap !== null && gap < chatterMs
  return {
    ...s,
    down: true,
    presses: s.presses + 1,
    chatters: s.chatters + (chatter ? 1 : 0),
    maxChatterGap: chatter ? Math.max(s.maxChatterGap ?? 0, gap) : s.maxChatterGap,
    minGap: gap === null ? s.minGap : s.minGap === null ? gap : Math.min(s.minGap, gap),
    lastDown: t,
  }
}

export function onRelease(s: ButtonStats, t: number): ButtonStats {
  return { ...s, down: false, lastUp: t, lastHold: s.lastDown === null ? null : t - s.lastDown }
}

/** Estime la fréquence d'envoi à partir des horodatages d'événements (Hz). */
export function estimateRate(timestamps: number[]): number | null {
  if (timestamps.length < 20) return null
  const intervals: number[] = []
  for (let i = 1; i < timestamps.length; i++) {
    const d = timestamps[i] - timestamps[i - 1]
    if (d > 0 && d < 50) intervals.push(d) // ignore les pauses
  }
  if (intervals.length < 10) return null
  intervals.sort((a, b) => a - b)
  const median = intervals[Math.floor(intervals.length / 2)]
  return 1000 / median
}

/** Part des intervalles à ±20 % de la médiane (0 à 1) : régularité de l'envoi. */
export function regularity(timestamps: number[]): number | null {
  const intervals: number[] = []
  for (let i = 1; i < timestamps.length; i++) {
    const d = timestamps[i] - timestamps[i - 1]
    if (d > 0 && d < 50) intervals.push(d)
  }
  if (intervals.length < 20) return null
  const median = [...intervals].sort((a, b) => a - b)[Math.floor(intervals.length / 2)]
  return intervals.filter((d) => Math.abs(d - median) <= median * 0.2).length / intervals.length
}

/** DPI réel : comptes du capteur sur une distance connue (cm). */
export function measuredDpi(dx: number, dy: number, cm: number): number {
  return Math.hypot(dx, dy) / (cm / 2.54)
}

/** Conseil de debounce d'après les clics observés, ou null s'il n'y a pas assez de clics. */
export function adviseDebounce(all: ButtonStats[], current: number | null): string | null {
  const presses = all.reduce((n, s) => n + s.presses, 0)
  const chatters = all.reduce((n, s) => n + s.chatters, 0)
  if (chatters) {
    const worst = Math.max(...all.map((s) => s.maxChatterGap ?? 0))
    const advice = Math.min(LIMITS.debounce.max, Math.ceil(worst) + 2)
    const already = current !== null && current >= advice
    return `Rebonds jusqu'à ${Math.round(worst)} ms : règle le debounce à ${advice} ms${advice < LIMITS.debounce.max ? ' ou plus' : ''} (Performance → Capteur).` +
      (already ? ` Il est déjà à ${current} ms : le contacteur est peut-être usé.` : '')
  }
  if (presses < 50) return null
  if (current !== null && current > 0)
    return `Aucun rebond sur ${presses} clics : tu peux essayer ${current - 1} ms (actuel ${current} ms) pour des clics plus réactifs, puis refaire le test.`
  return `Aucun rebond sur ${presses} clics.`
}

/** Mesure du DPI réel : clic maintenu le long d'une règle, en mouvement brut (pointer lock). */
function DpiMeter({ expected, onResults }: { expected: number | null; onResults: (r: number[]) => void }) {
  const [cm, setCm] = useState(10)
  const [phase, setPhase] = useState<'idle' | 'ready' | 'moving'>('idle')
  const [raw, setRaw] = useState(true)
  const [live, setLive] = useState(0)
  const [results, setResults] = useState<number[]>([])
  const box = useRef<HTMLDivElement>(null)
  const acc = useRef({ dx: 0, dy: 0, down: false })
  const cmRef = useRef(cm)
  cmRef.current = cm

  const start = async () => {
    const el = box.current as (HTMLDivElement & { requestPointerLock(o?: { unadjustedMovement?: boolean }): Promise<void> | void }) | null
    if (!el) return
    acc.current = { dx: 0, dy: 0, down: false }
    setLive(0)
    try {
      // Mouvement brut : sans la vitesse ni l'accélération du pointeur Windows.
      await el.requestPointerLock({ unadjustedMovement: true })
      setRaw(true)
    } catch {
      try {
        await el.requestPointerLock()
        setRaw(false)
      } catch {
        return
      }
    }
    setPhase('ready')
  }

  useEffect(() => {
    const locked = () => document.pointerLockElement === box.current
    const onLock = () => {
      if (!locked()) {
        acc.current.down = false
        setPhase('idle')
      }
    }
    const down = (e: MouseEvent) => {
      if (!locked() || e.button !== 0) return
      acc.current = { dx: 0, dy: 0, down: true }
      setLive(0)
      setPhase('moving')
    }
    const move = (e: MouseEvent) => {
      if (!locked() || !acc.current.down) return
      acc.current.dx += e.movementX
      acc.current.dy += e.movementY
      setLive(Math.round(Math.hypot(acc.current.dx, acc.current.dy)))
    }
    const up = (e: MouseEvent) => {
      if (!locked() || e.button !== 0 || !acc.current.down) return
      acc.current.down = false
      const dpi = measuredDpi(acc.current.dx, acc.current.dy, cmRef.current)
      if (Math.hypot(acc.current.dx, acc.current.dy) > 50) setResults((r) => [...r, dpi].slice(-5))
      document.exitPointerLock()
    }
    document.addEventListener('pointerlockchange', onLock)
    document.addEventListener('mousedown', down)
    document.addEventListener('mousemove', move)
    document.addEventListener('mouseup', up)
    return () => {
      document.removeEventListener('pointerlockchange', onLock)
      document.removeEventListener('mousedown', down)
      document.removeEventListener('mousemove', move)
      document.removeEventListener('mouseup', up)
    }
  }, [])

  useEffect(() => onResults(results), [results])
  const last = results.at(-1) ?? null
  const avg = results.length ? results.reduce((a, b) => a + b, 0) / results.length : null
  const fmt = (v: number) => Math.round(v).toLocaleString('fr-FR')
  const gap = avg !== null && expected ? ((avg - expected) / expected) * 100 : null

  return (
    <section className="card" style={{ maxWidth: 1000 }}>
      <div className="card-head">
        <h2>DPI réel</h2>
        <span className="small muted">Vérifie que le capteur donne bien le DPI réglé</span>
      </div>
      <div ref={box} className={`dpi-meter ${phase !== 'idle' ? 'active' : ''}`}>
        {phase === 'idle' ? (
          <div className="inline" style={{ flexWrap: 'wrap', gap: 12 }}>
            <label className="small">
              Distance{' '}
              <input className="input num" style={{ width: 64, height: 32 }} type="number" min={2} max={50} value={cm} onChange={(e) => setCm(Math.max(2, Math.min(50, e.target.valueAsNumber || 10)))} /> cm
            </label>
            <button className="btn inv" onClick={start}>
              Mesurer
            </button>
            <span className="muted small">Pose une règle sur le tapis, puis clique sur « Mesurer ».</span>
          </div>
        ) : phase === 'ready' ? (
          <p>
            Place la souris au début de la règle, <b>maintiens le clic gauche</b>, glisse-la de <b>{cm} cm</b> en ligne droite, puis relâche.
            <span className="muted small" style={{ display: 'block' }}>Échap pour annuler.</span>
          </p>
        ) : (
          <p>
            <span className="big">{live.toLocaleString('fr-FR')}</span> <span className="muted">comptes… relâche à {cm} cm</span>
          </p>
        )}
      </div>
      {last !== null && (
        <div className="test-rate" style={{ padding: '0 20px 20px' }}>
          <div>
            <div className="muted small">Dernière mesure</div>
            <div className="big">{fmt(last)} DPI</div>
          </div>
          {results.length > 1 && (
            <div>
              <div className="muted small">Moyenne ({results.length} essais)</div>
              <div className="big">{fmt(avg!)} DPI</div>
            </div>
          )}
          {expected && gap !== null && (
            <div>
              <div className="muted small">Réglé sur la souris</div>
              <div className="big">
                {fmt(expected)} <span className="muted small">({gap > 0 ? '+' : ''}{gap.toFixed(1).replace('.', ',')} %)</span>
              </div>
            </div>
          )}
          <p className="muted small">
            Un écart de 2 à 3 % est courant (règle, trajectoire pas tout à fait droite). Fais 3 essais pour une moyenne fiable.
            {!raw && " Mouvement non brut : laisse la vitesse du pointeur Windows au milieu (10/20) et désactive « Améliorer la précision du pointeur »."}
          </p>
        </div>
      )}
    </section>
  )
}

export interface TesterMouse {
  model: string
  pollingHz: number | null
  dpi: number | null
  debounceMs: number | null
}

function download(name: string, text: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  a.download = name
  a.click()
  URL.revokeObjectURL(a.href)
}

export default function MouseTester({ mouse = null }: { mouse?: TesterMouse | null }) {
  const dpi = mouse?.dpi ?? null
  const debounce = mouse?.debounceMs ?? null
  const [stats, setStats] = useState<Record<number, ButtonStats>>(() =>
    Object.fromEntries(BUTTONS.map((b) => [b.id, emptyStats()])),
  )
  const [wheel, setWheel] = useState<WheelStats>(emptyWheel)
  const [side, setSide] = useState({ left: 0, right: 0 })
  const [chatterMs, setChatterMs] = useState(DEFAULT_CHATTER_MS)
  const [rate, setRate] = useState<{ hz: number | null; peak: number | null; regular: number | null }>({ hz: null, peak: null, regular: null })
  /** Fréquence mesurée (graphique) : 30 s de points. */
  const [polls, setPolls] = useState<PollPoint[]>([])
  /**
   * Mesure précise : souris capturée en mouvement brut (pointer lock), comme dans
   * un jeu. La fenêtre au premier plan reçoit chaque rapport (Windows 11 limite à
   * ~125 Hz les programmes en arrière-plan, et le navigateur regroupe sinon).
   */
  const [precise, setPrecise] = useState<{ running: boolean; left: number; live: PreciseStats | null; final: (PreciseStats & { peak: number }) | null }>({
    running: false, left: 0, live: null, final: null,
  })
  const preciseAll = useRef<number[]>([])
  const preciseWin = useRef<number[]>([])
  const precisePeak = useRef(0)
  const preciseRunning = useRef(false)
  const [dpiTrials, setDpiTrials] = useState<number[]>([])
  const [now, setNow] = useState(() => Date.now())
  const zone = useRef<HTMLDivElement>(null)
  const stamps = useRef<number[]>([])
  const chatterRef = useRef(chatterMs)
  chatterRef.current = chatterMs

  const reset = useCallback(() => {
    setStats(Object.fromEntries(BUTTONS.map((b) => [b.id, emptyStats()])))
    setWheel(emptyWheel())
    setSide({ left: 0, right: 0 })
    setRate({ hz: null, peak: null, regular: null })
    setPolls([])
    setPrecise({ running: false, left: 0, live: null, final: null })
    stamps.current = []
  }, [])

  const PRECISE_MS = 5000
  const startPrecise = async () => {
    const el = zone.current as (HTMLDivElement & { requestPointerLock(o?: { unadjustedMovement?: boolean }): Promise<void> | void }) | null
    if (!el) return
    try {
      await el.requestPointerLock({ unadjustedMovement: true })
    } catch {
      try {
        await el.requestPointerLock()
      } catch {
        return
      }
    }
    preciseAll.current = []
    preciseWin.current = []
    precisePeak.current = 0
    preciseRunning.current = true
    setPrecise({ running: true, left: PRECISE_MS, live: null, final: null })
  }

  // Pendant la mesure précise : chaque rapport, fenêtres de 250 ms pour le graphique, arrêt au bout de 5 s.
  useEffect(() => {
    const el = zone.current
    if (!el) return
    const onRaw = (e: PointerEvent) => {
      if (!preciseRunning.current) return
      const list = e.getCoalescedEvents?.() ?? []
      for (const ev of list.length ? list : [e]) {
        preciseAll.current.push(ev.timeStamp)
        preciseWin.current.push(ev.timeStamp)
      }
    }
    const type = 'onpointerrawupdate' in window ? 'pointerrawupdate' : 'pointermove'
    const finish = () => {
      if (!preciseRunning.current) return
      preciseRunning.current = false
      const s = statsFromStamps(preciseAll.current)
      setPrecise({ running: false, left: 0, live: null, final: s ? { ...s, peak: Math.max(precisePeak.current, s.hz) } : null })
    }
    const onLock = () => {
      if (document.pointerLockElement !== el) finish()
    }
    let started = 0
    const tick = setInterval(() => {
      if (!preciseRunning.current) return
      if (!started) started = performance.now()
      const s = statsFromStamps(preciseWin.current)
      preciseWin.current = []
      if (s) {
        precisePeak.current = Math.max(precisePeak.current, s.hz)
        const t = Date.now()
        setPolls((p) => [...p.filter((x) => x.t > t - 30_000), { t, hz: s.hz, sd: s.sd }])
      }
      const left = PRECISE_MS - (performance.now() - started)
      setPrecise((p) => ({ ...p, left: Math.max(0, left), live: s ?? p.live }))
      if (left <= 0) {
        started = 0
        document.exitPointerLock()
      }
    }, 250)
    document.addEventListener(type, onRaw as EventListener)
    document.addEventListener('pointerlockchange', onLock)
    return () => {
      clearInterval(tick)
      document.removeEventListener(type, onRaw as EventListener)
      document.removeEventListener('pointerlockchange', onLock)
    }
  }, [])

  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(clock)
  }, [])

  useEffect(() => {
    const el = zone.current
    if (!el) return
    const down = (e: MouseEvent) => {
      e.preventDefault() // empêche « précédent/suivant » et le menu contextuel
      const t = e.timeStamp
      setStats((s) => (e.button in s ? { ...s, [e.button]: onPress(s[e.button], t, chatterRef.current) } : s))
    }
    const up = (e: MouseEvent) => {
      e.preventDefault()
      const t = e.timeStamp
      setStats((s) => (e.button in s ? { ...s, [e.button]: onRelease(s[e.button], t) } : s))
    }
    const block = (e: Event) => e.preventDefault()
    const wheelEv = (e: WheelEvent) => {
      e.preventDefault()
      const t = e.timeStamp
      if (e.deltaY) setWheel((w) => addWheel(w, t, e.deltaY > 0 ? 1 : -1))
      if (e.deltaX) setSide((w) => ({ left: w.left + (e.deltaX < 0 ? 1 : 0), right: w.right + (e.deltaX > 0 ? 1 : 0) }))
    }
    // pointerrawupdate (Chrome) arrive à la fréquence réelle de la souris ;
    // à défaut, les événements « coalescés » de pointermove.
    const raw = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return
      const events = e.getCoalescedEvents?.() ?? []
      const list = events.length ? events : [e]
      for (const ev of list) stamps.current.push(ev.timeStamp)
      if (stamps.current.length > 400) stamps.current.splice(0, stamps.current.length - 400)
    }
    const hasRaw = 'onpointerrawupdate' in window
    const moveType = hasRaw ? 'pointerrawupdate' : 'pointermove'
    el.addEventListener('mousedown', down)
    el.addEventListener('mouseup', up)
    el.addEventListener('contextmenu', block)
    el.addEventListener('auxclick', block)
    el.addEventListener('wheel', wheelEv, { passive: false })
    el.addEventListener(moveType, raw as EventListener)
    const timer = setInterval(() => {
      const recent = stamps.current.filter((t) => performance.now() - t < 500)
      const hz = estimateRate(recent)
      setRate((r) => ({ hz, peak: hz && (!r.peak || hz > r.peak) ? hz : r.peak, regular: hz ? regularity(recent) : r.regular }))
      // Hors mesure précise, le graphique suit la mesure du navigateur.
      if (hz && !preciseRunning.current) {
        const t = Date.now()
        setPolls((p) => [...p.filter((x) => x.t > t - 30_000), { t, hz, sd: 0 }])
      }
    }, 250)
    return () => {
      el.removeEventListener('mousedown', down)
      el.removeEventListener('mouseup', up)
      el.removeEventListener('contextmenu', block)
      el.removeEventListener('auxclick', block)
      el.removeEventListener('wheel', wheelEv)
      el.removeEventListener(moveType, raw as EventListener)
      clearInterval(timer)
    }
  }, [])

  const advice = adviseDebounce(Object.values(stats), debounce !== null && debounce >= 0 ? debounce : null)
  // Mesure précise : en cours (dernière fenêtre de 250 ms) ou dernier résultat.
  const shown = precise.running ? precise.live : precise.final

  const exportReport = () => {
    const text = buildReport({
      date: new Date(),
      app: `meow-mouse ${__APP_VERSION__}`,
      mouse,
      windows: precise.final ? { hz: precise.final.hz, peak: precise.final.peak, sd: precise.final.sd, regular: precise.final.regular } : null,
      browser: rate,
      buttons: BUTTONS.map((b) => ({ label: b.label, presses: stats[b.id].presses, chatters: stats[b.id].chatters, minGap: stats[b.id].minGap })),
      wheel,
      dpiTrials,
      advice,
    })
    download(`test-vak-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.txt`, text)
  }

  return (
    <div className="stack" style={{ maxWidth: 1000 }}>
    <section className="card">
      <div className="card-head" style={{ borderBottom: 'none' }}>
        <h2>Zone de test</h2>
        <span className="small muted">Clique, fais tourner la molette et bouge la souris ici</span>
      </div>

      <div ref={zone} className="test-zone" tabIndex={0}>
        <div className="test-buttons">
          {BUTTONS.map((b) => {
            const s = stats[b.id]
            return (
              <div key={b.id} className={`test-btn ${s.down ? 'down' : ''} ${s.chatters ? 'warn' : ''}`}>
                <div className="name">{b.label}</div>
                <div className="count">{s.presses}</div>
                <div className="muted small">
                  {s.lastHold !== null ? `appui ${Math.round(s.lastHold)} ms` : 'appuie ici'}
                  {s.minGap !== null && ` · écart min ${Math.round(s.minGap)} ms`}
                </div>
                {s.chatters > 0 && (
                  <div className="chatter">
                    {s.chatters} double-clic{s.chatters > 1 ? 's' : ''} parasite{s.chatters > 1 ? 's' : ''}
                  </div>
                )}
              </div>
            )
          })}
          <div className={`test-btn ${wheel.reversals ? 'warn' : ''}`}>
            <div className="name">Molette</div>
            <div className="count">
              ↑ {wheel.up} · ↓ {wheel.down}
            </div>
            <div className="muted small">
              {side.left + side.right > 0
                ? `← ${side.left} · → ${side.right}`
                : wheel.up + wheel.down > 0
                  ? 'crans détectés'
                  : 'fais tourner la molette'}
            </div>
            {wheel.reversals > 0 && (
              <div className="chatter">
                {wheel.reversals} cran{wheel.reversals > 1 ? 's' : ''} à contresens
              </div>
            )}
          </div>
        </div>

        <div className="test-rate">
          <button className="btn inv tall" disabled={precise.running} onClick={startPrecise} style={{ minWidth: 190 }}>
            {precise.running ? `Bouge la souris… ${Math.ceil(precise.left / 1000)} s` : precise.final ? 'Refaire la mesure précise' : 'Mesure précise (5 s)'}
          </button>
          <div>
            <div className="muted small">
              Mesure précise
              <Hint text="La souris est capturée 5 s en mouvement brut, comme dans un jeu : chaque rapport est compté, jusqu'à 8000 Hz. La fréquence vient de l'intervalle médian entre deux rapports. Bouge-la vite et en rond pendant la mesure ; Échap l'arrête." />
            </div>
            <div className="big">{fmtHz(shown?.hz ?? null)}</div>
          </div>
          <div>
            <div className="muted small">Maximum</div>
            <div className="big">{fmtHz(precise.final?.peak ?? null)}</div>
          </div>
          <div>
            <div className="muted small">
              Gigue
              <Hint text="Écart type entre deux rapports. Faible = liaison stable ; élevé = interférences, dongle trop loin ou port USB saturé. Précision limitée à environ 0,1 ms par le navigateur." />
            </div>
            <div className="big">{shown ? `±${Math.round(shown.sd)} µs` : '—'}</div>
          </div>
          <div>
            <div className="muted small">
              Navigateur
              <Hint text="Mesure sans capture : Windows et le navigateur regroupent les mouvements, elle plafonne souvent vers 1000 Hz. Sert de repère." />
            </div>
            <div className="big">{fmtHz(rate.hz)}</div>
          </div>
          <div>
            <div className="muted small">
              Régularité
              <Hint text="Au-dessus de 90 %, la liaison est stable ; plus bas, rapproche le dongle de la souris (rallonge USB) ou baisse le polling rate." />
            </div>
            <div className="big">{(shown?.regular ?? rate.regular) == null ? '—' : `${Math.round((shown?.regular ?? rate.regular)! * 100)} %`}</div>
          </div>
        </div>
      </div>

      {mouse?.pollingHz && mouse.dpi && mouse.pollingHz >= 2000 && (
        <div className="tester-advice">
          À {fmtHz(mouse.pollingHz)} et {mouse.dpi} DPI, la souris n'envoie un rapport que s'il y a du mouvement : pour la mesure précise, bouge-la
          à plus de {Math.ceil(minSpeedCm(mouse.pollingHz, mouse.dpi))} cm/s en continu (grands cercles rapides), ou monte le DPI le temps du test.
          {!crossOriginIsolated && ' Horodatages précis à 0,1 ms seulement dans la page web : la gigue y est approximative.'}
        </div>
      )}
      {advice && <div className="tester-advice">{advice}</div>}

      <div className="card-foot">
        <label className="muted small" style={{ flex: 1, minWidth: 260, lineHeight: 1.6 }}>
          Double-clic parasite si l'écart relâchement → appui est inférieur à{' '}
          <input
            className="input num"
            style={{ width: 64, height: 28 }}
            type="number"
            min={2}
            max={100}
            value={chatterMs}
            onChange={(e) => setChatterMs(Math.max(2, Math.min(100, e.target.valueAsNumber || DEFAULT_CHATTER_MS)))}
          />{' '}
          ms. Un rebond de contacteur dure quelques ms ; un double-clic volontaire, même à deux doigts,
          reste en général au-dessus de 10 ms. « Écart min » montre ton plus rapide.
        </label>
        <div className="inline">
          <button className="btn" onClick={reset}>
            Remettre à zéro
          </button>
          <button className="btn inv" onClick={exportReport}>
            Exporter le rapport
          </button>
        </div>
      </div>
    </section>
    <section className="card" style={{ maxWidth: 1000 }}>
      <div className="card-head">
        <h2>Fréquence en direct</h2>
        <span className="small muted">Navigateur ; mesure précise pendant la capture</span>
      </div>
      <PollChart points={polls} now={now} source="navigateur, puis mesure précise" />
    </section>
    <TraceZone />
    <DpiMeter expected={dpi} onResults={setDpiTrials} />
    </div>
  )
}
