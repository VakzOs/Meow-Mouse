import { useEffect, useState } from 'react'
import { desktop } from '../desktop'
import { ATK_3955_LIMITS, ATK_DEBOUNCES, ATK_LOD, ATK_SLEEPS, atkLodMm } from '../protocol/atk'
import type { BibimbapData, MouseView } from '../model'
import { CODE_TO_HID, MOD_BITS, hidKeyName } from '../fusion/protocol'
import {
  NORDIC_BRIGHTNESS,
  NORDIC_BUTTONS,
  NORDIC_DEBOUNCE_MAX,
  NORDIC_DPI_MAX,
  NORDIC_DPI_MIN,
  NORDIC_DPI_STEP,
  NORDIC_FACTORY_BUTTONS,
  NORDIC_LED_SPEED,
  NORDIC_MAX_STAGES,
  NORDIC_RATES,
  NORDIC_MACRO_HELD,
  NORDIC_MACRO_MAX_EVENTS,
  NORDIC_MACRO_NAME_MAX,
  NORDIC_MACRO_TOGGLE,
  NordicMouse,
  encodeNordicMacro,
  macroToNordic,
  nordicToMacro,
  type NordicBinding,
  type NordicMacro,
  type NordicPatch,
} from '../protocol/nordic'
import { Editor, type Draft } from './Macros'
import { CloseIcon, ColorInput, Hint, LockIcon, Range, Segmented, Select } from './common'

type Apply = (label: string, patch: NordicPatch) => Promise<boolean>

const SLEEPS = [30, 60, 120, 180, 300, 600, 900, 1800]
const fmtSleep = (s: number) => (s < 60 ? `${s} s` : s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} min`)

/**
 * Pulsar X2 V2 (souris « Nordic » sur le protocole Bibimbap) : réglages
 * modifiables. Chaque changement est écrit puis relu sur la souris.
 */
export default function NordicView({ view, section, busy, maxRate, apply, atk = false }: { view: MouseView; section: string; busy: boolean; maxRate: number; apply: Apply; atk?: boolean }) {
  const c = (view.raw as BibimbapData).config
  if (section === 'perf') return <Performance view={view} busy={busy} maxRate={maxRate} apply={apply} atk={atk} />
  if (section === 'power') return <Power c={c} busy={busy} apply={apply} sleeps={atk ? ATK_SLEEPS : SLEEPS} />
  if (section === 'btns' && c.nordicButtons) return <Buttons current={c.nordicButtons} busy={busy} apply={apply} />
  if (section === 'led' && c.nordicLed) return <Lighting view={view} busy={busy} apply={apply} />
  if (section === 'macros' && c.nordicButtons && c.nordicMacros) return <Macros buttons={c.nordicButtons} macros={c.nordicMacros} busy={busy} apply={apply} />
  return (
    <section className="card w-560">
      <h2>Pas encore sur la X2 V2</h2>
      <p className="muted small" style={{ padding: '0 20px 16px', margin: 0 }}>
        Pour l'instant, MEOW/MOUSE règle les DPI, le polling, le capteur, les boutons, le témoin DPI, les macros, le debounce et la veille de la X2 V2.
      </p>
    </section>
  )
}

// ── Éclairage ──────────────────────────────────────────────────────────────

function Lighting({ view, busy, apply }: { view: MouseView; busy: boolean; apply: Apply }) {
  const led = (view.raw as BibimbapData).config.nordicLed!
  const on = led.on.valid && led.on.value === 1
  const effect = !on ? 'off' : led.effect.value === 2 ? 'breathe' : 'steady'
  // Cran de luminosité le plus proche de la valeur lue.
  const step = NORDIC_BRIGHTNESS.reduce((best, v, i) => (Math.abs(v - led.brightness.value) < Math.abs(NORDIC_BRIGHTNESS[best] - led.brightness.value) ? i : best), 0)
  return (
    <div className="grid-2">
      <section className="card">
        <h2>
          Témoin DPI
          <Hint text="La X2 V2 n'a qu'un témoin lumineux : il prend la couleur du palier DPI actif. Ici, son effet : éteint, fixe ou respiration (la lumière monte et descend doucement)." />
        </h2>
        <div style={{ padding: '8px 20px 16px' }}>
          <Segmented
            label="Effet LED"
            className="big"
            options={[
              { value: 'off', label: 'Éteinte' },
              { value: 'steady', label: 'Fixe' },
              { value: 'breathe', label: 'Respiration' },
            ]}
            value={effect}
            disabled={busy}
            onPick={(v) => void apply('Effet LED', v === 'off' ? { led: { on: false } } : { led: { breathing: v === 'breathe', on: true } })}
          />
        </div>
        <div className="row">
          <span>
            Luminosité
            <Hint text="Intensité du témoin, en 10 crans comme dans le logiciel Pulsar. Plus bas, un peu plus d'autonomie." />
          </span>
          <Range
            value={step + 1}
            min={1}
            max={NORDIC_BRIGHTNESS.length}
            width={160}
            format={(v) => `${v * 10} %`}
            disabled={busy || !led.brightness.valid}
            onCommit={(v) => void apply('Luminosité', { led: { brightness: NORDIC_BRIGHTNESS[v - 1] } })}
          />
        </div>
        {effect === 'breathe' && (
          <div className="row">
            <span>
              Vitesse de respiration
              <Hint text="Rythme de l'effet respiration : plus haut, la lumière pulse plus vite." />
            </span>
            <Range
              value={led.speed.valid ? led.speed.value : 3}
              min={NORDIC_LED_SPEED.min}
              max={NORDIC_LED_SPEED.max}
              width={160}
              format={(v) => `${v} / ${NORDIC_LED_SPEED.max}`}
              disabled={busy}
              onCommit={(v) => void apply('Vitesse de respiration', { led: { speed: v } })}
            />
          </div>
        )}
      </section>

      <section className="card">
        <h2>
          Couleur par palier DPI
          <Hint text="Couleur prise par le témoin quand ce palier DPI est actif." />
        </h2>
        {view.dpi.stages.map((st, i) => (
          <div key={i} className="row" style={{ minHeight: 48 }}>
            <span style={{ display: 'flex', gap: 10, alignItems: 'baseline' }}>
              <span className="muted small">N° {i + 1}</span>
              <span>{st.x}</span>
            </span>
            <ColorInput
              value={st.color ?? '#000000'}
              disabled={busy}
              label={`Couleur du palier ${i + 1}`}
              onCommit={(col) => void apply(`Couleur du palier ${i + 1}`, { stageColors: [{ stage: i, color: col }] })}
            />
          </div>
        ))}
      </section>
    </div>
  )
}

// ── Macros ─────────────────────────────────────────────────────────────────
// Une macro par bouton : elle est écrite dans l'emplacement du bouton, qui la
// joue ensuite. Le bouton gauche n'en reçoit pas (verrouillé).

const repeatText = (r: number) => (r === NORDIC_MACRO_HELD ? 'tant que maintenu' : r === NORDIC_MACRO_TOGGLE ? "jusqu'au prochain appui" : r === 1 ? 'une fois' : `${r} fois`)

function Macros({ buttons, macros, busy, apply }: { buttons: NordicBinding[]; macros: (NordicMacro | null)[]; busy: boolean; apply: Apply }) {
  const slots = NORDIC_BUTTONS.filter((b) => b.slot > 0)
  const [slot, setSlot] = useState(() => slots.find((b) => buttons[b.slot].kind === 'macro')?.slot ?? 3)
  const b = NORDIC_BUTTONS[slot]
  const cur = buttons[slot]
  const saved = cur.kind === 'macro' ? macros[slot] : null
  const editable = saved ? nordicToMacro(saved.events) : null
  const fresh = (): Draft => ({ id: slot, name: saved?.name ?? `Macro ${b.label}`, events: editable ?? [], saved: !!saved })
  const [draft, setDraft] = useState<Draft>(fresh)
  const [repeat, setRepeat] = useState(cur.kind === 'macro' ? cur.repeat : 1)
  useEffect(() => {
    setDraft(fresh())
    setRepeat(cur.kind === 'macro' ? cur.repeat : 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot, JSON.stringify(saved), cur.kind === 'macro' ? cur.repeat : -1]) // pas à chaque relecture : seulement si la macro change

  const mode = repeat === NORDIC_MACRO_HELD ? 'held' : repeat === NORDIC_MACRO_TOGGLE ? 'toggle' : 'count'
  const measure = (events: Draft['events']) => {
    const ev = macroToNordic(events)
    const text = `${ev.length} / ${NORDIC_MACRO_MAX_EVENTS} événements`
    try {
      encodeNordicMacro({ name: draft.name || 'x', events: ev })
      const held = new Set<number>()
      for (const e of events) if (e.kind === 'down') held.add(e.key)
      else if (e.kind === 'up') held.delete(e.key)
      return { text, error: held.size ? 'Une ou plusieurs touches ne sont jamais relâchées' : null }
    } catch (e) {
      return { text, error: e instanceof Error ? e.message : String(e) }
    }
  }

  return (
    <div className="macro-grid">
      <section className="card">
        <div className="card-head">
          <h2>
            Macros par bouton
            <Hint text="Sur la X2 V2, chaque bouton garde sa propre macro dans la souris : elle marche sans l'appli, sur n'importe quel PC." />
          </h2>
        </div>
        {slots.map((x) => (
          <button key={x.slot} className="macro-item" aria-current={slot === x.slot} onClick={() => setSlot(x.slot)}>
            {x.label}
            <span className="size">{buttons[x.slot].kind === 'macro' ? macros[x.slot]?.name ?? 'macro illisible' : '—'}</span>
          </button>
        ))}
      </section>

      {saved && !editable ? (
        <section className="card card-pad">
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>
            La macro « {saved.name} » de ce bouton contient des clics ou des mouvements de souris : l'éditeur ne gère que le clavier. Elle reste intacte tant que tu ne la remplaces pas.
          </p>
          <button className="btn" style={{ marginTop: 12 }} disabled={busy} onClick={() => setDraft({ id: slot, name: saved.name, events: [], saved: false })}>
            La remplacer par une macro clavier
          </button>
        </section>
      ) : (
        <Editor
          key={slot}
          draft={draft}
          disabled={busy}
          title={`Macro du bouton : ${b.label}`}
          measure={measure}
          maxNameChars={NORDIC_MACRO_NAME_MAX}
          recordModifiers
          writeLabel={saved ? 'Écrire sur le bouton' : 'Écrire et affecter au bouton'}
          deleteLabel="Retirer (bouton d'usine)"
          onChange={setDraft}
          onDelete={() => {
            if (!window.confirm(`Retirer la macro du bouton « ${b.label} » ? Il reprend son action d'usine.`)) return
            void apply(`${b.label} : bouton d'usine`, { buttons: [{ slot, binding: NORDIC_FACTORY_BUTTONS[slot] }] })
          }}
          onWrite={(d) => void apply(`Macro « ${d.name.trim()} »`, { macro: { slot, macro: { name: d.name.trim(), events: macroToNordic(d.events) }, repeat } })}
          extra={
            <div className="inline small">
              <span className="muted">Jouer</span>
              {mode === 'count' ? (
                <input
                  className="input num"
                  type="number"
                  min={1}
                  max={250}
                  value={repeat}
                  disabled={busy}
                  aria-label="Nombre de répétitions"
                  style={{ width: 72, height: 30 }}
                  onChange={(e) => setRepeat(Math.min(250, Math.max(1, e.target.valueAsNumber || 1)))}
                />
              ) : (
                <button className="btn ghost" disabled={busy} onClick={() => setRepeat(1)}>
                  {repeatText(repeat)} : repasser en « N fois »
                </button>
              )}
              <span className="muted">fois</span>
              <Hint text="La X2 V2 ne gère que « N fois » (1 à 250). Les modes « tant que maintenu » et « jusqu'au prochain appui » du pilote web Pulsar ne sont pas pris en compte par son firmware : la séquence n'est jouée qu'une fois." />
              {cur.kind === 'macro' && repeat !== cur.repeat && <span className="muted">(à écrire : actuellement {repeatText(cur.repeat)})</span>}
            </div>
          }
        />
      )}
    </div>
  )
}

// ── Boutons ────────────────────────────────────────────────────────────────

const CHOICES: { value: string; label: string; binding: NordicBinding }[] = [
  { value: 'm1', label: 'Clic gauche', binding: { kind: 'mouse', mask: NordicMouse.left } },
  { value: 'm2', label: 'Clic droit', binding: { kind: 'mouse', mask: NordicMouse.right } },
  { value: 'm4', label: 'Clic molette', binding: { kind: 'mouse', mask: NordicMouse.middle } },
  { value: 'm8', label: 'Précédent', binding: { kind: 'mouse', mask: NordicMouse.back } },
  { value: 'm16', label: 'Suivant', binding: { kind: 'mouse', mask: NordicMouse.forward } },
  { value: 'dpi', label: 'Changement de DPI', binding: { kind: 'dpi' } },
  { value: 'off', label: 'Désactivé', binding: { kind: 'off' } },
]

const valueOf = (b: NordicBinding) =>
  b.kind === 'mouse' ? `m${b.mask}` : b.kind === 'key' ? `k${b.mods}:${b.key}` : b.kind === 'macro' ? `macro:${b.repeat}` : b.kind === 'raw' ? `r${b.mode}:${b.a1}:${b.a2}` : b.kind

const MOD_NAMES: [number, string][] = [
  [0x01, 'Ctrl'], [0x02, 'Maj'], [0x04, 'Alt'], [0x08, 'Win'],
  [0x10, 'Ctrl droit'], [0x20, 'Maj droite'], [0x40, 'AltGr'], [0x80, 'Win droit'],
]

export function describeNordic(b: NordicBinding): string {
  switch (b.kind) {
    case 'key':
      return [...MOD_NAMES.filter(([bit]) => b.mods & bit).map(([, n]) => n), hidKeyName(b.key)].join(' + ')
    case 'macro':
      return `Macro (${repeatText(b.repeat)})`
    case 'raw':
      return `Action inconnue (${b.mode}:${b.a1}:${b.a2})`
    default:
      return CHOICES.find((c) => c.value === valueOf(b))?.label ?? valueOf(b)
  }
}

const same = (a: NordicBinding, b: NordicBinding) => valueOf(a) === valueOf(b)

function Buttons({ current, busy, apply }: { current: NordicBinding[]; busy: boolean; apply: Apply }) {
  const [unlocked, setUnlocked] = useState(false)
  const factory = current.every((b, i) => same(b, NORDIC_FACTORY_BUTTONS[i]))
  const set = (slot: number, label: string, binding: NordicBinding) => void apply(label, { buttons: [{ slot, binding }] })
  const toggleUnlock = () => {
    if (!unlocked && !window.confirm("Déverrouiller le bouton gauche ?\n\nSi tu lui retires le clic gauche par erreur, tu ne pourras plus cliquer avec la souris (le clavier et le pavé tactile restent utilisables pour revenir ici).")) return
    setUnlocked(!unlocked)
  }
  const reset = () =>
    void apply("Boutons d'usine", {
      buttons: NORDIC_FACTORY_BUTTONS.map((binding, slot) => ({ slot, binding })).filter((b) => !same(b.binding, current[b.slot])),
    })

  return (
    <section className="card w-760">
      {NORDIC_BUTTONS.map((b) => {
        const cur = current[b.slot]
        if (b.slot === 0 && !unlocked)
          return (
            <div key={b.slot} className="btn-row">
              <span>{b.label}</span>
              <span className="locked">
                <LockIcon />
                {describeNordic(cur)}, verrouillé par sécurité
              </span>
              <span className="code">{valueOf(cur)}</span>
            </div>
          )
        return <ButtonRow key={b.slot} label={b.label} current={cur} disabled={busy} onApply={(bd) => set(b.slot, b.label, bd)} />
      })}
      <div className="card-foot">
        <label className="small inline" style={{ gap: 8 }}>
          <input className="sw" type="checkbox" checked={unlocked} disabled={busy} onChange={toggleUnlock} />
          Déverrouiller le bouton gauche
        </label>
        <button className="btn" disabled={busy || factory} onClick={reset}>
          Rétablir les boutons d'usine
        </button>
      </div>
    </section>
  )
}

function ButtonRow({ label, current, disabled, onApply }: { label: string; current: NordicBinding; disabled: boolean; onApply: (b: NordicBinding) => void }) {
  const [capturing, setCapturing] = useState(false)
  const [captured, setCaptured] = useState<NordicBinding | null>(null)
  const special = current.kind === 'key' || current.kind === 'raw' || current.kind === 'macro'

  const onKey = (e: React.KeyboardEvent) => {
    e.preventDefault()
    const key = CODE_TO_HID[e.code]
    if (key === undefined) return
    const altGr = e.getModifierState('AltGraph')
    const mods =
      (altGr ? MOD_BITS.altGr : (e.ctrlKey ? MOD_BITS.ctrl : 0) | (e.altKey ? MOD_BITS.alt : 0)) | (e.shiftKey ? MOD_BITS.shift : 0) | (e.metaKey ? MOD_BITS.meta : 0)
    setCaptured({ kind: 'key', mods, key })
  }

  return (
    <div className="btn-row">
      <label>{label}</label>
      <div className="edit">
        <Select
          value={capturing ? 'kbd' : valueOf(current)}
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
            const c = CHOICES.find((x) => x.value === v)
            if (c) onApply(c.binding)
          }}
        >
          {special && <option value={valueOf(current)}>{describeNordic(current)}</option>}
          <optgroup label="Souris">
            {CHOICES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </optgroup>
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
              value={captured ? describeNordic(captured) : ''}
              onKeyDown={onKey}
            />
            <button
              className="btn"
              disabled={disabled || !captured}
              onClick={() => {
                if (captured) {
                  onApply(captured)
                  setCapturing(false)
                }
              }}
            >
              Appliquer
            </button>
            <button className="btn ghost" onClick={() => setCapturing(false)}>
              Annuler
            </button>
          </>
        )}
      </div>
      <span className="code">{valueOf(current)}</span>
    </div>
  )
}

function Performance({ view, busy, maxRate, apply, atk }: { view: MouseView; busy: boolean; maxRate: number; apply: Apply; atk: boolean }) {
  // ATK (capteur 3955 Master) : autres limites de DPI, et pas de LOD (codé autrement, pas encore géré).
  const lim = atk ? ATK_3955_LIMITS : { min: NORDIC_DPI_MIN, max: NORDIC_DPI_MAX, step: NORDIC_DPI_STEP, stages: NORDIC_MAX_STAGES }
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
  const invalid = dpis.find((d) => !Number.isInteger(d) || d < lim.min || d > lim.max || d % lim.step)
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
            {lim.min} – {lim.max}, par pas de {lim.step}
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
                min={lim.min}
                max={lim.max}
                step={lim.step}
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
              {Number.isNaN(invalid) ? 'Valeur manquante' : `${invalid} : entre ${lim.min} et ${lim.max}, par pas de ${lim.step}`}
            </span>
          ) : (
            <span className="small muted">Le bouton radio choisit le palier actif.</span>
          )}
          <div className="inline">
            <button
              className="btn"
              disabled={busy || dpis.length >= lim.stages}
              onClick={() => setDpis([...dpis, Math.min(lim.max, (dpis.at(-1) ?? 800) * 2)])}
            >
              + Palier{dpis.length >= lim.stages ? ` (${lim.stages} max)` : ''}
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
          {atk && (
            <div className="row">
              <span>
                LOD
                <Hint text="Hauteur à partir de laquelle le capteur arrête de suivre quand tu soulèves la souris." />
              </span>
              <Select label="LOD" value={c.lod.valid ? c.lod.value : ''} disabled={busy || !c.lod.valid} onChange={(v) => void apply('LOD', { lod: Number(v) })}>
                {Array.from({ length: ATK_LOD.max - ATK_LOD.min + 1 }, (_, i) => ATK_LOD.min + i).map((v) => (
                  <option key={v} value={v}>
                    {atkLodMm(v).toFixed(1).replace('.', ',')} mm
                  </option>
                ))}
              </Select>
            </div>
          )}
          {!atk && <div className="row">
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
          </div>}
          <div className="row">
            <span>
              Debounce
              <Hint text="Anti-rebond des clics. Plus bas, les clics sont plus réactifs ; trop bas, risque de doubles-clics parasites (à vérifier dans MEOW/TEST)." />
            </span>
            {atk ? (
              <Select label="Debounce" value={c.debounce.valid ? c.debounce.value : ''} disabled={busy || !c.debounce.valid} onChange={(v) => void apply('Debounce', { debounce: Number(v) })}>
                {ATK_DEBOUNCES.map((v) => (
                  <option key={v} value={v}>
                    {v} ms
                  </option>
                ))}
              </Select>
            ) : <div className="inline">
              <Range
                value={c.debounce.valid ? c.debounce.value : 0}
                min={0}
                max={NORDIC_DEBOUNCE_MAX}
                width={200}
                disabled={busy || !c.debounce.valid}
                format={(v) => `${v} ms`}
                onCommit={(v) => void apply('Debounce', { debounce: v })}
              />
            </div>}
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

function Power({ c, busy, apply, sleeps }: { c: BibimbapData['config']; busy: boolean; apply: Apply; sleeps: number[] }) {
  const sleep = c.sleepTime.valid ? c.sleepTime.value * 10 : null
  const options = sleep && !sleeps.includes(sleep) ? [...sleeps, sleep].sort((a, b) => a - b) : sleeps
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
      </section>
    </div>
  )
}
