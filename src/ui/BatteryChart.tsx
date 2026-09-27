import { useEffect, useRef, useState } from 'react'
import { chargeSpans, segments, type Sample } from '../batteryHistory'
import { Segmented } from './common'

const RANGES = { '24h': 24 * 3600_000, '7d': 7 * 24 * 3600_000 } as const
type Range = keyof typeof RANGES

const H = 180
const M = { left: 38, right: 40, top: 12, bottom: 24 }

const fmtTime = (t: number, withDay: boolean) =>
  new Date(t).toLocaleString('fr-FR', withDay ? { weekday: 'short', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' })

/** Graduations de l'axe du temps : toutes les 6 h sur 24 h, chaque minuit sur 7 jours. */
function ticks(from: number, to: number, range: Range): { t: number; label: string }[] {
  const out: { t: number; label: string }[] = []
  const d = new Date(from)
  d.setMinutes(0, 0, 0)
  if (range === '24h') {
    d.setHours(Math.ceil(d.getHours() / 6) * 6)
    for (let t = d.getTime(); t <= to; t += 6 * 3600_000) out.push({ t, label: `${new Date(t).getHours()} h` })
  } else {
    d.setHours(24)
    for (let t = d.getTime(); t <= to; t += 24 * 3600_000) out.push({ t, label: new Date(t).toLocaleDateString('fr-FR', { weekday: 'short' }) })
  }
  return out
}

/** Historique de la batterie : niveau dans le temps, périodes de charge en bandes. */
export default function BatteryChart({ history, now }: { history: Sample[]; now: number }) {
  const [range, setRange] = useState<Range>('24h')
  const [width, setWidth] = useState(700)
  const [hover, setHover] = useState<Sample | null>(null)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(300, Math.round(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const to = now
  const from = to - RANGES[range]
  const w = width - M.left - M.right
  const h = H - M.top - M.bottom
  const x = (t: number) => M.left + ((t - from) / (to - from)) * w
  const y = (l: number) => M.top + (1 - l / 100) * h
  const segs = segments(history, from, to)
  const spans = chargeSpans(history, from, to)
  const inRange = segs.flat()
  const last = inRange.at(-1)
  const charges = spans.length
  const lowest = inRange.length ? Math.min(...inRange.map((s) => s[1])) : null

  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const t = from + ((e.clientX - r.left) / r.width) * (to - from)
    let best: Sample | null = null
    for (const s of inRange) if (!best || Math.abs(s[0] - t) < Math.abs(best[0] - t)) best = s
    setHover(best)
  }

  const summary = inRange.length
    ? `Niveau entre ${lowest} % et ${Math.max(...inRange.map((s) => s[1]))} %, ${charges} charge${charges > 1 ? 's' : ''}, actuellement ${last![1]} %.`
    : 'Pas de données sur cette période.'

  return (
    <section className="card w-760" style={{ maxWidth: 960 }}>
      <div className="card-head">
        <h2>Historique de la batterie</h2>
        <Segmented label="Période" className="inline" options={[{ value: '24h', label: '24 h' }, { value: '7d', label: '7 jours' }]} value={range} onPick={(v) => { setRange(v); setHover(null) }} />
      </div>
      <div ref={box} className="chart" style={{ height: H }}>
        {inRange.length === 0 ? (
          <p className="muted small chart-empty">
            Pas encore de données sur cette période : l'historique se remplit tant que l'appli tourne avec la souris connectée.
          </p>
        ) : (
          <svg width={width} height={H} role="img" aria-label={`Historique de la batterie. ${summary}`}>
            {spans.map(([a, b]) => (
              <rect key={a} className="chart-charge" x={x(a)} y={M.top} width={Math.max(2, x(b) - x(a))} height={h} />
            ))}
            {[0, 25, 50, 75, 100].map((l) => (
              <line key={l} className="chart-grid" x1={M.left} x2={M.left + w} y1={y(l)} y2={y(l)} />
            ))}
            {[0, 50, 100].map((l) => (
              <text key={l} className="chart-axis" x={M.left - 8} y={y(l) + 4} textAnchor="end">{l} %</text>
            ))}
            {ticks(from, to, range).map((k) => (
              <text key={k.t} className="chart-axis" x={x(k.t)} y={H - 6} textAnchor="middle">{k.label}</text>
            ))}
            {segs.map((s) => {
              const pts = s.map((p) => `${x(p[0]).toFixed(1)},${y(p[1]).toFixed(1)}`)
              const area = `M${x(s[0][0])},${y(0)} L${pts.join(' L')} L${x(s.at(-1)![0])},${y(0)} Z`
              return (
                <g key={s[0][0]}>
                  <path className="chart-area" d={area} />
                  <polyline className="chart-line" points={pts.join(' ')} />
                </g>
              )
            })}
            {last && (
              <>
                <circle className="chart-dot" cx={x(last[0])} cy={y(last[1])} r={4} />
                <text className="chart-label" x={x(last[0]) + 8} y={y(last[1]) + 4}>{last[1]} %</text>
              </>
            )}
            {hover && (
              <>
                <line className="chart-cross" x1={x(hover[0])} x2={x(hover[0])} y1={M.top} y2={M.top + h} />
                <circle className="chart-dot" cx={x(hover[0])} cy={y(hover[1])} r={4} />
              </>
            )}
            <rect x={M.left} y={M.top} width={w} height={h} fill="transparent" onMouseMove={onMove} onMouseLeave={() => setHover(null)} />
          </svg>
        )}
        {hover && (
          <div className="chart-tip" style={{ left: Math.min(width - 100, Math.max(100, x(hover[0]))), top: 0 }}>
            <b>{hover[1]} %</b> · {fmtTime(hover[0], range === '7d')}
            {hover[2] ? ' · en charge' : ''}
          </div>
        )}
      </div>
      <div className="card-foot">
        <span className="muted small">
          {summary} Bandes grises : en charge.
        </span>
      </div>
    </section>
  )
}
