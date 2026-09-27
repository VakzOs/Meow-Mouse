import { useEffect, useRef, useState } from 'react'
import { RATES, axisMax, fmtHz, type PollPoint } from '../../testerReport'

const H = 170
const M = { left: 46, right: 16, top: 10, bottom: 22 }
const WINDOW_MS = 30_000

/** Fréquence d'envoi en direct (30 dernières secondes), une série : couleur d'accent. */
export default function PollChart({ points, now, source }: { points: PollPoint[]; now: number; source: string }) {
  const [width, setWidth] = useState(700)
  const [hover, setHover] = useState<PollPoint | null>(null)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(300, Math.round(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const from = now - WINDOW_MS
  const shown = points.filter((p) => p.t >= from)
  const top = axisMax(shown.map((p) => p.hz))
  const w = width - M.left - M.right
  const h = H - M.top - M.bottom
  const x = (t: number) => M.left + ((t - from) / WINDOW_MS) * w
  const y = (hz: number) => M.top + (1 - Math.min(hz, top) / top) * h
  // Graduations : les fréquences courantes sous le haut de l'axe (au plus 3, les plus hautes).
  const grid = [0, ...RATES.filter((r) => r <= top).slice(-2)]
  // Trous (souris immobile) : la courbe est coupée au-delà d'1 s sans mesure.
  const segs: PollPoint[][] = []
  for (const p of shown) {
    const cur = segs.at(-1)
    if (cur && p.t - cur.at(-1)!.t < 1000) cur.push(p)
    else segs.push([p])
  }
  const last = shown.at(-1)

  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const t = from + ((e.clientX - r.left) / r.width) * WINDOW_MS
    let best: PollPoint | null = null
    for (const p of shown) if (!best || Math.abs(p.t - t) < Math.abs(best.t - t)) best = p
    setHover(best)
  }

  return (
    <div ref={box} className="chart" style={{ height: H + 12 }}>
      {shown.length === 0 ? (
        <p className="muted small chart-empty">Bouge la souris : la fréquence mesurée ({source}) s'affiche ici, sur les 30 dernières secondes.</p>
      ) : (
        <svg width={width} height={H} role="img" aria-label={`Fréquence d'envoi sur 30 s (${source}) : actuellement ${fmtHz(last?.hz ?? null)}`}>
          {grid.map((g) => (
            <g key={g}>
              <line className="chart-grid" x1={M.left} x2={M.left + w} y1={y(g)} y2={y(g)} />
              <text className="chart-axis" x={M.left - 8} y={y(g) + 4} textAnchor="end">{g === 0 ? '0' : fmtHz(g)}</text>
            </g>
          ))}
          <text className="chart-axis" x={M.left} y={H - 6}>−30 s</text>
          <text className="chart-axis" x={M.left + w} y={H - 6} textAnchor="end">maintenant</text>
          {segs.map((s) => (
            <polyline key={s[0].t} className="chart-line" points={s.map((p) => `${x(p.t).toFixed(1)},${y(p.hz).toFixed(1)}`).join(' ')} />
          ))}
          {last && <circle className="chart-dot" cx={x(last.t)} cy={y(last.hz)} r={4} />}
          {hover && (
            <>
              <line className="chart-cross" x1={x(hover.t)} x2={x(hover.t)} y1={M.top} y2={M.top + h} />
              <circle className="chart-dot" cx={x(hover.t)} cy={y(hover.hz)} r={4} />
            </>
          )}
          <rect x={M.left} y={M.top} width={w} height={h} fill="transparent" onMouseMove={onMove} onMouseLeave={() => setHover(null)} />
        </svg>
      )}
      {hover && (
        <div className="chart-tip" style={{ left: Math.min(width - 110, Math.max(110, x(hover.t))), top: 0 }}>
          <b>{fmtHz(hover.hz)}</b> · gigue ±{Math.round(hover.sd)} µs · il y a {Math.max(0, Math.round((now - hover.t) / 1000))} s
        </div>
      )}
    </div>
  )
}
