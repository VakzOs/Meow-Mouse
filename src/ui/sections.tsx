import { useEffect, useState } from 'react'
import type { FeinmannF01, FusionSnapshot } from '../fusion/device'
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
  describe,
  isMacroType,
  type Binding,
} from '../fusion/protocol'
import { CloseIcon, ColorInput, Hint, LockIcon, Range, Segmented, Select } from './common'

/** Écrit un réglage, puis met à jour l'état lu (avec message de résultat). */
export type Apply = <T>(label: string, write: () => Promise<T>, update: (s: FusionSnapshot, v: T) => FusionSnapshot) => Promise<boolean>

export interface SectionProps {
  mouse: FeinmannF01
  snap: FusionSnapshot
  ro: boolean
  busy: boolean
  apply: Apply
}

const profileOf = (s: FusionSnapshot) => (s.activeProfile >= 1 && s.activeProfile <= 6 ? s.activeProfile : 1)

// ── Performance ─────────────────────────────────────────────────────────────

const POLLINGS = Object.keys(POLLING_TO_BYTE).map(Number).sort((a, b) => a - b)
const LODS = Array.from({ length: 14 }, (_, i) => ((7 + i) / 10).toFixed(1))

export function Performance({ mouse, snap, ro, busy, apply }: SectionProps) {
  const profile = profileOf(snap)
  const [dpis, setDpis] = useState(() => snap.dpi.stages.map((s) => s.x))
  const [active, setActive] = useState(snap.dpi.active || 1)
  useEffect(() => {
    setDpis(snap.dpi.stages.map((s) => s.x))
    setActive(snap.dpi.active || 1)
  }, [snap.dpi])
  const off = ro || busy

  const dirty =
    active !== snap.dpi.active || dpis.length !== snap.dpi.stages.length || dpis.some((d, i) => d !== snap.dpi.stages[i]?.x)
  const invalid = dpis.find((d) => !Number.isInteger(d) || d < LIMITS.dpi.min || d > LIMITS.dpi.max || d % LIMITS.dpi.step)
  const onlyActive = active !== snap.dpi.active && dpis.length === snap.dpi.stages.length && dpis.every((d, i) => d === snap.dpi.stages[i]?.x)

  const applyDpis = () =>
    onlyActive
      ? apply('Palier actif', () => mouse.setActiveStage(active, profile), (s, v) => ({ ...s, dpi: { ...s.dpi, active: v } }))
      : apply('Paliers DPI', () => mouse.setDpiStages(dpis, active, profile), (s, v) => ({
          ...s,
          dpi: { active: v.active, count: v.dpis.length, stages: v.dpis.map((x, i) => ({ x, y: x, color: s.dpi.stages[i]?.color ?? null })) },
        }))

  const toggles = [
    { id: 'ms', hint: "Synchronise les envois de la souris avec le capteur : mouvement plus régulier, au prix d'environ 1 ms de latence.", label: 'Motion Sync', on: snap.motionSync, set: (v: boolean) => apply('Motion Sync', () => mouse.setMotionSync(v), (s, r) => ({ ...s, motionSync: r })) },
    { id: 'snap', hint: "Redresse les mouvements presque droits en lignes droites. Pratique pour dessiner, déconseillé en jeu : la visée devient moins précise.", label: 'Angle snapping', on: snap.angleSnap, set: (v: boolean) => apply('Angle snapping', () => mouse.setAngleSnap(v), (s, r) => ({ ...s, angleSnap: r })) },
    { id: 'ripple', hint: "Lisse le « bruit » du capteur à très haut DPI. Utile au-delà d'environ 3200 DPI, ajoute un tout petit délai.", label: 'Ripple control', on: snap.ripple, set: (v: boolean) => apply('Ripple control', () => mouse.setRipple(v), (s, r) => ({ ...s, ripple: r })) },
  ]

  return (
    <div className="grid-perf">
      <section className="card">
        <div className="card-head">
          <h2>
            Paliers DPI
            <Hint text="Sensibilité du capteur. Chaque palier est une vitesse de curseur ; le bouton DPI passe de l'un à l'autre. Le bouton radio choisit le palier actif." />
          </h2>
          <span className="small muted">50 – 32 000, par pas de 10</span>
        </div>
        {dpis.map((d, i) => {
          const cur = active === i + 1
          return (
            <div key={i} className={`dpi-row ${cur ? 'cur' : ''}`}>
              <input type="radio" name="stage" checked={cur} disabled={off} onChange={() => setActive(i + 1)} aria-label={`Palier ${i + 1} actif`} />
              <span className="chip" style={{ background: snap.dpi.stages[i]?.color ?? 'transparent' }} />
              <input
                className="num"
                type="number"
                min={LIMITS.dpi.min}
                max={LIMITS.dpi.max}
                step={LIMITS.dpi.step}
                value={Number.isNaN(d) ? '' : d}
                disabled={off}
                style={{ fontWeight: cur ? 600 : 400 }}
                aria-label={`DPI du palier ${i + 1}`}
                onChange={(e) => setDpis(dpis.map((x, j) => (j === i ? e.target.valueAsNumber : x)))}
              />
              <span className="tag-on">{cur ? 'ACTIF' : ''}</span>
              <button
                className="icon-btn"
                disabled={off || dpis.length <= LIMITS.stages.min}
                aria-label={`Supprimer le palier ${i + 1}`}
                onClick={() => {
                  const next = dpis.filter((_, j) => j !== i)
                  setDpis(next)
                  if (active > next.length) setActive(next.length)
                  else if (active > i + 1) setActive(active - 1)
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
              {Number.isNaN(invalid) ? 'Valeur manquante' : `${invalid} : entre ${LIMITS.dpi.min} et ${LIMITS.dpi.max}, par pas de ${LIMITS.dpi.step}`}
            </span>
          ) : (
            <span className="small muted">Le bouton radio choisit le palier actif.</span>
          )}
          <div className="inline">
            <button
              className="btn"
              disabled={off || dpis.length >= LIMITS.stages.max}
              title={dpis.length >= LIMITS.stages.max ? `${LIMITS.stages.max} paliers au maximum : c'est la limite de la souris (comme dans Fusion2). Modifie ou supprime un palier.` : undefined}
              onClick={() => setDpis([...dpis, Math.min(LIMITS.dpi.max, (dpis.at(-1) ?? 800) * 2)])}
            >
              + Palier{dpis.length >= LIMITS.stages.max ? ` (${LIMITS.stages.max} max)` : ''}
            </button>
            <button className="btn" disabled={off || !dirty || invalid !== undefined} onClick={applyDpis}>
              Appliquer les DPI
            </button>
          </div>
        </div>
      </section>

      <div className="stack">
        <section className="card card-pad">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }} id="h-poll">
              Polling Rate
              <Hint text="Nombre de fois par seconde où la souris envoie sa position au PC. 1000 Hz suffit presque partout ; 2K à 8K réduisent un peu la latence mais consomment plus de batterie et de processeur." />
            </h2>
            <span style={{ fontSize: 13, color: 'var(--text2)' }}>{snap.pollingHz ?? '—'} Hz</span>
          </div>
          <Segmented
            label="Polling Rate"
            className="poll"
            options={POLLINGS.map((hz) => ({ value: hz, label: hz >= 1000 ? `${hz / 1000}K` : String(hz) }))}
            value={snap.pollingHz}
            disabled={off}
            onPick={(hz) => apply('Polling', () => mouse.setPolling(hz), (s, v) => ({ ...s, pollingHz: v }))}
          />
        </section>

        <section className="card">
          <h2>Capteur</h2>
          <div className="row">
            <label htmlFor="lod">
              LOD
              <Hint text="Lift-off distance : hauteur à partir de laquelle le capteur arrête de suivre quand tu soulèves la souris. Plus bas, le curseur ne bouge pas quand tu la repositionnes." />
            </label>
            <Select
              id="lod"
              value={snap.lodMm.toFixed(1)}
              disabled={off}
              onChange={(v) => apply('LOD', () => mouse.setLod(Number(v), profile), (s, r) => ({ ...s, lodMm: r }))}
            >
              {!LODS.includes(snap.lodMm.toFixed(1)) && <option value={snap.lodMm.toFixed(1)}>{snap.lodMm} mm</option>}
              {LODS.map((l) => (
                <option key={l} value={l}>
                  {l} mm
                </option>
              ))}
            </Select>
          </div>
          <div className="row">
            <label htmlFor="deb" className="grow">
              Debounce
              <Hint text="Anti-rebond des clics. Plus bas, les clics sont plus réactifs ; trop bas, risque de doubles-clics parasites (à vérifier dans le Testeur de souris)." />
            </label>
            <Range
              id="deb"
              value={snap.debounceMs}
              min={LIMITS.debounce.min}
              max={LIMITS.debounce.max}
              format={(v) => `${v} ms`}
              disabled={off}
              onCommit={(v) => apply('Debounce', () => mouse.setDebounce(v), (s, r) => ({ ...s, debounceMs: r }))}
            />
          </div>
          {toggles.map((t) => (
            <div key={t.id} className="row">
              <label htmlFor={`t-${t.id}`}>
                {t.label}
                <Hint text={t.hint} />
              </label>
              <input id={`t-${t.id}`} className="sw" type="checkbox" checked={t.on} disabled={off} onChange={() => t.set(!t.on)} />
            </div>
          ))}
        </section>
      </div>
    </div>
  )
}

// ── Boutons ─────────────────────────────────────────────────────────────────

const keyOf = (b: Binding) => b.join(':')

export function Buttons({ mouse, snap, ro, busy, apply }: SectionProps) {
  const profile = profileOf(snap)
  const off = ro || busy
  const factory = snap.buttons.every((x) => DEFAULT_BINDINGS[x.id]?.join(':') === x.raw.join(':'))

  const setButton = (id: number, label: string, binding: Binding) =>
    apply(buttonTitle(label), () => mouse.setButton(id, binding, profile), (s, v) => ({
      ...s,
      buttons: s.buttons.map((x) => (x.id === id ? { ...x, raw: v, binding: describe(v) } : x)),
    }))

  const reset = () =>
    apply(
      "Boutons d'usine",
      async () => {
        for (const x of snap.buttons) {
          const def = DEFAULT_BINDINGS[x.id]
          if (def && def.join(':') !== x.raw.join(':')) await mouse.setButton(x.id, def, profile)
        }
        return true
      },
      (s) => ({ ...s, buttons: s.buttons.map((x) => (DEFAULT_BINDINGS[x.id] ? { ...x, raw: DEFAULT_BINDINGS[x.id], binding: describe(DEFAULT_BINDINGS[x.id]) } : x)) }),
    )

  const [unlocked, setUnlocked] = useState(mouse.leftClickUnlocked)
  const toggleUnlock = () => {
    if (!unlocked && !window.confirm(
      "Déverrouiller le clic gauche ?\n\nSi tu le réaffectes par erreur, tu ne pourras plus cliquer. " +
      "En cas de souci : Ctrl + Alt + Maj + R remet tous les boutons d'usine, même fenêtre cachée.")) return
    mouse.leftClickUnlocked = !unlocked
    setUnlocked(!unlocked)
  }

  return (
    <section className="card w-760">
      {BUTTONS.map((b) => {
        const cur = snap.buttons.find((x) => x.id === b.id)
        if (!cur) return null
        if (b.id === LOCKED_BUTTON && !unlocked)
          return (
            <div key={b.id} className="btn-row">
              <span>{b.label}</span>
              <span className="locked">
                <LockIcon />
                {describe(cur.raw)}, verrouillé par sécurité
              </span>
              <span className="code">{cur.raw.join(':')}</span>
            </div>
          )
        return <ButtonRow key={b.id} label={b.label} current={cur.raw} disabled={off} onApply={(bd) => setButton(b.id, b.label, bd)} />
      })}
      <div className="card-foot">
        <label className="small inline" style={{ gap: 8 }}>
          <input className="sw" type="checkbox" checked={unlocked} disabled={busy} onChange={toggleUnlock} />
          Déverrouiller le clic gauche
          <Hint text="Permet de réaffecter le clic gauche. Filet de sécurité : Ctrl + Alt + Maj + R remet tous les boutons d'usine sur le profil actif, même sans pouvoir cliquer et même fenêtre cachée." />
        </label>
        <button className="btn" disabled={off || factory} onClick={reset}>
          Rétablir les boutons d'usine
        </button>
      </div>
    </section>
  )
}

function ButtonRow({ label, current, disabled, onApply }: { label: string; current: Binding; disabled: boolean; onApply: (b: Binding) => void }) {
  const [capturing, setCapturing] = useState(false)
  const [captured, setCaptured] = useState<Binding | null>(null)
  const special = current[0] === 2 || isMacroType(current[0])

  const onKey = (e: React.KeyboardEvent) => {
    e.preventDefault()
    const usage = CODE_TO_HID[e.code]
    if (usage === undefined) return
    const altGr = e.getModifierState('AltGraph')
    const mods =
      (altGr ? MOD_BITS.altGr : (e.ctrlKey ? MOD_BITS.ctrl : 0) | (e.altKey ? MOD_BITS.alt : 0)) |
      (e.shiftKey ? MOD_BITS.shift : 0) |
      (e.metaKey ? MOD_BITS.meta : 0)
    setCaptured([2, mods, usage])
  }

  return (
    <div className="btn-row">
      <label>{label}</label>
      <div className="edit">
        <Select
          value={capturing ? 'kbd' : keyOf(current)}
          disabled={disabled}
          minWidth={240}
          label={label}
          onChange={(v) => {
            if (v === 'kbd') {
              setCapturing(true)
              setCaptured(null)
              return
            }
            setCapturing(false)
            onApply(v.split(':').map(Number) as Binding)
          }}
        >
          {special && <option value={keyOf(current)}>{describe(current)}</option>}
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
            <option value="kbd">Raccourci clavier…</option>
          </optgroup>
        </Select>
        {capturing && (
          <>
            <input
              className="input"
              autoFocus
              readOnly
              style={{ width: 200, borderColor: 'var(--accent)' }}
              placeholder="Appuie sur la combinaison…"
              value={captured ? describe(captured) : ''}
              onKeyDown={onKey}
            />
            <button className="btn" disabled={disabled || !captured} onClick={() => { if (captured) { onApply(captured); setCapturing(false) } }}>
              Appliquer
            </button>
            <button className="btn ghost" onClick={() => setCapturing(false)}>
              Annuler
            </button>
          </>
        )}
      </div>
      <span className="code">{current.join(':')}</span>
    </div>
  )
}

// ── Éclairage ───────────────────────────────────────────────────────────────

export function Lighting({ mouse, snap, ro, busy, apply }: SectionProps) {
  const profile = profileOf(snap)
  const off = ro || busy
  return (
    <div className="grid-2">
      <section className="card">
        <h2>
          Effet
          <Hint text="Comportement de la LED : éteinte, couleur fixe ou respiration (la lumière monte et descend doucement)." />
        </h2>
        <div style={{ padding: '8px 20px 16px' }}>
          <Segmented
            label="Effet LED"
            className="big"
            options={Object.entries(LED_EFFECTS).map(([code, name]) => ({ value: Number(code), label: name }))}
            value={snap.led.effectCode}
            disabled={off}
            onPick={(code) =>
              apply('Effet LED', () => mouse.setLed({ effectCode: code }, profile), (s, v) => ({
                ...s,
                led: { ...s.led, effectCode: v.effectCode, effect: LED_EFFECTS[v.effectCode], breatheSpeed: v.breatheSpeed },
              }))
            }
          />
        </div>
        <div className="row">
          <label htmlFor="bright" className="grow">
            Luminosité
            <Hint text="Intensité de la LED. Plus bas, un peu plus d'autonomie." />
          </label>
          <Range
            id="bright"
            value={Math.max(0, snap.led.brightness)}
            min={LIMITS.brightness.min}
            max={LIMITS.brightness.max}
            width={160}
            format={(v) => `${Math.round((v / 255) * 100)} %`}
            disabled={off || snap.led.brightness < 0}
            onCommit={(v) => apply('Luminosité', () => mouse.setBrightness(v, profile), (s, r) => ({ ...s, led: { ...s.led, brightness: r } }))}
          />
        </div>
        {snap.led.effectCode === 2 && (
          <div className="row">
            <label htmlFor="speed" className="grow">
              Vitesse de respiration
              <Hint text="Rythme de l'effet respiration : plus haut, la lumière pulse plus vite." />
            </label>
            <Range
              id="speed"
              value={snap.led.breatheSpeed}
              min={LIMITS.breatheSpeed.min}
              max={LIMITS.breatheSpeed.max}
              width={160}
              format={(v) => `${v} %`}
              disabled={off}
              onCommit={(v) => apply('Vitesse de respiration', () => mouse.setLed({ breatheSpeed: v }, profile), (s, r) => ({ ...s, led: { ...s.led, breatheSpeed: r.breatheSpeed } }))}
            />
          </div>
        )}
      </section>

      <section className="card">
        <h2>
          Couleur par palier DPI
          <Hint text="Couleur affichée par la LED quand ce palier DPI est actif : tu vois d'un coup d'œil ta sensibilité." />
        </h2>
        {snap.dpi.stages.map((st, i) => (
          <div key={i} className="row" style={{ minHeight: 48 }}>
            <span style={{ display: 'flex', gap: 10, alignItems: 'baseline' }}>
              <span className="muted small">N° {i + 1}</span>
              <span>{st.x}</span>
            </span>
            <ColorInput
              value={st.color ?? '#000000'}
              disabled={off}
              label={`Couleur LED du palier ${i + 1}`}
              onCommit={(c) =>
                apply(`Couleur du palier ${i + 1}`, () => mouse.setStageColor(i + 1, c, profile), (s, v) => ({
                  ...s,
                  dpi: { ...s.dpi, stages: s.dpi.stages.map((x, j) => (j === i ? { ...x, color: v } : x)) },
                }))
              }
            />
          </div>
        ))}
      </section>
    </div>
  )
}

// ── Énergie ─────────────────────────────────────────────────────────────────

const SLEEPS = [30, 60, 120, 180, 300, 600, 900]
const fmtSleep = (s: number) => (s < 60 ? `${s} s` : `${s / 60} min`)

export function Power({ mouse, snap, ro, busy, apply }: SectionProps) {
  const off = ro || busy
  const ecos = Array.from({ length: 11 }, (_, i) => i * 5)
  if (!ecos.includes(snap.lowPowerThreshold) && snap.lowPowerThreshold >= 0) ecos.push(snap.lowPowerThreshold)
  ecos.sort((a, b) => a - b)
  return (
    <section className="card w-560">
      <div className="row" style={{ borderTop: 'none', minHeight: 56 }}>
        <label htmlFor="sleep">
          Veille après
          <Hint text="Durée sans mouvement avant la mise en veille de la souris. Elle se réveille dès que tu la bouges ou cliques." />
        </label>
        <Select
          id="sleep"
          minWidth={140}
          value={snap.powerSavingSeconds}
          disabled={off}
          onChange={(v) => apply('Veille', () => mouse.setPowerSaving(Number(v)), (s, r) => ({ ...s, powerSavingSeconds: r }))}
        >
          {!SLEEPS.includes(snap.powerSavingSeconds) && <option value={snap.powerSavingSeconds}>{fmtSleep(snap.powerSavingSeconds)}</option>}
          {SLEEPS.map((s) => (
            <option key={s} value={s}>
              {fmtSleep(s)}
            </option>
          ))}
        </Select>
      </div>
      <div className="row" style={{ minHeight: 56 }}>
        <label htmlFor="eco">
          Mode économie sous
          <Hint text="Sous ce niveau de batterie, la souris réduit sa consommation pour tenir plus longtemps." />
        </label>
        <Select
          id="eco"
          minWidth={140}
          value={snap.lowPowerThreshold}
          disabled={off}
          onChange={(v) => apply('Mode économie', () => mouse.setLowPowerThreshold(Number(v)), (s, r) => ({ ...s, lowPowerThreshold: r }))}
        >
          {ecos.map((p) => (
            <option key={p} value={p}>
              {p === 0 ? 'désactivé' : `${p} %`}
            </option>
          ))}
        </Select>
      </div>
    </section>
  )
}
