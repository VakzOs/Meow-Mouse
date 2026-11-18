import { Children, Fragment, isValidElement, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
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
  plug: 'M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0zM12 17v5',
  scripts: 'M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14',
  games: 'M6 9h12a4 4 0 0 1 4 4v1a3 3 0 0 1-5.2 2L15 14H9l-1.8 2A3 3 0 0 1 2 14v-1a4 4 0 0 1 4-4zM7 11v3M5.5 12.5h3M16 12h.01M18 13.5h.01',
  sun: 'M12 8a4 4 0 1 1 0 8a4 4 0 1 1 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z',
  zoom: 'M10.5 4a6.5 6.5 0 1 1 0 13a6.5 6.5 0 1 1 0-13zM15.5 15.5L20 20M10.5 8v5M8 10.5h5',
  cross: 'M12 3v6M12 15v6M3 12h6M15 12h6M12 11.5v1',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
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

type Item = { kind: 'option'; value: string; label: ReactNode; text: string; disabled?: boolean } | { kind: 'group'; label: string }

const textOf = (n: ReactNode): string =>
  typeof n === 'string' || typeof n === 'number' ? String(n) : Array.isArray(n) ? n.map(textOf).join('') : isValidElement(n) ? textOf((n.props as { children?: ReactNode }).children) : ''

/** Lit les <option> / <optgroup> passés en enfants (même syntaxe qu'un <select>). */
function readItems(children: ReactNode, out: Item[] = []): Item[] {
  Children.forEach(children, (c) => {
    if (!isValidElement(c)) return
    const p = c.props as { value?: string | number; children?: ReactNode; label?: string; disabled?: boolean }
    if (c.type === 'option') out.push({ kind: 'option', value: String(p.value ?? textOf(p.children)), label: p.children, text: textOf(p.children), disabled: p.disabled })
    else if (c.type === 'optgroup') {
      out.push({ kind: 'group', label: p.label ?? '' })
      readItems(p.children, out)
    } else if (c.type === Fragment) readItems(p.children, out)
  })
  return out
}

/**
 * Menu déroulant dessiné par l'appli (le menu natif de Windows ne s'arrondit
 * pas). Même usage qu'un <select> : enfants <option> / <optgroup>.
 */
export function Select({ value, onChange, disabled, children, id, minWidth, label }: {
  value: string | number
  onChange: (v: string) => void
  disabled?: boolean
  children: ReactNode
  id?: string
  minWidth?: number
  label?: string
}) {
  const items = readItems(children)
  const options = items.filter((x): x is Extract<Item, { kind: 'option' }> => x.kind === 'option')
  const current = options.find((o) => o.value === String(value))
  const btn = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState<{ x: number; y: number; w: number; up: boolean; max: number } | null>(null)
  const [active, setActive] = useState(-1)
  const typed = useRef({ text: '', at: 0 })

  const openList = () => {
    const r = btn.current?.getBoundingClientRect()
    if (!r || disabled) return
    const below = window.innerHeight - r.bottom - 12
    const above = r.top - 12
    const up = below < 220 && above > below
    setOpen({ x: r.left, y: up ? r.top - 4 : r.bottom + 4, w: r.width, up, max: Math.min(340, up ? above : below) })
    setActive(options.findIndex((o) => o.value === String(value)))
  }
  const close = (focus = true) => {
    setOpen(null)
    if (focus) btn.current?.focus()
  }
  const pick = (i: number) => {
    const o = options[i]
    if (!o || o.disabled) return
    close()
    if (o.value !== String(value)) onChange(o.value)
  }

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!list.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) close(false)
    }
    const onScroll = (e: Event) => !list.current?.contains(e.target as Node) && close(false)
    window.addEventListener('mousedown', onDown)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', () => close(false), { once: true })
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [open])

  useEffect(() => {
    if (open && active >= 0) list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  const move = (d: number) => {
    let i = active
    for (let k = 0; k < options.length; k++) {
      i = (i + d + options.length) % options.length
      if (!options[i].disabled) break
    }
    setActive(i)
  }

  const onKey = (e: React.KeyboardEvent) => {
    if (disabled) return
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault()
        openList()
      }
      return
    }
    if (e.key === 'ArrowDown') move(1)
    else if (e.key === 'ArrowUp') move(-1)
    else if (e.key === 'Home') setActive(0)
    else if (e.key === 'End') setActive(options.length - 1)
    else if (e.key === 'Enter' || e.key === ' ') pick(active)
    else if (e.key === 'Escape' || e.key === 'Tab') return close(e.key === 'Escape')
    else if (e.key.length === 1) {
      // Saisie des premières lettres.
      const now = Date.now()
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : '') + e.key.toLowerCase(), at: now }
      const i = options.findIndex((o) => o.text.toLowerCase().startsWith(typed.current.text))
      if (i >= 0) setActive(i)
    } else return
    e.preventDefault()
  }

  let n = -1
  return (
    <div className="select">
      <button
        ref={btn}
        id={id}
        type="button"
        className="select-btn"
        disabled={disabled}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={!!open}
        style={minWidth ? { minWidth } : undefined}
        onClick={() => (open ? close() : openList())}
        onKeyDown={onKey}
      >
        <span className="select-value">{current?.label ?? String(value)}</span>
      </button>
      <svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
        <path d="M2 4l4 4 4-4" />
      </svg>
      {open &&
        createPortal(
          <div
            ref={list}
            role="listbox"
            aria-label={label}
            className={`select-list ${open.up ? 'up' : ''}`}
            style={{ left: open.x, top: open.y, minWidth: open.w, maxHeight: open.max }}
          >
            {items.map((it, k) => {
              if (it.kind === 'group') return <div key={`g${k}`} className="select-group">{it.label}</div>
              const i = ++n
              return (
                <div
                  key={`o${k}`}
                  data-i={i}
                  role="option"
                  aria-selected={it.value === String(value)}
                  aria-disabled={it.disabled}
                  className={`select-option ${i === active ? 'active' : ''}`}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(i)}
                >
                  {it.label}
                </div>
              )
            })}
          </div>,
          document.querySelector('.theme') ?? document.body,
        )}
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
  // Le choix reste affiché pendant l'opération (sélecteur désactivé), puis on suit la valeur réelle.
  const [pending, setPending] = useState<T | null>(null)
  const wasDisabled = useRef(disabled)
  useEffect(() => setPending(null), [value])
  useEffect(() => {
    if (wasDisabled.current && !disabled) setPending(null)
    wasDisabled.current = disabled
  }, [disabled])
  useEffect(() => {
    if (pending === null) return
    const t = setTimeout(() => setPending(null), 20000) // filet de sécurité
    return () => clearTimeout(t)
  }, [pending])
  const shown = pending ?? value

  // Fond du bouton choisi qui glisse d'une option à l'autre.
  const box = useRef<HTMLDivElement>(null)
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null)
  const [animate, setAnimate] = useState(false)
  const inline = className.split(' ').includes('inline')
  const index = options.findIndex((o) => o.value === shown)
  useLayoutEffect(() => {
    if (!inline) return // parts égales : position calculée en CSS, toujours exacte
    const measure = () => {
      const el = box.current?.querySelectorAll<HTMLButtonElement>(':scope > button')[index]
      setThumb(el ? { x: el.offsetLeft, w: el.offsetWidth } : null)
    }
    measure()
    const ro = new ResizeObserver(measure)
    if (box.current) {
      ro.observe(box.current)
      box.current.querySelectorAll(':scope > button').forEach((b) => ro.observe(b))
    }
    document.fonts?.ready.then(measure)
    return () => ro.disconnect()
  }, [index, inline, options.length])
  useEffect(() => {
    const t = requestAnimationFrame(() => setAnimate(true)) // pas d'animation au premier affichage
    return () => cancelAnimationFrame(t)
  }, [])

  return (
    <div ref={box} role="group" aria-label={label} className={`seg ${className}`} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {index >= 0 && (inline ? thumb : true) && (
        <span
          className={`seg-thumb ${animate ? 'anim' : ''} ${inline ? '' : 'grid'}`}
          style={
            inline
              ? { transform: `translateX(${thumb!.x}px)`, width: thumb!.w }
              : ({ '--n': options.length, '--i': index } as React.CSSProperties)
          }
          aria-hidden="true"
        />
      )}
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
      <span
        ref={ref}
        className="hint"
        tabIndex={0}
        role="img"
        aria-label={text}
        onMouseEnter={show}
        onMouseLeave={() => setPos(null)}
        onFocus={show}
        onBlur={() => setPos(null)}
        // Dans une étiquette, un clic sur « ? » ne doit pas actionner l'option (ex. Modifier).
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
        }}
      >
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

/** « MEOW/SCRIPT » dans la police du logo, slash vert. */
export function ScriptName() {
  return (
    <span className="logo">
      MEOW<span className="slash-green">/</span>SCRIPT
    </span>
  )
}

/** « MEOW/CROSS » dans la police du logo, slash jaune. */
export function CrossName() {
  return (
    <span className="logo">
      MEOW<span className="slash-yellow">/</span>CROSS
    </span>
  )
}

/** « MEOW/SCOPE » dans la police du logo (grasse, élargie), slash rouge. */
export function ScopeName() {
  return (
    <span className="logo">
      MEOW<span className="slash-red">/</span>SCOPE
    </span>
  )
}
