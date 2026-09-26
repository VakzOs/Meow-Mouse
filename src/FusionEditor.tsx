import { useEffect, useRef, useState } from 'react'
import { diffBackup, parseBackup, type Backup, type Change } from './fusion/backup'
import type { FeinmannF01, FusionSnapshot } from './fusion/device'
import {
  BINDING_CHOICES,
  BUTTONS,
  CODE_TO_HID,
  DEFAULT_BINDINGS,
  LED_EFFECTS,
  LIMITS,
  LOCKED_BUTTON,
  MOD_BITS,
  POLLING_TO_BYTE,
  buttonTitle,
  describeBinding,
  type Binding,
} from './fusion/protocol'

interface Props {
  mouse: FeinmannF01
  snap: FusionSnapshot
  onChange: (next: FusionSnapshot) => void
}

type Status = { kind: 'idle' } | { kind: 'busy'; label: string } | { kind: 'ok'; message: string } | { kind: 'error'; message: string }

const POLLINGS = Object.keys(POLLING_TO_BYTE).map(Number).sort((a, b) => a - b)
const LODS = Array.from({ length: 14 }, (_, i) => (7 + i) / 10)
const SLEEPS = [30, 60, 120, 180, 300, 600, 900]
const fmtSleep = (s: number) => (s < 60 ? `${s} s` : `${s / 60} min`)

export default function FusionEditor({ mouse, snap, onChange }: Props) {
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const profile = snap.activeProfile >= 1 && snap.activeProfile <= 6 ? snap.activeProfile : 1
  const busy = status.kind === 'busy'

  const [dpis, setDpis] = useState(() => snap.dpi.stages.map((s) => s.x))
  const [active, setActive] = useState(snap.dpi.active || 1)
  useEffect(() => {
    setDpis(snap.dpi.stages.map((s) => s.x))
    setActive(snap.dpi.active || 1)
  }, [snap.dpi])

  async function apply<T>(label: string, write: () => Promise<T>, update: (s: FusionSnapshot, v: T) => FusionSnapshot) {
    setStatus({ kind: 'busy', label })
    try {
      const v = await write()
      onChange(update(snap, v))
      setStatus({ kind: 'ok', message: `${label} enregistré et vérifié` })
    } catch (e) {
      setStatus({ kind: 'error', message: e instanceof Error ? e.message : String(e) })
    }
  }

  const dpiDirty =
    active !== snap.dpi.active ||
    dpis.length !== snap.dpi.stages.length ||
    dpis.some((d, i) => d !== snap.dpi.stages[i]?.x)
  const dpiError = dpis.find((d) => !Number.isInteger(d) || d < LIMITS.dpi.min || d > LIMITS.dpi.max || d % LIMITS.dpi.step)

  const onlyActiveChanged =
    active !== snap.dpi.active &&
    dpis.length === snap.dpi.stages.length &&
    dpis.every((d, i) => d === snap.dpi.stages[i]?.x)

  const applyDpis = () =>
    onlyActiveChanged
      ? apply('Palier actif', () => mouse.setActiveStage(active, profile), (s, v) => ({ ...s, dpi: { ...s.dpi, active: v } }))
      : apply(
      'Paliers DPI',
      () => mouse.setDpiStages(dpis, active, profile),
      (s, v) => ({
        ...s,
        dpi: {
          active: v.active,
          count: v.dpis.length,
          stages: v.dpis.map((x, i) => ({ x, y: x, color: s.dpi.stages[i]?.color ?? null })),
        },
      }),
    )

  return (
    <section className="card editor">
      <h2>
        Modifier <span className="muted small">(profil {profile}, chaque modification est relue pour vérification)</span>
      </h2>

      <div className="status">
        {status.kind === 'busy' && <span className="muted">Écriture : {status.label}…</span>}
        {status.kind === 'ok' && <span className="ok">✓ {status.message}</span>}
        {status.kind === 'error' && <span className="err">✗ {status.message}</span>}
      </div>

      <div className="field">
        <label>Polling</label>
        <div className="seg">
          {POLLINGS.map((hz) => (
            <button
              key={hz}
              className={hz === snap.pollingHz ? 'on' : ''}
              disabled={busy}
              onClick={() => apply('Polling', () => mouse.setPolling(hz), (s, v) => ({ ...s, pollingHz: v }))}
            >
              {hz >= 1000 ? `${hz / 1000}K` : hz}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <label>Paliers DPI</label>
        <div className="dpi-edit">
          {dpis.map((d, i) => (
            <div key={i} className={`dpi-cell ${active === i + 1 ? 'current' : ''}`}>
              <input
                type="radio"
                name="active-stage"
                checked={active === i + 1}
                onChange={() => setActive(i + 1)}
                title="Palier actif"
              />
              <input
                type="number"
                min={LIMITS.dpi.min}
                max={LIMITS.dpi.max}
                step={LIMITS.dpi.step}
                value={Number.isNaN(d) ? '' : d}
                onChange={(e) => setDpis(dpis.map((x, j) => (j === i ? e.target.valueAsNumber : x)))}
              />
              {dpis.length > LIMITS.stages.min && (
                <button
                  className="icon"
                  title="Supprimer ce palier"
                  onClick={() => {
                    const next = dpis.filter((_, j) => j !== i)
                    setDpis(next)
                    if (active > next.length) setActive(next.length)
                    else if (active > i + 1) setActive(active - 1)
                  }}
                >
                  ×
                </button>
              )}
            </div>
          ))}
          {dpis.length < LIMITS.stages.max && (
            <button className="secondary" onClick={() => setDpis([...dpis, Math.min(LIMITS.dpi.max, (dpis.at(-1) ?? 800) * 2)])}>
              + palier
            </button>
          )}
        </div>
        <div className="hint">
          {dpiError !== undefined ? (
            <span className="err">
              {Number.isNaN(dpiError) ? 'Valeur manquante' : `${dpiError} : entre ${LIMITS.dpi.min} et ${LIMITS.dpi.max}, par pas de ${LIMITS.dpi.step}`}
            </span>
          ) : (
            <span className="muted">Le rond coché est le palier actif. De {LIMITS.dpi.min} à {LIMITS.dpi.max}, par pas de {LIMITS.dpi.step}.</span>
          )}
          <button disabled={busy || !dpiDirty || dpiError !== undefined} onClick={applyDpis}>
            Appliquer les DPI
          </button>
        </div>
      </div>

      <div className="field">
        <label>LOD</label>
        <select
          value={snap.lodMm.toFixed(1)}
          disabled={busy}
          onChange={(e) => apply('LOD', () => mouse.setLod(Number(e.target.value), profile), (s, v) => ({ ...s, lodMm: v }))}
        >
          {!LODS.some((l) => l.toFixed(1) === snap.lodMm.toFixed(1)) && <option value={snap.lodMm.toFixed(1)}>{snap.lodMm} mm</option>}
          {LODS.map((l) => (
            <option key={l} value={l.toFixed(1)}>
              {l.toFixed(1)} mm
            </option>
          ))}
        </select>
      </div>

      <div className="field">
        <label>Debounce</label>
        <RangeInput
          value={snap.debounceMs}
          min={LIMITS.debounce.min}
          max={LIMITS.debounce.max}
          format={(v) => `${v} ms`}
          disabled={busy}
          onCommit={(ms) => apply('Debounce', () => mouse.setDebounce(ms), (s, v) => ({ ...s, debounceMs: v }))}
        />
      </div>

      <Toggle label="Motion Sync" value={snap.motionSync} disabled={busy}
        onChange={(on) => apply('Motion Sync', () => mouse.setMotionSync(on), (s, v) => ({ ...s, motionSync: v }))} />
      <Toggle label="Angle snapping" value={snap.angleSnap} disabled={busy}
        onChange={(on) => apply('Angle snapping', () => mouse.setAngleSnap(on), (s, v) => ({ ...s, angleSnap: v }))} />
      <Toggle label="Ripple control" value={snap.ripple} disabled={busy}
        onChange={(on) => apply('Ripple control', () => mouse.setRipple(on), (s, v) => ({ ...s, ripple: v }))} />

      <div className="field">
        <label>Veille après</label>
        <select
          value={snap.powerSavingSeconds}
          disabled={busy}
          onChange={(e) =>
            apply('Veille', () => mouse.setPowerSaving(Number(e.target.value)), (s, v) => ({ ...s, powerSavingSeconds: v }))
          }
        >
          {!SLEEPS.includes(snap.powerSavingSeconds) && <option value={snap.powerSavingSeconds}>{fmtSleep(snap.powerSavingSeconds)}</option>}
          {SLEEPS.map((s) => (
            <option key={s} value={s}>
              {fmtSleep(s)}
            </option>
          ))}
        </select>
      </div>

      <div className="field">
        <label>Mode économie sous</label>
        <select
          value={snap.lowPowerThreshold}
          disabled={busy}
          onChange={(e) =>
            apply('Mode économie', () => mouse.setLowPowerThreshold(Number(e.target.value)), (s, v) => ({ ...s, lowPowerThreshold: v }))
          }
        >
          {Array.from({ length: 11 }, (_, i) => i * 5)
            .concat(snap.lowPowerThreshold % 5 || snap.lowPowerThreshold > 50 ? [snap.lowPowerThreshold] : [])
            .sort((a, b) => a - b)
            .map((p) => (
              <option key={p} value={p}>
                {p === 0 ? 'désactivé' : `${p} %`}
              </option>
            ))}
        </select>
      </div>

      <div className="field">
        <label>Couleurs des paliers</label>
        <div className="colors">
          {snap.dpi.stages.map((st, i) => (
            <ColorInput
              key={i}
              value={st.color ?? '#000000'}
              disabled={busy}
              title={`Palier ${i + 1} (${st.x} DPI)`}
              onCommit={(c) =>
                apply(`Couleur du palier ${i + 1}`, () => mouse.setStageColor(i + 1, c, profile), (s, v) => ({
                  ...s,
                  dpi: { ...s.dpi, stages: s.dpi.stages.map((x, j) => (j === i ? { ...x, color: v } : x)) },
                }))
              }
            />
          ))}
        </div>
      </div>

      <div className="field">
        <label>Effet LED</label>
        <div className="seg">
          {Object.entries(LED_EFFECTS).map(([code, name]) => (
            <button
              key={code}
              className={Number(code) === snap.led.effectCode ? 'on' : ''}
              disabled={busy}
              onClick={() =>
                apply('Effet LED', () => mouse.setLed({ effectCode: Number(code) }, profile), (s, v) => ({
                  ...s,
                  led: { ...s.led, effectCode: v.effectCode, effect: LED_EFFECTS[v.effectCode], breatheSpeed: v.breatheSpeed },
                }))
              }
            >
              {name}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <label>Luminosité LED</label>
        <RangeInput
          value={snap.led.brightness}
          min={LIMITS.brightness.min}
          max={LIMITS.brightness.max}
          format={(v) => `${Math.round((v / 255) * 100)} %`}
          disabled={busy || snap.led.brightness < 0}
          onCommit={(v) => apply('Luminosité LED', () => mouse.setBrightness(v, profile), (s, b) => ({ ...s, led: { ...s.led, brightness: b } }))}
        />
      </div>

      {snap.led.effectCode === 2 && (
        <div className="field">
          <label>Vitesse de respiration</label>
          <RangeInput
            value={snap.led.breatheSpeed}
            min={LIMITS.breatheSpeed.min}
            max={LIMITS.breatheSpeed.max}
            format={(v) => `${v} %`}
            disabled={busy}
            onCommit={(v) =>
              apply('Vitesse de respiration', () => mouse.setLed({ breatheSpeed: v }, profile), (s, r) => ({
                ...s,
                led: { ...s.led, breatheSpeed: r.breatheSpeed },
              }))
            }
          />
        </div>
      )}

      <div className="field buttons-field">
        <label>Boutons</label>
        <div className="button-list">
          {BUTTONS.map((b) => {
            const cur = snap.buttons.find((x) => x.id === b.id)
            if (!cur) return null
            return (
              <ButtonRow
                key={b.id}
                label={b.label}
                current={cur.raw}
                locked={b.id === LOCKED_BUTTON}
                disabled={busy}
                onApply={(binding) => {
                  const text = describeBinding(...binding)
                  return apply(buttonTitle(b.label), () => mouse.setButton(b.id, binding, profile), (s, v) => ({
                    ...s,
                    buttons: s.buttons.map((x) => (x.id === b.id ? { ...x, raw: v, binding: text } : x)),
                  }))
                }}
              />
            )
          })}
          <div>
            <button
              className="secondary"
              disabled={busy || snap.buttons.every((x) => DEFAULT_BINDINGS[x.id]?.join(':') === x.raw.join(':'))}
              onClick={async () => {
                let cur = snap
                for (const x of snap.buttons) {
                  const def = DEFAULT_BINDINGS[x.id]
                  if (!def || def.join(':') === x.raw.join(':')) continue
                  setStatus({ kind: 'busy', label: `${buttonTitle(x.label)} d'usine` })
                  try {
                    const v = await mouse.setButton(x.id, def, profile)
                    cur = { ...cur, buttons: cur.buttons.map((y) => (y.id === x.id ? { ...y, raw: v, binding: describeBinding(...v) } : y)) }
                  } catch (e) {
                    onChange(cur)
                    setStatus({ kind: 'error', message: e instanceof Error ? e.message : String(e) })
                    return
                  }
                }
                onChange(cur)
                setStatus({ kind: 'ok', message: "Boutons remis d'usine et vérifiés" })
              }}
            >
              Boutons d'usine
            </button>
          </div>
        </div>
      </div>

      <Restore snap={snap} busy={busy} onApply={async (changes) => {
        let cur = snap
        for (const [i, c] of changes.entries()) {
          setStatus({ kind: 'busy', label: `Restauration ${i + 1}/${changes.length} : ${c.label}` })
          try {
            await c.apply(mouse, profile)
          } catch (e) {
            onChange(cur)
            setStatus({ kind: 'error', message: `Restauration arrêtée à « ${c.label} » : ${e instanceof Error ? e.message : String(e)}` })
            return false
          }
          cur = c.update(cur)
        }
        onChange(cur)
        setStatus({ kind: 'ok', message: changes.length > 1 ? `${changes.length} réglages restaurés et vérifiés` : `${changes[0].label} restauré et vérifié` })
        return true
      }} />
    </section>
  )
}

function Restore({ snap, busy, onApply }: { snap: FusionSnapshot; busy: boolean; onApply: (c: Change[]) => Promise<boolean> }) {
  const [backup, setBackup] = useState<Backup | null>(null)
  const [error, setError] = useState<string | null>(null)
  const changes = backup ? diffBackup(snap, backup) : []

  const load = async (file: File | undefined) => {
    setBackup(null)
    setError(null)
    if (!file) return
    try {
      setBackup(parseBackup(await file.text()))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="field restore">
      <label>Restaurer</label>
      <div>
        <input type="file" accept=".json,application/json" disabled={busy} onChange={(e) => { load(e.target.files?.[0]); e.target.value = '' }} />
        {error && <p className="err small">{error}</p>}
        {backup && (
          <div className="diff">
            <p className="muted small">
              Sauvegarde du {new Date(backup.date).toLocaleString('fr-FR')} (profil {backup.profile}).
              {backup.profile !== snap.activeProfile && ` Elle sera appliquée au profil actif (${snap.activeProfile}).`}
            </p>
            {changes.length === 0 ? (
              <p className="ok small">Identique aux réglages actuels : rien à faire.</p>
            ) : (
              <>
                <table>
                  <tbody>
                    {changes.map((c) => (
                      <tr key={c.label}>
                        <td className="muted">{c.label}</td>
                        <td className="muted">{c.from}</td>
                        <td>→ {c.to}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="actions">
                  <button disabled={busy} onClick={async () => { if (await onApply(changes)) setBackup(null) }}>
                    Appliquer {changes.length} changement{changes.length > 1 ? 's' : ''}
                  </button>
                  <button className="secondary" disabled={busy} onClick={() => setBackup(null)}>Annuler</button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

const keyOf = (b: Binding) => b.join(':')

function ButtonRow({ label, current, locked, disabled, onApply }: {
  label: string
  current: Binding
  locked: boolean
  disabled: boolean
  onApply: (b: Binding) => void
}) {
  const [capturing, setCapturing] = useState(false)
  const [captured, setCaptured] = useState<Binding | null>(null)
  const isKeyboard = current[0] === 2

  if (locked)
    return (
      <div className="button-row">
        <span>{label}</span>
        <span className="muted small">🔒 {describeBinding(...current)} (verrouillé par sécurité)</span>
      </div>
    )

  const onKey = (e: React.KeyboardEvent) => {
    e.preventDefault()
    const usage = CODE_TO_HID[e.code]
    if (usage === undefined) return // touche de modification seule ou non gérée
    const altGr = e.getModifierState('AltGraph')
    const mods =
      (altGr ? MOD_BITS.altGr : (e.ctrlKey ? MOD_BITS.ctrl : 0) | (e.altKey ? MOD_BITS.alt : 0)) |
      (e.shiftKey ? MOD_BITS.shift : 0) |
      (e.metaKey ? MOD_BITS.meta : 0)
    setCaptured([2, mods, usage])
  }

  return (
    <div className="button-row">
      <span>{label}</span>
      <div className="button-edit">
        <select
          value={capturing ? 'kbd' : keyOf(current)}
          disabled={disabled}
          onChange={(e) => {
            if (e.target.value === 'kbd') {
              setCapturing(true)
              setCaptured(null)
              return
            }
            setCapturing(false)
            onApply(e.target.value.split(':').map(Number) as Binding)
          }}
        >
          {BINDING_CHOICES.map((g) => (
            <optgroup key={g.group} label={g.group}>
              {g.items.map((i) => (
                <option key={keyOf(i.binding)} value={keyOf(i.binding)}>
                  {i.label}
                </option>
              ))}
            </optgroup>
          ))}
          <optgroup label="Clavier">
            {isKeyboard && <option value={keyOf(current)}>{describeBinding(...current)}</option>}
            <option value="kbd">Raccourci clavier…</option>
          </optgroup>
        </select>
        {capturing && (
          <>
            <input
              className="capture"
              autoFocus
              readOnly
              placeholder="Appuie sur la combinaison…"
              value={captured ? describeBinding(...captured) : ''}
              onKeyDown={onKey}
            />
            <button disabled={disabled || !captured} onClick={() => { if (captured) { onApply(captured); setCapturing(false) } }}>
              Appliquer
            </button>
            <button className="secondary" onClick={() => setCapturing(false)}>Annuler</button>
          </>
        )}
      </div>
    </div>
  )
}

function Toggle({ label, value, disabled, onChange }: { label: string; value: boolean; disabled: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="field">
      <label>{label}</label>
      <button className={`switch ${value ? 'on' : ''}`} disabled={disabled} onClick={() => onChange(!value)} aria-pressed={value}>
        <span />
      </button>
    </div>
  )
}

interface RangeProps {
  value: number
  min: number
  max: number
  format: (v: number) => string
  disabled: boolean
  onCommit: (v: number) => void
}

/** Curseur qui n'écrit qu'au relâchement (une seule écriture radio). */
function RangeInput({ value, min, max, format, disabled, onCommit }: RangeProps) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  return (
    <div className="range">
      <input
        type="range"
        min={min}
        max={max}
        value={v}
        disabled={disabled}
        onChange={(e) => setV(Number(e.target.value))}
        onPointerUp={() => v !== value && onCommit(v)}
        onKeyUp={() => v !== value && onCommit(v)}
      />
      <span>{format(v)}</span>
    </div>
  )
}

/** Sélecteur de couleur qui n'écrit qu'à la fermeture du sélecteur (événement « change »). */
function ColorInput({ value, disabled, title, onCommit }: { value: string; disabled: boolean; title: string; onCommit: (c: string) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const commit = useRef(onCommit)
  commit.current = onCommit
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onChange = () => el.value.toLowerCase() !== value.toLowerCase() && commit.current(el.value)
    el.addEventListener('change', onChange)
    return () => el.removeEventListener('change', onChange)
  }, [value])
  return <input ref={ref} type="color" defaultValue={value} key={value} disabled={disabled} title={title} />
}
