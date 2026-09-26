import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** Icônes du design (tracés 24×24). */
export const ICONS = {
  perf: 'M4 18h16M7 18V9M12 18V5M17 18v-6',
  btns: 'M12 3a5 5 0 0 1 5 5v8a5 5 0 0 1-10 0V8a5 5 0 0 1 5-5zM12 7v3',
  led: 'M12 8a4 4 0 1 1 0 8a4 4 0 1 1 0-8zM12 2v3M12 19v3M2 12h3M19 12h3',
  power: 'M3 8h15v8H3zM21 11v2',
  macros: 'M4 7h16M4 12h10M4 17h7M17 14l4 3-4 3',
  log: 'M5 4h14v16H5zM9 9h6M9 13h6',
  tester: 'M3 12h4l3-7 4 14 3-7h4',
  scripts: 'M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14',
  games: 'M6 9h12a4 4 0 0 1 4 4v1a3 3 0 0 1-5.2 2L15 14H9l-1.8 2A3 3 0 0 1 2 14v-1a4 4 0 0 1 4-4zM7 11v3M5.5 12.5h3M16 12h.01M18 13.5h.01',
  sun: 'M12 8a4 4 0 1 1 0 8a4 4 0 1 1 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
} as const

export function Icon({ d, size = 16 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

export function CloseIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      <path d="M2 2l8 8M10 2l-8 8" />
    </svg>
  )
}

export function LockIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  )
}

export function Select({ value, onChange, disabled, children, id, minWidth, label }: {
  value: string | number
  onChange: (v: string) => void
  disabled?: boolean
  children: ReactNode
  id?: string
  minWidth?: number
  label?: string
}) {
  return (
    <div className="select">
      <select id={id} value={value} disabled={disabled} aria-label={label} style={minWidth ? { minWidth } : undefined} onChange={(e) => onChange(e.target.value)}>
        {children}
      </select>
      <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d="M2 4l4 4 4-4" />
      </svg>
    </div>
  )
}

export function Segmented<T extends string | number>({ options, value, onPick, disabled, className = '', label }: {
  options: { value: T; label: ReactNode }[]
  value: T | null
  onPick: (v: T) => void
  disabled?: boolean
  className?: string
  label?: string
}) {
  // Choix affiché tout de suite (l'écriture sur la souris prend un instant) ;
  // revient à la valeur réelle si elle ne change pas.
  const [pending, setPending] = useState<T | null>(null)
  useEffect(() => setPending(null), [value])
  useEffect(() => {
    if (pending === null) return
    const t = setTimeout(() => setPending(null), 4000)
    return () => clearTimeout(t)
  }, [pending])
  const shown = pending ?? value

  // Fond du bouton choisi qui glisse d'une option à l'autre.
  const box = useRef<HTMLDivElement>(null)
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null)
  const [animate, setAnimate] = useState(false)
  useLayoutEffect(() => {
    const measure = () => {
      const i = options.findIndex((o) => o.value === shown)
      const el = box.current?.querySelectorAll<HTMLButtonElement>(':scope > button')[i]
      setThumb(el ? { x: el.offsetLeft, w: el.offsetWidth } : null)
    }
    measure()
    const ro = new ResizeObserver(measure)
    if (box.current) ro.observe(box.current)
    return () => ro.disconnect()
  }, [shown, options])
  useEffect(() => {
    const t = requestAnimationFrame(() => setAnimate(true)) // pas d'animation au premier affichage
    return () => cancelAnimationFrame(t)
  }, [])

  return (
    <div ref={box} role="group" aria-label={label} className={`seg ${className}`} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {thumb && <span className={`seg-thumb ${animate ? 'anim' : ''}`} style={{ transform: `translateX(${thumb.x}px)`, width: thumb.w }} aria-hidden="true" />}
      {options.map((o) => (
        <button
          key={String(o.value)}
          aria-pressed={o.value === shown}
          disabled={disabled}
          onClick={() => {
            if (o.value === shown) return
            setPending(o.value)
            onPick(o.value)
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Curseur qui n'écrit qu'au relâchement (une seule écriture radio). */
export function Range({ value, min, max, format, disabled, onCommit, width = 150, id }: {
  value: number
  min: number
  max: number
  format: (v: number) => string
  disabled?: boolean
  onCommit: (v: number) => void
  width?: number
  id?: string
}) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  const commit = () => v !== value && onCommit(v)
  return (
    <>
      <input
        id={id}
        className="rg"
        type="range"
        min={min}
        max={max}
        value={v}
        disabled={disabled}
        style={{ width }}
        onChange={(e) => setV(Number(e.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
      />
      <span className="val">{format(v)}</span>
    </>
  )
}

/** Sélecteur de couleur qui n'écrit qu'à la fermeture (événement natif « change »). */
export function ColorInput({ value, disabled, label, onCommit }: { value: string; disabled?: boolean; label: string; onCommit: (c: string) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const commit = useRef(onCommit)
  commit.current = onCommit
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.value = value
    const onChange = () => el.value.toLowerCase() !== value.toLowerCase() && commit.current(el.value)
    el.addEventListener('change', onChange)
    return () => el.removeEventListener('change', onChange)
  }, [value])
  return <input ref={ref} className="col" type="color" defaultValue={value} disabled={disabled} aria-label={label} />
}

export function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <section className="card modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="card-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Fermer">
            <CloseIcon />
          </button>
        </div>
        <div className="card-pad">{children}</div>
        {footer && <div className="card-foot end">{footer}</div>}
      </section>
    </div>
  )
}

export type Toast = { kind: 'busy' | 'ok' | 'error'; text: string } | null

/** Petite aide contextuelle : « ? » à côté d'une option, bulle au survol ou au focus. */
export function Hint({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [pos, setPos] = useState<{ x: number; y: number; above: boolean } | null>(null)
  const show = () => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    const above = r.bottom + 140 > window.innerHeight
    setPos({ x: Math.min(Math.max(r.left + r.width / 2, 170), window.innerWidth - 170), y: above ? r.top - 8 : r.bottom + 8, above })
  }
  return (
    <>
      <span ref={ref} className="hint" tabIndex={0} role="img" aria-label={text} onMouseEnter={show} onMouseLeave={() => setPos(null)} onFocus={show} onBlur={() => setPos(null)}>
        ?
      </span>
      {pos &&
        createPortal(
          <span className={`hint-tip ${pos.above ? 'above' : ''}`} role="tooltip" style={{ left: pos.x, top: pos.y }}>
            {text}
          </span>,
          document.querySelector('.theme') ?? document.body,
        )}
    </>
  )
}
