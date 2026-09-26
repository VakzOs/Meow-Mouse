import { useEffect, useState } from 'react'
import { diffBackup, parseBackup, type Backup, type Change } from './fusion/backup'
import type { FeinmannF01, FusionSnapshot } from './fusion/device'
import { LIMITS, POLLING_TO_BYTE } from './fusion/protocol'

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
        <DebounceInput
          value={snap.debounceMs}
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

function DebounceInput({ value, disabled, onCommit }: { value: number; disabled: boolean; onCommit: (v: number) => void }) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  return (
    <div className="range">
      <input
        type="range"
        min={LIMITS.debounce.min}
        max={LIMITS.debounce.max}
        value={v}
        disabled={disabled}
        onChange={(e) => setV(Number(e.target.value))}
        onPointerUp={() => v !== value && onCommit(v)}
        onKeyUp={() => v !== value && onCommit(v)}
      />
      <span>{v} ms</span>
    </div>
  )
}
