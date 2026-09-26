import { useCallback, useEffect, useRef, useState } from 'react'

// Testeur de souris : n'utilise que les événements du navigateur, aucune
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
  /** Dernière durée d'appui (ms). */
  lastHold: number | null
  lastUp: number | null
  lastDown: number | null
}

const emptyStats = (): ButtonStats => ({
  down: false, presses: 0, chatters: 0, minGap: null, lastHold: null, lastUp: null, lastDown: null,
})

/** Met à jour les statistiques d'un bouton (pur, testable). */
export function onPress(s: ButtonStats, t: number, chatterMs: number): ButtonStats {
  const gap = s.lastUp === null ? null : t - s.lastUp
  return {
    ...s,
    down: true,
    presses: s.presses + 1,
    chatters: s.chatters + (gap !== null && gap < chatterMs ? 1 : 0),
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

export default function MouseTester() {
  const [stats, setStats] = useState<Record<number, ButtonStats>>(() =>
    Object.fromEntries(BUTTONS.map((b) => [b.id, emptyStats()])),
  )
  const [wheel, setWheel] = useState({ up: 0, down: 0, left: 0, right: 0 })
  const [chatterMs, setChatterMs] = useState(DEFAULT_CHATTER_MS)
  const [rate, setRate] = useState<{ hz: number | null; peak: number | null }>({ hz: null, peak: null })
  const zone = useRef<HTMLDivElement>(null)
  const stamps = useRef<number[]>([])
  const chatterRef = useRef(chatterMs)
  chatterRef.current = chatterMs

  const reset = useCallback(() => {
    setStats(Object.fromEntries(BUTTONS.map((b) => [b.id, emptyStats()])))
    setWheel({ up: 0, down: 0, left: 0, right: 0 })
    setRate({ hz: null, peak: null })
    stamps.current = []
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
      setWheel((w) => ({
        up: w.up + (e.deltaY < 0 ? 1 : 0),
        down: w.down + (e.deltaY > 0 ? 1 : 0),
        left: w.left + (e.deltaX < 0 ? 1 : 0),
        right: w.right + (e.deltaX > 0 ? 1 : 0),
      }))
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
      setRate((r) => ({ hz, peak: hz && (!r.peak || hz > r.peak) ? hz : r.peak }))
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

  const fmtHz = (hz: number | null) => (hz === null ? '—' : hz >= 1000 ? `${(hz / 1000).toFixed(hz >= 1950 ? 0 : 1)} kHz` : `${Math.round(hz)} Hz`)

  return (
    <section className="card" style={{ maxWidth: 1000 }}>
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
                    ⚠ {s.chatters} double-clic{s.chatters > 1 ? 's' : ''} parasite{s.chatters > 1 ? 's' : ''}
                  </div>
                )}
              </div>
            )
          })}
          <div className="test-btn">
            <div className="name">Molette</div>
            <div className="count">
              ↑ {wheel.up} · ↓ {wheel.down}
            </div>
            <div className="muted small">
              {wheel.left + wheel.right > 0
                ? `← ${wheel.left} · → ${wheel.right}`
                : wheel.up + wheel.down > 0
                  ? 'crans détectés'
                  : 'fais tourner la molette'}
            </div>
          </div>
        </div>

        <div className="test-rate">
          <div>
            <div className="muted small">Fréquence mesurée</div>
            <div className="big">{fmtHz(rate.hz)}</div>
          </div>
          <div>
            <div className="muted small">Maximum</div>
            <div className="big">{fmtHz(rate.peak)}</div>
          </div>
          <p className="muted small">
            Bouge la souris vite et en rond dans cette zone. La mesure dépend du navigateur et de l'écran :
            au-delà de 1000 Hz, Chrome peut plafonner, c'est normal.
          </p>
        </div>
      </div>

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
        <button className="btn" onClick={reset}>
          Remettre à zéro
        </button>
      </div>
    </section>
  )
}
