import { useEffect, useRef, useState } from 'react'
import { eraseFill } from '../eraseFill'
import { Range, Segmented } from './common'

const ZOOMS = [1, 1.5, 2, 3, 4, 6, 8, 12, 16]
const H = 360

type View = { zoom: number; ox: number; oy: number }
type Mode = 'aim' | 'wand' | 'erase' | 'restore'
type Drag = { x: number; y: number; ox: number; oy: number; ax: number; ay: number; moved: boolean; pan: boolean; paint: boolean; lx: number; ly: number }

const MODES: { value: Mode; label: string }[] = [
  { value: 'aim', label: 'Point de visée' },
  { value: 'wand', label: 'Baguette' },
  { value: 'erase', label: 'Gomme' },
  { value: 'restore', label: 'Restaurer' },
]

const HELP: Record<Mode, string> = {
  aim: 'Le viseur reste au centre : glisse l’image pour placer dessous la zone voulue · clic : amener ce point au centre · molette : zoomer · flèches : ajuster au pixel (Maj : 10 px)',
  wand: 'Clique sur le fond : la zone de couleur proche qui touche le clic est effacée. Commence par une tolérance basse. Clic droit glissé : se déplacer.',
  erase: 'Peins pour effacer à la main. Clic droit glissé : se déplacer.',
  restore: 'Peins pour remettre l’image d’origine (contours effacés par erreur). Clic droit glissé : se déplacer.',
}

/**
 * Choix du point de visée d'une image : le viseur reste au centre du cadre et
 * c'est l'image qu'on déplace dessous (glisser, clic, flèches au pixel), comme
 * elle sera placée à l'écran. Molette ou boutons pour zoomer.
 * Le point est en ‰ de la largeur et de la hauteur de l'image.
 * Retouche du fond : baguette (zone de couleur proche), gomme et pinceau de
 * restauration ; l'image retouchée est dessinée dans un canvas affiché tel quel.
 */
export default function AimPicker({
  src,
  ax,
  ay,
  disabled,
  onPick,
  onSave,
}: {
  src: string
  ax: number
  ay: number
  disabled?: boolean
  onPick: (ax: number, ay: number) => void
  /** Enregistre l'image retouchée (PNG) ; vrai si c'est fait. */
  onSave: (png: Uint8Array) => Promise<boolean>
}) {
  const box = useRef<HTMLDivElement>(null)
  const [cw, setCw] = useState(600)
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null)
  const [view, setView] = useState<View>({ zoom: 1, ox: 0, oy: 0 })
  const drag = useRef<Drag | null>(null)
  const [mode, setMode] = useState<Mode>('aim')
  const [tol, setTol] = useState(6)
  const [everywhere, setEverywhere] = useState(false)
  const [brush, setBrush] = useState(6)
  const [editing, setEditing] = useState(false)
  const [undoCount, setUndoCount] = useState(0)
  const [saving, setSaving] = useState(false)
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null)
  /** Point de visée affiché, suivi en direct pendant un glisser (enregistré au relâchement). */
  const [aim, setAim] = useState({ ax, ay })
  useEffect(() => {
    if (!drag.current) setAim({ ax, ay })
  }, [ax, ay])
  const imgEl = useRef<HTMLImageElement>(null)
  const cv = useRef<HTMLCanvasElement>(null)
  const original = useRef<HTMLCanvasElement | null>(null)
  const history = useRef<ImageData[]>([])

  const resetEdit = () => {
    original.current = null
    history.current = []
    setUndoCount(0)
    setEditing(false)
  }
  useEffect(() => {
    resetEdit()
    setMode('aim')
  }, [src])

  const fit = nat ? Math.min((cw - 24) / nat.w, (H - 24) / nat.h) : 1
  const scale = fit * view.zoom
  const w = nat ? nat.w * scale : 0
  const h = nat ? nat.h * scale : 0
  const edit = mode !== 'aim'
  // Mode visée : l'image est placée pour que le point de visée tombe au centre du cadre.
  const o = edit || !nat ? { ox: view.ox, oy: view.oy } : { ox: cw / 2 - (aim.ax / 1000) * w, oy: H / 2 - (aim.ay / 1000) * h }

  /** Contexte de retouche : au premier usage, copie l'image d'origine dans le canvas. */
  const ctx = (): CanvasRenderingContext2D | null => {
    const c = cv.current
    if (!nat || !c || !imgEl.current) return null
    const g = c.getContext('2d', { willReadFrequently: true })
    if (!g) return null
    if (!original.current) {
      c.width = nat.w
      c.height = nat.h
      g.clearRect(0, 0, nat.w, nat.h)
      g.drawImage(imgEl.current, 0, 0)
      const o = document.createElement('canvas')
      o.width = nat.w
      o.height = nat.h
      o.getContext('2d')!.drawImage(imgEl.current, 0, 0)
      original.current = o
      setEditing(true)
    }
    return g
  }
  const snapshot = (g: CanvasRenderingContext2D) => {
    history.current = [...history.current.slice(-29), g.getImageData(0, 0, nat!.w, nat!.h)]
    setUndoCount(history.current.length)
  }
  const wand = (ix: number, iy: number) => {
    const g = ctx()
    if (!g || !nat) return
    const data = g.getImageData(0, 0, nat.w, nat.h)
    const before = new ImageData(new Uint8ClampedArray(data.data), nat.w, nat.h)
    if (!eraseFill(data.data, nat.w, nat.h, ix, iy, tol, everywhere)) return
    history.current = [...history.current.slice(-29), before]
    setUndoCount(history.current.length)
    g.putImageData(data, 0, 0)
  }
  /** Un coup de pinceau (gomme ou restauration) de (x0, y0) à (x1, y1), en pixels de l'image. */
  const paint = (x0: number, y0: number, x1: number, y1: number) => {
    const g = ctx()
    if (!g) return
    const r = brush / 2
    const dist = Math.hypot(x1 - x0, y1 - y0)
    const steps = Math.max(1, Math.ceil(dist / Math.max(0.5, r / 3)))
    g.save()
    g.beginPath()
    for (let k = 0; k <= steps; k++) {
      const x = x0 + ((x1 - x0) * k) / steps
      const y = y0 + ((y1 - y0) * k) / steps
      g.moveTo(x + r, y)
      g.arc(x, y, r, 0, Math.PI * 2)
    }
    if (mode === 'erase') {
      g.globalCompositeOperation = 'destination-out'
      g.fill()
    } else if (original.current) {
      g.clip()
      g.clearRect(0, 0, nat!.w, nat!.h)
      g.drawImage(original.current, 0, 0)
    }
    g.restore()
  }
  const undo = () => {
    const prev = history.current.pop()
    const g = ctx()
    if (!prev || !g) return
    g.putImageData(prev, 0, 0)
    setUndoCount(history.current.length)
  }
  const save = async () => {
    const c = cv.current
    if (!c || !editing) return
    setSaving(true)
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'))
    const done = blob ? await onSave(new Uint8Array(await blob.arrayBuffer())) : false
    setSaving(false)
    if (done) {
      resetEdit()
      setMode('aim')
    }
  }

  /** Garde l'image dans le cadre : centrée si plus petite, bords collés sinon. */
  const clamp = (v: View, s: number): View => {
    if (!nat) return v
    const cx = (lim: number, size: number, o: number) => (size <= lim ? (lim - size) / 2 : Math.min(0, Math.max(lim - size, o)))
    return { zoom: v.zoom, ox: cx(cw, nat.w * s, v.ox), oy: cx(H, nat.h * s, v.oy) }
  }

  /** Zoom en gardant fixe le point de l'image sous (mx, my). */
  const zoomTo = (zoom: number, mx = cw / 2, my = H / 2) => {
    setView((v) => {
      const s0 = fit * v.zoom
      const s1 = fit * zoom
      return clamp({ zoom, ox: mx - ((mx - v.ox) * s1) / s0, oy: my - ((my - v.oy) * s1) / s0 }, s1)
    })
  }
  const step = (dir: 1 | -1, mx?: number, my?: number) => {
    const i = ZOOMS.findIndex((z) => z >= view.zoom - 1e-6)
    const next = ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, (i < 0 ? 0 : i) + dir))]
    if (next !== view.zoom) zoomTo(next, mx, my)
  }
  /** Passage d'un outil à l'autre : en retouche, on part de la vue de la visée. */
  const pickMode = (m: Mode) => {
    if (m !== 'aim' && mode === 'aim') setView((v) => ({ ...v, ox: o.ox, oy: o.oy }))
    setMode(m)
  }

  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setCw(Math.max(200, Math.round(e.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Recentre quand l'image ou la taille du cadre change.
  useEffect(() => {
    setView((v) => clamp({ ...v, zoom: 1 }, fit))
  }, [nat, cw])

  // Molette : écouteur non passif pour ne pas faire défiler la page.
  const stepRef = useRef(step)
  stepRef.current = step
  useEffect(() => {
    const el = box.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (disabled) return
      e.preventDefault()
      const r = el.getBoundingClientRect()
      stepRef.current(e.deltaY < 0 ? 1 : -1, e.clientX - r.left, e.clientY - r.top) // en visée : toujours autour du centre
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [disabled])

  /** Position de la souris en pixels de l'image. */
  const toImage = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: (e.clientX - r.left - o.ox) / scale, y: (e.clientY - r.top - o.oy) / scale }
  }

  const onDown = (e: React.PointerEvent) => {
    if (disabled || !nat) return
    const pan = e.button === 1 || e.button === 2
    if (!pan && e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const paintNow = !pan && (mode === 'erase' || mode === 'restore')
    const p = toImage(e)
    drag.current = { x: e.clientX, y: e.clientY, ox: view.ox, oy: view.oy, ax: aim.ax, ay: aim.ay, moved: false, pan, paint: paintNow, lx: p.x, ly: p.y }
    if (paintNow) {
      const g = ctx()
      if (!g) return
      snapshot(g)
      paint(p.x, p.y, p.x, p.y)
    }
  }
  const onMove = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect()
    setCursor({ x: e.clientX - r.left, y: e.clientY - r.top })
    const d = drag.current
    if (!d) return
    if (d.paint) {
      const p = toImage(e)
      paint(d.lx, d.ly, p.x, p.y)
      d.lx = p.x
      d.ly = p.y
      return
    }
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    d.moved = true
    if (!edit && nat) {
      // L'image suit la souris : le point sous le viseur change d'autant.
      const k = (v: number) => Math.round(Math.min(1000, Math.max(0, v)))
      setAim({ ax: k(d.ax - (dx / w) * 1000), ay: k(d.ay - (dy / h) * 1000) })
      return
    }
    setView((v) => clamp({ ...v, ox: d.ox + dx, oy: d.oy + dy }, scale))
  }
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    if (!d || !nat) return
    if (!edit && d.moved) {
      onPick(aim.ax, aim.ay)
      return
    }
    if (d.moved || d.pan || d.paint) return
    const p = toImage(e)
    if (mode === 'wand') wand(Math.floor(p.x), Math.floor(p.y))
    else if (mode === 'aim') {
      const k = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000)
      setAim({ ax: k(p.x / nat.w), ay: k(p.y / nat.h) })
      onPick(k(p.x / nat.w), k(p.y / nat.h))
    }
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (disabled || !nat) return
    if (edit && e.ctrlKey && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault()
      undo()
      return
    }
    if (e.key === '+' || e.key === '=') return step(1)
    if (e.key === '-') return step(-1)
    if (edit) return
    const n = e.shiftKey ? 10 : 1 // pixels de l'image
    const ux = Math.max(1, Math.round((1000 / nat.w) * n))
    const uy = Math.max(1, Math.round((1000 / nat.h) * n))
    const c = (v: number) => Math.min(1000, Math.max(0, v))
    const moves: Record<string, [number, number]> = { ArrowLeft: [-ux, 0], ArrowRight: [ux, 0], ArrowUp: [0, -uy], ArrowDown: [0, uy] }
    const m = moves[e.key]
    if (m) {
      e.preventDefault()
      setAim({ ax: c(ax + m[0]), ay: c(ay + m[1]) })
      onPick(c(ax + m[0]), c(ay + m[1]))
    }
  }

  const px = nat ? `${Math.round((aim.ax / 1000) * nat.w)} × ${Math.round((aim.ay / 1000) * nat.h)} px` : ''
  const layer = { left: o.ox, top: o.oy, width: w || undefined, height: h || undefined, imageRendering: scale >= 3 ? 'pixelated' : 'auto' } as const
  const brushing = (mode === 'erase' || mode === 'restore') && cursor && !disabled

  return (
    <div className="aim">
      <div className="aim-bar">
        <Segmented label="Outil" className="inline" options={MODES} value={mode} disabled={disabled || saving} onPick={pickMode} />
        <div className="inline">
          {!edit && <span className="small aim-px">{px}</span>}
          <button className="btn ghost" aria-label="Dézoomer" disabled={disabled || view.zoom <= 1} onClick={() => step(-1)}>
            −
          </button>
          <span className="small aim-zoom">×{view.zoom}</span>
          <button className="btn ghost" aria-label="Zoomer" disabled={disabled || view.zoom >= 16} onClick={() => step(1)}>
            +
          </button>
          <button className="btn" disabled={disabled || view.zoom === 1} onClick={() => zoomTo(1)}>
            Tout voir
          </button>
        </div>
      </div>
      {edit && (
        <div className="aim-bar">
          <div className="inline">
            {mode === 'wand' ? (
              <>
                <span className="small">Tolérance</span>
                <Range value={tol} min={0} max={40} width={160} disabled={disabled} format={(v) => `${v} %`} onCommit={setTol} />
                <label className="small aim-check">
                  <input type="checkbox" checked={everywhere} disabled={disabled} onChange={(e) => setEverywhere(e.target.checked)} />
                  Toute l'image
                </label>
              </>
            ) : (
              <>
                <span className="small">Taille</span>
                <Range value={brush} min={1} max={80} width={160} disabled={disabled} format={(v) => `${v} px`} onCommit={setBrush} />
              </>
            )}
          </div>
          <div className="inline">
            <button className="btn" disabled={disabled || saving || !undoCount} onClick={undo}>
              Annuler
            </button>
            <button className="btn" disabled={disabled || saving || !editing} onClick={resetEdit}>
              Tout rétablir
            </button>
            <button className="btn inv" disabled={disabled || saving || !undoCount} onClick={() => void save()}>
              {saving ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          </div>
        </div>
      )}
      <p className="muted small aim-help">{HELP[mode]}</p>
      <div
        ref={box}
        className={`aim-box ${disabled ? 'off' : ''} ${mode === 'wand' ? 'wand' : ''} ${brushing ? 'brush' : ''}`}
        style={{ height: H }}
        tabIndex={disabled ? -1 : 0}
        role="application"
        aria-label={edit ? 'Retouche de l’image' : 'Point de visée : clic pour placer, flèches pour ajuster'}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerLeave={() => setCursor(null)}
        onPointerCancel={() => (drag.current = null)}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={onKey}
      >
        <img
          ref={imgEl}
          src={src}
          alt=""
          draggable={false}
          onLoad={(e) => {
            const { naturalWidth: nw, naturalHeight: nh } = e.currentTarget
            setNat((p) => (p && p.w === nw && p.h === nh ? p : { w: nw, h: nh }))
          }}
          style={{ ...layer, visibility: nat && !editing ? 'visible' : 'hidden' }}
        />
        <canvas ref={cv} style={{ ...layer, visibility: editing ? 'visible' : 'hidden' }} />
        {nat && mode === 'aim' && <i style={{ left: cw / 2, top: H / 2 }} />}
        {brushing && <b className="aim-brush" style={{ left: cursor.x, top: cursor.y, width: brush * scale, height: brush * scale }} />}
      </div>
    </div>
  )
}
