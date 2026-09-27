import { useEffect, useRef, useState } from 'react'

/**
 * Zone de tracé : dessine chaque rapport de la souris (événements « bruts »
 * du navigateur) pour voir le lissage, l'angle snapping ou un capteur qui tremble.
 */
export default function TraceZone() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [dots, setDots] = useState(true)
  const [count, setCount] = useState(0)
  const dotsRef = useRef(dots)
  dotsRef.current = dots

  const clear = () => {
    const c = canvas.current
    c?.getContext('2d')?.clearRect(0, 0, c.width, c.height)
    setCount(0)
  }

  useEffect(() => {
    const c = canvas.current
    if (!c) return
    const ctx = c.getContext('2d')!
    const resize = () => {
      const r = c.getBoundingClientRect()
      c.width = Math.round(r.width * devicePixelRatio)
      c.height = Math.round(r.height * devicePixelRatio)
    }
    resize()
    let drawing = false
    let last: { x: number; y: number } | null = null
    let n = 0
    const color = () => getComputedStyle(c).getPropertyValue('--trace').trim() || '#2f5bd3'
    const point = (e: PointerEvent) => {
      const r = c.getBoundingClientRect()
      return { x: (e.clientX - r.left) * devicePixelRatio, y: (e.clientY - r.top) * devicePixelRatio }
    }
    const down = (e: PointerEvent) => {
      if (e.button !== 0) return
      drawing = true
      last = point(e)
      n = 0
      c.setPointerCapture(e.pointerId)
    }
    const move = (e: PointerEvent) => {
      if (!drawing) return
      const list = e.getCoalescedEvents?.() ?? []
      ctx.strokeStyle = ctx.fillStyle = color()
      ctx.lineWidth = 1.5 * devicePixelRatio
      ctx.lineCap = 'round'
      for (const ev of list.length ? list : [e]) {
        const p = point(ev)
        if (last) {
          ctx.beginPath()
          ctx.moveTo(last.x, last.y)
          ctx.lineTo(p.x, p.y)
          ctx.stroke()
        }
        if (dotsRef.current) ctx.fillRect(p.x - devicePixelRatio, p.y - devicePixelRatio, 2 * devicePixelRatio, 2 * devicePixelRatio)
        last = p
        n++
      }
      setCount(n)
    }
    const up = () => {
      drawing = false
      last = null
    }
    // Chrome : « pointerrawupdate » arrive à chaque rapport de la souris ; sinon pointermove + événements regroupés.
    const moveType = 'onpointerrawupdate' in window ? 'pointerrawupdate' : 'pointermove'
    c.addEventListener('pointerdown', down)
    c.addEventListener(moveType, move as EventListener)
    c.addEventListener('pointerup', up)
    c.addEventListener('pointercancel', up)
    window.addEventListener('resize', resize)
    return () => {
      c.removeEventListener('pointerdown', down)
      c.removeEventListener(moveType, move as EventListener)
      c.removeEventListener('pointerup', up)
      c.removeEventListener('pointercancel', up)
      window.removeEventListener('resize', resize)
    }
  }, [])

  return (
    <section className="card" style={{ maxWidth: 1000 }}>
      <div className="card-head">
        <h2>Tracé</h2>
        <div className="inline">
          <label className="small inline" style={{ gap: 6 }}>
            <input type="checkbox" checked={dots} onChange={(e) => setDots(e.target.checked)} />
            Afficher chaque rapport
          </label>
          <button className="btn" onClick={clear}>Effacer</button>
        </div>
      </div>
      <canvas ref={canvas} className="trace-zone" aria-label="Zone de tracé : maintiens le clic gauche et dessine" />
      <div className="card-foot">
        <span className="muted small">
          Maintiens le clic gauche et dessine : des diagonales qui se redressent = angle snapping ; des dents ou des points qui tremblent à l'arrêt = capteur
          instable ou ripple ; des points très espacés = fréquence basse.
          {count > 0 && ` Dernier tracé : ${count} rapports.`}
        </span>
      </div>
    </section>
  )
}
