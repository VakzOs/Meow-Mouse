import { useEffect, useState } from 'react'
import { desktop } from '../desktop'
import type { BibimbapData, MouseView } from '../model'
import { NORDIC_DEBOUNCE_MAX, NORDIC_DPI_MAX, NORDIC_DPI_MIN, NORDIC_DPI_STEP, NORDIC_MAX_STAGES, NORDIC_RATES, type NordicPatch } from '../protocol/nordic'
import { CloseIcon, Hint, Range, Segmented, Select } from './common'

type Apply = (label: string, patch: NordicPatch) => Promise<boolean>

const SLEEPS = [30, 60, 120, 180, 300, 600, 900, 1800]
const fmtSleep = (s: number) => (s < 60 ? `${s} s` : s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} min`)

/**
 * Pulsar X2 V2 (souris « Nordic » sur le protocole Bibimbap) : réglages
 * modifiables. Chaque changement est écrit puis relu sur la souris.
 */
export default function NordicView({ view, section, busy, maxRate, apply }: { view: MouseView; section: string; busy: boolean; maxRate: number; apply: Apply }) {
  const c = (view.raw as BibimbapData).config
  if (section === 'perf') return <Performance view={view} busy={busy} maxRate={maxRate} apply={apply} />
  if (section === 'power') return <Power c={c} busy={busy} apply={apply} />
  return (
    <section className="card w-560">
      <h2>Pas encore sur la X2 V2</h2>
      <p className="muted small" style={{ padding: '0 20px 16px', margin: 0 }}>
        Pour l'instant, PULSAR/VAK règle les DPI, le polling, le capteur, le debounce et la veille de la X2 V2 (pages Performance et Énergie).
      </p>
    </section>
  )
}

function Performance({ view, busy, maxRate, apply }: { view: MouseView; busy: boolean; maxRate: number; apply: Apply }) {
  const c = (view.raw as BibimbapData).config
  const real = view.dpi.stages.map((s) => s.x)
  const realActive = view.dpi.active ?? 0
  const [dpis, setDpis] = useState(real)
  const [active, setActive] = useState(realActive)
  useEffect(() => {
    setDpis(view.dpi.stages.map((s) => s.x))
    setActive(view.dpi.active ?? 0)
  }, [view.dpi])

  const dirty = active !== realActive || dpis.length !== real.length || dpis.some((d, i) => d !== real[i])
  const invalid = dpis.find((d) => !Number.isInteger(d) || d < NORDIC_DPI_MIN || d > NORDIC_DPI_MAX || d % NORDIC_DPI_STEP)
  const onlyActive = dpis.length === real.length && dpis.every((d, i) => d === real[i])
  const applyDpis = () => (onlyActive ? apply('Palier actif', { active }) : apply('Paliers DPI', { stages: dpis, active }))

  const rates = Object.keys(NORDIC_RATES).map(Number).filter((hz) => hz <= maxRate).sort((a, b) => a - b)
  const toggles = [
    { key: 'motionSync' as const, label: 'Motion Sync', on: c.motionSync, hint: "Synchronise les envois de la souris avec le capteur : mouvement plus régulier, au prix d'environ 1 ms de latence." },
    { key: 'angleSnap' as const, label: 'Angle snapping', on: c.angleSnapping, hint: 'Redresse les mouvements presque droits en lignes droites. Déconseillé en jeu.' },
    { key: 'ripple' as const, label: 'Ripple control', on: c.ripple, hint: "Lisse le « bruit » du capteur à très haut DPI, ajoute un tout petit délai." },
  ]

  return (
    <div className="grid-perf">
      <section className="card">
        <div className="card-head">
          <h2>
            Paliers DPI
            <Hint text="Sensibilité du capteur. Le bouton DPI de la souris passe d'un palier à l'autre ; le bouton radio choisit le palier actif." />
          </h2>
          <span className="small muted">
            {NORDIC_DPI_MIN} – {NORDIC_DPI_MAX}, par pas de {NORDIC_DPI_STEP}
          </span>
        </div>
        {dpis.map((d, i) => {
          const cur = active === i
          return (
            <div key={i} className={`dpi-row ${cur ? 'cur' : ''}`}>
              <input type="radio" name="nstage" checked={cur} disabled={busy} onChange={() => setActive(i)} aria-label={`Palier ${i + 1} actif`} />
              <span className="chip" style={{ background: view.dpi.stages[i]?.color ?? 'transparent' }} />
              <input
                className="num"
                type="number"
                min={NORDIC_DPI_MIN}
                max={NORDIC_DPI_MAX}
                step={NORDIC_DPI_STEP}
                value={Number.isNaN(d) ? '' : d}
                disabled={busy}
                style={{ fontWeight: cur ? 600 : 400 }}
                aria-label={`DPI du palier ${i + 1}`}
                onChange={(e) => setDpis(dpis.map((x, j) => (j === i ? e.target.valueAsNumber : x)))}
              />
              <span className="tag-on">{cur ? 'ACTIF' : ''}</span>
              <button
                className="icon-btn"
                disabled={busy || dpis.length <= 1}
                aria-label={`Supprimer le palier ${i + 1}`}
                onClick={() => {
                  const next = dpis.filter((_, j) => j !== i)
                  setDpis(next)
                  if (active >= next.length) setActive(next.length - 1)
                  else if (active > i) setActive(active - 1)
                }}
              >
                <CloseIcon />
              </button>
            </div>
          )
        })}
        <div className="card-foot">
          {invalid !== undefined ? (
            <span className="small" style={{ color: 'var(--bad)' }}>
              {Number.isNaN(invalid) ? 'Valeur manquante' : `${invalid} : entre ${NORDIC_DPI_MIN} et ${NORDIC_DPI_MAX}, par pas de ${NORDIC_DPI_STEP}`}
            </span>
          ) : (
            <span className="small muted">Le bouton radio choisit le palier actif.</span>
          )}
          <div className="inline">
            <button
              className="btn"
              disabled={busy || dpis.length >= NORDIC_MAX_STAGES}
              onClick={() => setDpis([...dpis, Math.min(NORDIC_DPI_MAX, (dpis.at(-1) ?? 800) * 2)])}
            >
              + Palier{dpis.length >= NORDIC_MAX_STAGES ? ` (${NORDIC_MAX_STAGES} max)` : ''}
            </button>
            <button className="btn" disabled={busy || !dirty || invalid !== undefined} onClick={() => void applyDpis()}>
              Appliquer les DPI
            </button>
          </div>
        </div>
      </section>

      <div className="stack">
        <section className="card card-pad">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
              Polling Rate
              <Hint text={`Nombre d'envois par seconde. ${maxRate} Hz au maximum sur cette connexion.`} />
            </h2>
            <span style={{ fontSize: 13, color: 'var(--text2)' }}>{c.reportRate || '—'} Hz</span>
          </div>
          <Segmented
            label="Polling Rate"
            className="poll"
            options={rates.map((hz) => ({ value: hz, label: hz >= 1000 ? `${hz / 1000}K` : String(hz) }))}
            value={c.reportRate || null}
            disabled={busy}
            onPick={(hz) => void apply('Polling', { reportRate: hz })}
          />
          {!desktop && (
            <p className="small muted" style={{ margin: '10px 0 0' }}>
              Le dongle redémarre à chaque changement : dans la page web, il faudra ensuite cliquer sur « Reconnecter la souris ».
            </p>
          )}
        </section>

        <section className="card">
          <h2>Capteur</h2>
          <div className="row">
            <span>
              LOD
              <Hint text="Hauteur à partir de laquelle le capteur arrête de suivre quand tu soulèves la souris." />
            </span>
            <Segmented
              label="LOD"
              className="inline"
              options={[
                { value: 1, label: '1 mm' },
                { value: 2, label: '2 mm' },
              ]}
              value={c.lod.valid ? c.lod.value : null}
              disabled={busy}
              onPick={(v) => void apply('LOD', { lod: v })}
            />
          </div>
          {toggles.map((t) => (
            <div key={t.key} className="row">
              <span>
                {t.label}
                <Hint text={t.hint} />
              </span>
              <input
                className="sw"
                type="checkbox"
                aria-label={t.label}
                checked={t.on.valid && !!t.on.value}
                disabled={busy || !t.on.valid}
                onChange={(e) => void apply(t.label, { [t.key]: e.target.checked })}
              />
            </div>
          ))}
        </section>
      </div>
    </div>
  )
}

function Power({ c, busy, apply }: { c: BibimbapData['config']; busy: boolean; apply: Apply }) {
  const sleep = c.sleepTime.valid ? c.sleepTime.value * 10 : null
  const options = sleep && !SLEEPS.includes(sleep) ? [...SLEEPS, sleep].sort((a, b) => a - b) : SLEEPS
  return (
    <div className="grid-2">
      <section className="card">
        <h2>Énergie</h2>
        <div className="row">
          <span>
            Veille après
            <Hint text="Temps sans bouger avant que la souris se mette en veille. Plus court, la batterie dure plus longtemps." />
          </span>
          <Select label="Veille après" value={sleep ?? ''} disabled={busy || sleep === null} onChange={(v) => void apply('Veille', { sleepSec: Number(v) })}>
            {options.map((s) => (
              <option key={s} value={s}>
                {fmtSleep(s)}
              </option>
            ))}
          </Select>
        </div>
        <div className="row">
          <span>
            Debounce
            <Hint text="Délai d'anti-rebond des clics. Plus bas, les clics sont plus rapides ; trop bas, un clic peut compter double." />
          </span>
          <div className="inline">
            <Range
              value={c.debounce.valid ? c.debounce.value : 0}
              min={0}
              max={NORDIC_DEBOUNCE_MAX}
              width={200}
              disabled={busy || !c.debounce.valid}
              format={(v) => `${v} ms`}
              onCommit={(v) => void apply('Debounce', { debounce: v })}
            />
          </div>
        </div>
      </section>
    </div>
  )
}
