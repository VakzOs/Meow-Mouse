import { useEffect, useRef, useState } from 'react'
import { eraseFill } from '../eraseFill'
import { Range, Segmented } from './common'

const ZOOMS = [1, 1.5, 2, 3, 4, 6, 8, 12, 16]
const H = 360

type View = { zoom: number; ox: number; oy: number }

type Mode = 'aim' | 'erase'

/**
 * Choix du point de visée d'une image : clic pour placer le point, molette ou
 * boutons pour zoomer, glisser pour se déplacer, flèches pour ajuster au pixel.
 * Le point est en ‰ de la largeur et de la hauteur de l'image.
 * Mode « Gomme magique » : un clic efface la zone de couleur proche (le fond).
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
  const drag = useRef<{ x: number; y: number; ox: number; oy: number; moved: boolean } | null>(null)
  const [mode, setMode] = useState<Mode>('aim')
  const [tol, setTol] = useState(15)
  const [everywhere, setEverywhere] = useState(false)
  const [edited, setEdited] = useState<string | null>(null)
  const [undoCount, setUndoCount] = useState(0)
  const [saving, setSaving] = useState(false)
  const imgEl = useRef<HTMLImageElement>(null)
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const history = useRef<ImageData[]>([])

  const resetEdit = () => {
    canvas.current = null
    history.current = []
    setUndoCount(0)
    setEdited(null)
  }
  useEffect(() => {
    resetEdit()
    setMode('aim')
  }, [src])

  const erase = (ix: number, iy: number) => {
    if (!nat || !imgEl.current) return
    if (!canvas.current) {
      const cv = document.createElement('canvas')
      cv.width = nat.w
      cv.height = nat.h
      cv.getContext('2d', { willReadFrequently: true })!.drawImage(imgEl.current, 0, 0)
      canvas.current = cv
    }
    const ctx = canvas.current.getContext('2d', { willReadFrequently: true })!
    const data = ctx.getImageData(0, 0, nat.w, nat.h)
    const before = new ImageData(new Uint8ClampedArray(data.data), nat.w, nat.h)
    if (!eraseFill(data.data, nat.w, nat.h, ix, iy, tol, everywhere)) return
    history.current = [...history.current.slice(-29), before]
    setUndoCount(history.current.length)
    ctx.putImageData(data, 0, 0)
    setEdited(canvas.current.toDataURL('image/png'))
  }
  const undo = () => {
    const prev = history.current.pop()
    if (!prev || !canvas.current) return
    canvas.current.getContext('2d', { willReadFrequently: true })!.putImageData(prev, 0, 0)
    setUndoCount(history.current.length)
    setEdited(history.current.length ? canvas.current.toDataURL('image/png') : null)
  }
  const save = async () => {
    const cv = canvas.current
    if (!cv || !edited) return
    setSaving(true)
    const blob = await new Promise<Blob | null>((ok) => cv.toBlob(ok, 'image/png'))
    const done = blob ? await onSave(new Uint8Array(await blob.arrayBuffer())) : false
    setSaving(false)
    if (done) {
      resetEdit()
      setMode('aim')
    }
  }

  const fit = nat ? Math.min((cw - 24) / nat.w, (H - 24) / nat.h) : 1
  const scale = fit * view.zoom
  const w = nat ? nat.w * scale : 0
  const h = nat ? nat.h * scale : 0

  /** Garde l'image dans le cadre : centrée si plus petite, bords collés sinon. */
  const clamp = (v: View, s: number): View => {
    if (!nat) return v
    const iw = nat.w * s
    const ih = nat.h * s
    const cx = (lim: number, size: number, o: number) => (size <= lim ? (lim - size) / 2 : Math.min(0, Math.max(lim - size, o)))
    return { zoom: v.zoom, ox: cx(cw, iw, v.ox), oy: cx(H, ih, v.oy) }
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
  /** Zoom centré sur le point de visée (pratique pour l'ajuster). */
  const zoomOnAim = (zoom: number) => {
    if (!nat) return
    const s = fit * zoom
    setView(clamp({ zoom, ox: cw / 2 - (ax / 1000) * nat.w * s, oy: H / 2 - (ay / 1000) * nat.h * s }, s))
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
      stepRef.current(e.deltaY < 0 ? 1 : -1, e.clientX - r.left, e.clientY - r.top)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [disabled])

  const onDown = (e: React.PointerEvent) => {
    if (disabled || e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { x: e.clientX, y: e.clientY, ox: view.ox, oy: view.oy, moved: false }
  }
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    d.moved = true
    setView((v) => clamp({ ...v, ox: d.ox + dx, oy: d.oy + dy }, scale))
  }
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    if (!d || d.moved || !nat) return
    const r = e.currentTarget.getBoundingClientRect()
    if (mode === 'erase') {
      erase(Math.floor((e.clientX - r.left - view.ox) / scale), Math.floor((e.clientY - r.top - view.oy) / scale))
      return
    }
    const k = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000)
    onPick(k((e.clientX - r.left - view.ox) / w), k((e.clientY - r.top - view.oy) / h))
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (disabled || !nat) return
    if (mode === 'erase' && e.ctrlKey && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault()
      undo()
      return
    }
    if (mode === 'erase' && e.key.startsWith('Arrow')) return
    const n = e.shiftKey ? 10 : 1 // pixels de l'image
    const ux = Math.max(1, Math.round((1000 / nat.w) * n))
    const uy = Math.max(1, Math.round((1000 / nat.h) * n))
    const c = (v: number) => Math.min(1000, Math.max(0, v))
    const moves: Record<string, [number, number]> = { ArrowLeft: [-ux, 0], ArrowRight: [ux, 0], ArrowUp: [0, -uy], ArrowDown: [0, uy] }
    const m = moves[e.key]
    if (m) {
      e.preventDefault()
      onPick(c(ax + m[0]), c(ay + m[1]))
    } else if (e.key === '+' || e.key === '=') step(1)
    else if (e.key === '-') step(-1)
  }

  const px = nat ? `${Math.round((ax / 1000) * nat.w)} × ${Math.round((ay / 1000) * nat.h)} px` : ''

  return (
    <div className="aim">
      <div className="aim-bar">
        <Segmented
          label="Outil"
          className="inline"
          options={[
            { value: 'aim' as Mode, label: 'Point de visée' },
            { value: 'erase' as Mode, label: 'Gomme magique' },
          ]}
          value={mode}
          disabled={disabled || saving}
          onPick={setMode}
        />
        <div className="inline">
          <span className="small aim-px">{px}</span>
          <button className="btn ghost" aria-label="Dézoomer" disabled={disabled || view.zoom <= 1} onClick={() => step(-1)}>
            −
          </button>
          <span className="small aim-zoom">×{view.zoom}</span>
          <button className="btn ghost" aria-label="Zoomer" disabled={disabled || view.zoom >= 16} onClick={() => step(1)}>
            +
          </button>
          <button className="btn" disabled={disabled} onClick={() => zoomOnAim(8)}>
            Zoom sur le point
          </button>
          <button className="btn" disabled={disabled || view.zoom === 1} onClick={() => zoomTo(1)}>
            Tout voir
          </button>
        </div>
      </div>
      {mode === 'erase' && (
        <div className="aim-bar">
          <div className="inline">
            <span className="small">Tolérance</span>
            <Range value={tol} min={0} max={60} width={160} disabled={disabled} format={(v) => `${v} %`} onCommit={setTol} />
            <label className="small aim-check">
              <input type="checkbox" checked={everywhere} disabled={disabled} onChange={(e) => setEverywhere(e.target.checked)} />
              Toute l'image
            </label>
          </div>
          <div className="inline">
            <button className="btn" disabled={disabled || saving || !undoCount} onClick={undo}>
              Annuler
            </button>
            <button className="btn" disabled={disabled || saving || !edited} onClick={resetEdit}>
              Tout rétablir
            </button>
            <button className="btn inv" disabled={disabled || saving || !edited} onClick={() => void save()}>
              {saving ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          </div>
        </div>
      )}
      <p className="muted small aim-help">
        {mode === 'erase'
          ? 'Clique sur le fond pour l’effacer : la zone de couleur proche, jusqu’aux contours. Plusieurs clics possibles, Ctrl + Z pour annuler, puis Enregistrer.'
          : 'Clic : placer le point · molette : zoomer · glisser : se déplacer · flèches : ajuster au pixel (Maj : 10 px)'}
      </p>
      <div
        ref={box}
        className={`aim-box ${disabled ? 'off' : ''} ${mode === 'erase' ? 'erase' : ''}`}
        style={{ height: H }}
        tabIndex={disabled ? -1 : 0}
        role="application"
        aria-label="Point de visée : clic pour placer, flèches pour ajuster"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => (drag.current = null)}
        onKeyDown={onKey}
      >
        <img
          ref={imgEl}
          src={edited ?? src}
          alt=""
          draggable={false}
          onLoad={(e) => {
            const { naturalWidth: nw, naturalHeight: nh } = e.currentTarget
            setNat((p) => (p && p.w === nw && p.h === nh ? p : { w: nw, h: nh }))
          }}
          style={{ left: view.ox, top: view.oy, width: w || undefined, height: h || undefined, imageRendering: scale >= 3 ? 'pixelated' : 'auto', visibility: nat ? 'visible' : 'hidden' }}
        />
        {nat && mode === 'aim' && <i style={{ left: view.ox + (ax / 1000) * w, top: view.oy + (ay / 1000) * h }} />}
      </div>
    </div>
  )
}
