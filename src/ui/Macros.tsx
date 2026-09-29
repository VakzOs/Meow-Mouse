import { useCallback, useEffect, useRef, useState } from 'react'
import { MACRO_LIMITS, MACRO_MODES, encodeMacro, type MacroEvent, type MacroMode } from '../fusion/macro'
import { BUTTONS, CODE_TO_HID, LOCKED_BUTTON, buttonTitle, describe, hidKeyName, isMacroType, setMacroNames, type Binding } from '../fusion/protocol'
import { CloseIcon, Hint, Segmented, Select } from './common'
import type { SectionProps } from './sections'
import { desktop } from '../desktop'

interface MacroInfo {
  id: number
  name: string
  events: MacroEvent[]
  bytes: number
}

export interface Draft {
  id: number
  name: string
  events: MacroEvent[]
  /** Macro déjà présente sur la souris (sinon : nouvelle). */
  saved: boolean
}

const profileOf = (p: number) => (p >= 1 && p <= 6 ? p : 1)

/** Retire les attentes en fin de macro (inutiles) et relâche les touches restées appuyées. */
export function tidy(events: MacroEvent[]): MacroEvent[] {
  const out = [...events]
  const held = new Set<number>()
  for (const e of out) if (e.kind === 'down') held.add(e.key); else if (e.kind === 'up') held.delete(e.key)
  for (const k of held) out.push({ kind: 'up', key: k })
  while (out.at(-1)?.kind === 'delay') out.pop()
  return out
}

export default function Macros({ mouse, snap, ro, busy, apply }: SectionProps) {
  const [list, setList] = useState<MacroInfo[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)

  const load = useCallback(async () => {
    setLoadError(null)
    try {
      const ids = await mouse.listMacros()
      const items: MacroInfo[] = []
      for (const id of ids) items.push(await mouse.readMacro(id))
      setList(items)
      setMacroNames(Object.fromEntries(items.map((m) => [m.id, m.name])))
      setDraft((d) => d ?? (items[0] ? { ...items[0], saved: true } : null))
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e))
      setList([])
    }
  }, [mouse])

  useEffect(() => {
    load()
  }, [load])

  // Scripts Lua : PlayMacro("nom") joue ces macros.
  useEffect(() => {
    if (list) desktop?.scripts.setMacros(list.map((m) => ({ name: m.name, events: m.events })))
  }, [list])

  const newMacro = () => {
    const used = new Set(list?.map((m) => m.id))
    const id = Array.from({ length: MACRO_LIMITS.maxId }, (_, i) => i + 1).find((i) => !used.has(i))
    if (id) setDraft({ id, name: `Macro ${id}`, events: [], saved: false })
  }

  return (
    <div className="stack">
      <div className="macro-grid">
        <section className="card">
          <div className="card-head">
            <h2>Macros enregistrées</h2>
            <button className="btn" disabled={!list || list.length >= MACRO_LIMITS.maxId} onClick={newMacro}>
              + Nouvelle
            </button>
          </div>
          {!list && <div className="ev-empty">Lecture des macros…</div>}
          {loadError && <div className="ev-empty" style={{ color: 'var(--bad)' }}>{loadError}</div>}
          {list && list.length === 0 && !loadError && <div className="ev-empty">Aucune macro sur la souris.</div>}
          {list?.map((m) => (
            <button key={m.id} className="macro-item" aria-current={draft?.id === m.id} onClick={() => setDraft({ ...m, saved: true })}>
              <span className="id">n° {m.id}</span>
              {m.name}
              <span className="size">{m.bytes} o</span>
            </button>
          ))}
          {draft && !draft.saved && (
            <button className="macro-item" aria-current>
              <span className="id">n° {draft.id}</span>
              {draft.name || 'Nouvelle macro'}
              <span className="size">non écrite</span>
            </button>
          )}
        </section>

        {draft ? (
          <Editor
            key={`${draft.id}-${draft.saved}`}
            draft={draft}
            disabled={ro || busy}
            onChange={setDraft}
            onDelete={async (d) => {
              const users = snap.buttons.filter((b) => isMacroType(b.raw[0]) && b.raw[1] === d.id)
              if (users.length) {
                window.alert(`« ${d.name} » est affectée à : ${users.map((b) => b.label).join(', ')}. Réaffecte d'abord ce bouton (onglet Boutons).`)
                return
              }
              if (!window.confirm(`Supprimer la macro n° ${d.id} « ${d.name} » de la souris ?\n\nSi un autre profil l'utilise encore, ce bouton ne fera plus rien.`)) return
              const ok = await apply(`Suppression de « ${d.name} »`, () => mouse.deleteMacro(d.id), (s) => s)
              if (ok) {
                const rest = (list ?? []).filter((m) => m.id !== d.id)
                setList(rest)
                setMacroNames(Object.fromEntries(rest.map((m) => [m.id, m.name])))
                setDraft(rest[0] ? { ...rest[0], saved: true } : null)
              }
            }}
            onWrite={async (d) => {
              let result: MacroInfo | null = null
              const ok = await apply(`Macro « ${d.name.trim()} »`, async () => (result = await mouse.writeMacro(d.id, d.name, d.events)), (s) => s)
              if (ok && result) {
                const r: MacroInfo = result
                setList((l) => [...(l ?? []).filter((m) => m.id !== r.id), r].sort((a, b) => a.id - b.id))
                setMacroNames(Object.fromEntries([...(list ?? []).filter((m) => m.id !== r.id), r].map((m) => [m.id, m.name])))
                setDraft({ ...r, saved: true })
              }
            }}
          />
        ) : (
          <section className="card card-pad">
            <p className="muted" style={{ margin: 0, fontSize: 14 }}>
              Choisis une macro à gauche, ou crée-en une nouvelle.
            </p>
          </section>
        )}
      </div>

      {draft?.saved && <Assign macro={draft} mouse={mouse} snap={snap} ro={ro} busy={busy} apply={apply} />}
    </div>
  )
}

/** Touches de modification (usage HID 0xE0..0xE7), enregistrables sur la X2 V2. */
const MODIFIER_HID: Record<string, number> = {
  ControlLeft: 0xe0, ShiftLeft: 0xe1, AltLeft: 0xe2, MetaLeft: 0xe3,
  ControlRight: 0xe4, ShiftRight: 0xe5, AltRight: 0xe6, MetaRight: 0xe7,
}
const MODIFIER_NAMES: Record<number, string> = {
  0xe0: 'Ctrl', 0xe1: 'Maj', 0xe2: 'Alt', 0xe3: 'Win', 0xe4: 'Ctrl droit', 0xe5: 'Maj droite', 0xe6: 'AltGr', 0xe7: 'Win droit',
}
const keyName = (k: number) => MODIFIER_NAMES[k] ?? hidKeyName(k)

/**
 * Éditeur de macro (enregistrement au clavier, attentes). Réglé pour la F01 par
 * défaut ; `measure`, `title`, `extra`… l'adaptent à une autre souris (X2 V2).
 */
export function Editor({ draft, disabled, onChange, onDelete, onWrite, title, measure, maxNameChars = MACRO_LIMITS.maxNameChars, extra, writeLabel = 'Écrire sur la souris', deleteLabel = 'Supprimer', recordModifiers = false }: {
  draft: Draft
  disabled: boolean
  onChange: (d: Draft) => void
  onDelete: (d: Draft) => void
  onWrite: (d: Draft) => void
  title?: string
  /** Taille affichée et erreur éventuelle (par défaut : octets du format F01). */
  measure?: (events: MacroEvent[]) => { text: string; error: string | null }
  maxNameChars?: number
  extra?: React.ReactNode
  writeLabel?: string
  deleteLabel?: string
  /** Enregistrer aussi Ctrl, Maj, Alt, Win (la F01 ne les gère pas dans ses macros). */
  recordModifiers?: boolean
}) {
  const hidOf = (code: string) => CODE_TO_HID[code] ?? (recordModifiers ? MODIFIER_HID[code] : undefined)
  const [hold, setHold] = useState(50)
  const [interval, setInterval_] = useState(50)
  const [realTiming, setRealTiming] = useState(false)
  const [recording, setRecording] = useState(false)
  const rec = useRef<{ last: number; events: MacroEvent[]; held: Set<number> }>({ last: 0, events: [], held: new Set() })
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (recording) box.current?.focus()
  }, [recording])

  const events = draft.events
  const setEvents = (ev: MacroEvent[]) => onChange({ ...draft, events: ev })

  let error: string | null = null
  let sizeText = ''
  if (measure) ({ text: sizeText, error } = measure(events))
  else
    try {
      sizeText = `${encodeMacro(events).length} / ${MACRO_LIMITS.maxBytes} octets`
    } catch (e) {
      sizeText = `0 / ${MACRO_LIMITS.maxBytes} octets`
      error = e instanceof Error ? e.message : String(e)
    }
  if (!draft.name.trim()) error = 'Donne un nom à la macro'

  const startRec = () => {
    rec.current = { last: 0, events: [...events], held: new Set() }
    setRecording(true)
  }
  const stopRec = () => {
    setRecording(false)
    setEvents(tidy(rec.current.events))
  }
  const push = (kind: 'down' | 'up', key: number, t: number) => {
    const r = rec.current
    if (realTiming) {
      if (r.last) {
        const ms = Math.min(MACRO_LIMITS.maxDelayMs, Math.max(1, Math.round(t - r.last)))
        r.events.push({ kind: 'delay', ms })
      }
      r.events.push({ kind, key })
    } else {
      r.events.push({ kind, key })
      const ms = kind === 'down' ? hold : interval
      if (ms > 0) r.events.push({ kind: 'delay', ms })
    }
    r.last = t
    setEvents([...r.events])
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!recording) return
    e.preventDefault()
    const k = hidOf(e.code)
    if (k === undefined || e.repeat || rec.current.held.has(k)) return
    rec.current.held.add(k)
    push('down', k, e.timeStamp)
  }
  const onKeyUp = (e: React.KeyboardEvent) => {
    if (!recording) return
    e.preventDefault()
    const k = hidOf(e.code)
    if (k === undefined || !rec.current.held.has(k)) return
    rec.current.held.delete(k)
    push('up', k, e.timeStamp)
  }

  const update = (i: number, ms: number) => setEvents(events.map((e, j) => (j === i && e.kind === 'delay' ? { ...e, ms } : e)))
  const remove = (i: number) => {
    const e = events[i]
    // Supprimer un appui supprime aussi son relâchement (et inversement).
    if (e.kind === 'delay') return setEvents(events.filter((_, j) => j !== i))
    const pair = e.kind === 'down' ? events.findIndex((x, j) => j > i && x.kind === 'up' && x.key === e.key) : events.map((x, j) => ({ x, j })).filter(({ x, j }) => j < i && x.kind === 'down' && x.key === e.key).at(-1)?.j ?? -1
    setEvents(events.filter((_, j) => j !== i && j !== pair))
  }

  return (
    <section className="card">
      <div className="card-head">
        <h2>
          {title ?? `Macro n° ${draft.id}`}
          {!draft.saved && <span className="tag" style={{ marginLeft: 8 }}>nouvelle</span>}
        </h2>
        <span className="small muted">{sizeText}</span>
      </div>
      <div className="card-pad">
        <div className="inline">
          <label htmlFor="mname" className="small muted">Nom</label>
          <input
            id="mname"
            className="input"
            value={draft.name}
            maxLength={maxNameChars}
            disabled={disabled}
            onChange={(e) => onChange({ ...draft, name: e.target.value })}
            style={{ flex: 1, minWidth: 160 }}
          />
        </div>
        {extra}
        <div className="inline small">
          <label className="inline">
            <input type="checkbox" className="sw" checked={realTiming} onChange={() => setRealTiming(!realTiming)} disabled={recording} />
            Délais réels
          </label>
          {!realTiming && (
            <>
              <span className="muted">Durée d'appui</span>
              <input className="input num" type="number" min={0} max={1000} value={hold} disabled={recording} style={{ width: 72, height: 30 }} onChange={(e) => setHold(Math.max(0, e.target.valueAsNumber || 0))} />
              <span className="muted">ms · intervalle</span>
              <input className="input num" type="number" min={0} max={1000} value={interval} disabled={recording} style={{ width: 72, height: 30 }} onChange={(e) => setInterval_(Math.max(0, e.target.valueAsNumber || 0))} />
              <span className="muted">ms</span>
            </>
          )}
        </div>
        <div
          ref={box}
          className="recorder"
          tabIndex={-1}
          onKeyDown={onKeyDown}
          onKeyUp={onKeyUp}
          onBlur={(e) => recording && !e.currentTarget.contains(e.relatedTarget as Node | null) && stopRec()}
        >
          {recording ? (
            <span>
              ● Enregistrement : tape au clavier dans ce cadre…{' '}
              <button className="btn ghost" onMouseDown={(e) => e.preventDefault()} onClick={stopRec}>
                Terminer
              </button>
            </span>
          ) : (
            <span className="inline">
              <button className="btn" disabled={disabled} onClick={startRec}>
                ● Enregistrer au clavier
              </button>
              <button className="btn ghost" disabled={disabled} onClick={() => setEvents([...events, { kind: 'delay', ms: 100 }])}>
                + Attente
              </button>
              <button className="btn ghost danger" disabled={disabled || !events.length} onClick={() => setEvents([])}>
                Tout effacer
              </button>
            </span>
          )}
        </div>
      </div>
      <div className="ev-list">
        {events.length === 0 && <div className="ev-empty">Aucune étape. Clique sur « Enregistrer au clavier ».</div>}
        {events.map((e, i) => (
          <div key={i} className={`ev ${e.kind === 'delay' ? 'delay' : ''}`}>
            <span className="n">{i + 1}</span>
            <span aria-hidden="true">{e.kind === 'down' ? '↓' : e.kind === 'up' ? '↑' : '⏱'}</span>
            {e.kind === 'delay' ? (
              <span className="inline">
                attendre
                <input className="input num" type="number" min={1} max={MACRO_LIMITS.maxDelayMs} value={e.ms} disabled={disabled || recording} onChange={(ev) => update(i, ev.target.valueAsNumber || 0)} />
                ms
              </span>
            ) : (
              <span>
                <span className="k">{keyName(e.key)}</span> <span className="muted small">{e.kind === 'down' ? 'appuyée' : 'relâchée'}</span>
              </span>
            )}
            <button className="icon-btn" disabled={disabled || recording} aria-label={`Supprimer l'étape ${i + 1}`} onClick={() => remove(i)}>
              <CloseIcon />
            </button>
          </div>
        ))}
      </div>
      <div className="card-foot">
        <span className="small" style={{ color: error ? 'var(--bad)' : 'var(--muted)' }}>
          {error ?? 'Chaque écriture est relue sur la souris.'}
        </span>
        <div className="actions">
          {draft.saved && (
            <button className="btn danger" disabled={disabled || recording} onClick={() => onDelete(draft)}>
              {deleteLabel}
            </button>
          )}
          <button className="btn inv" disabled={disabled || recording || !!error} onClick={() => onWrite(draft)}>
            {writeLabel}
          </button>
        </div>
      </div>
    </section>
  )
}

function Assign({ macro, mouse, snap, ro, busy, apply }: SectionProps & { macro: Draft }) {
  const choices = BUTTONS.filter((b) => b.id !== LOCKED_BUTTON)
  const [button, setButton] = useState<number>(choices.at(-1)!.id)
  const [mode, setMode] = useState<MacroMode>(4)
  const [count, setCount] = useState(1)
  const off = ro || busy
  const profile = profileOf(snap.activeProfile)
  const users = snap.buttons.filter((b) => isMacroType(b.raw[0]) && b.raw[1] === macro.id)
  const binding: Binding = [mode, macro.id, 0, mode === 4 ? count : 0]
  const label = choices.find((b) => b.id === button)!.label

  return (
    <section className="card w-760">
      <div className="card-head">
        <h2>Affecter « {macro.name} » à un bouton</h2>
        <span className="small muted">
          {users.length ? `Utilisée par : ${users.map((u) => u.label).join(', ')}` : 'Affectée à aucun bouton'}
        </span>
      </div>
      <div className="row" style={{ borderTop: 'none' }}>
        <label>Bouton</label>
        <Select value={button} minWidth={220} disabled={off} onChange={(v) => setButton(Number(v))} label="Bouton">
          {choices.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label} — {describe(snap.buttons.find((x) => x.id === b.id)?.raw ?? [0, 0, 0])}
            </option>
          ))}
        </Select>
      </div>
      <div className="row">
        <label>
          Lecture
          <Hint text="N fois : la macro se joue le nombre de fois choisi à chaque appui. Tant qu'appuyé : en boucle tant que tu tiens le bouton. Jusqu'au prochain appui : un appui démarre, le suivant arrête. C'est la souris qui la joue, même sans l'appli." />
        </label>
        <Segmented
          label="Mode de lecture"
          options={(Object.keys(MACRO_MODES) as unknown as MacroMode[]).map((m) => ({ value: Number(m) as MacroMode, label: MACRO_MODES[m] }))}
          value={mode}
          disabled={off}
          onPick={setMode}
        />
      </div>
      {mode === 4 && (
        <div className="row">
          <label htmlFor="rep">Nombre de fois</label>
          <input id="rep" className="input num" type="number" min={1} max={MACRO_LIMITS.maxRepeat} value={count} disabled={off} style={{ width: 90 }} onChange={(e) => setCount(Math.min(MACRO_LIMITS.maxRepeat, Math.max(1, e.target.valueAsNumber || 1)))} />
        </div>
      )}
      <div className="card-foot end">
        <button
          className="btn inv"
          disabled={off}
          onClick={() =>
            apply(buttonTitle(label), () => mouse.setButton(button, binding, profile), (s, v) => ({
              ...s,
              buttons: s.buttons.map((x) => (x.id === button ? { ...x, raw: v, binding: describe(v) } : x)),
            }))
          }
        >
          Affecter
        </button>
      </div>
    </section>
  )
}
