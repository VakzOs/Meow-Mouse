import { useRef, useState } from 'react'
import { FORMATS, durationMs, importMacroFile, toLua, type FormatId, type ImportResult, type PlayMode } from '../importers/macroFiles'
import { Hint, Segmented, Select } from './common'

const TRIGGERS = [
  { v: 1, label: 'Clic gauche (1)' },
  { v: 2, label: 'Clic droit (2)' },
  { v: 3, label: 'Clic molette (3)' },
  { v: 4, label: 'Latéral arrière (4)' },
  { v: 5, label: 'Latéral avant (5)' },
]

const MODES: { value: PlayMode; label: string }[] = [
  { value: 'hold', label: 'Tant qu’appuyé' },
  { value: 'once', label: 'Une fois' },
  { value: 'toggle', label: 'Bascule' },
]

const HELP: Record<Exclude<FormatId, 'logitech'>, string> = {
  razer: 'Synapse → Macros → « … » → Exporter : fichier .xml (une ou plusieurs macros).',
  corsair: 'iCUE → Profils → Exporter : fichier .cueprofile (toutes ses macros sont proposées).',
  bloody: 'Fichier .amc de Bloody 7 / WorkShop (éditeur Oscar). La partie « à l’appui » est convertie.',
  a4tech: 'Fichier .amc de l’éditeur Oscar (souris A4Tech X7). La partie « à l’appui » est convertie.',
  sharkoon: 'Fichier .amc (Sharkoon Fireglider, même format que Bloody / Oscar).',
}

/** Import d'une macro d'un autre logiciel, convertie en script Lua Logitech. */
export default function ImportMacro({ format, onConvert }: { format: Exclude<FormatId, 'logitech'>; onConvert: (code: string, trigger: number) => void }) {
  const info = FORMATS.find((f) => f.id === format)!
  const input = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<string | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [index, setIndex] = useState(0)
  const [trigger, setTrigger] = useState(1)
  const [mode, setMode] = useState<PlayMode>('hold')

  const load = async (f: File | undefined) => {
    if (!f) return
    setError(null)
    setResult(null)
    try {
      const r = importMacroFile(f.name, await f.text())
      if (!r.macros.length) throw new Error('Aucune macro dans ce fichier.')
      setFile(f.name)
      setResult(r)
      pick(r, 0)
    } catch (e) {
      setFile(f.name)
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  const pick = (r: ImportResult, i: number) => {
    setIndex(i)
    setTrigger(r.macros[i].trigger ?? 1)
    setMode(r.macros[i].mode ?? 'hold')
  }

  const macro = result?.macros[index]
  const moves = macro?.steps.filter((s) => s.t === 'move').length ?? 0
  const keys = macro?.steps.filter((s) => s.t === 'key' || s.t === 'btn').length ?? 0

  return (
    <section className="card">
      <div className="card-head">
        <h2>
          {info.label} <span className="muted small">{info.soft} · {info.ext}</span>
        </h2>
        <input ref={input} type="file" accept={info.ext} hidden onChange={(e) => { load(e.target.files?.[0]); e.target.value = '' }} />
        <button className="btn inv" onClick={() => input.current?.click()}>Importer un fichier {info.ext}</button>
      </div>
      <div className="card-pad small muted">{HELP[format]} La macro est convertie en script Lua, modifiable ensuite dans l’onglet Logitech.</div>

      {error && <div className="notice error" style={{ margin: '0 20px 16px' }}>{file} : {error}</div>}

      {result && macro && (
        <>
          {result.macros.length > 1 && (
            <div className="row">
              <span>Macro ({result.macros.length} dans le fichier)</span>
              <Select value={index} label="Macro" minWidth={280} onChange={(v) => pick(result, Number(v))}>
                {result.macros.map((m, i) => (
                  <option key={i} value={i}>{m.name}</option>
                ))}
              </Select>
            </div>
          )}
          <div className="row">
            <span>
              « {macro.name} »
              <span className="muted small" style={{ display: 'block' }}>
                {file} · {macro.steps.length} étapes · {moves} mouvements · {keys} appuis · {durationMs(macro.steps)} ms par passage
              </span>
            </span>
          </div>
          <div className="row">
            <span>Déclenchée par</span>
            <Select value={trigger} label="Bouton déclencheur" minWidth={220} onChange={(v) => setTrigger(Number(v))}>
              {TRIGGERS.map((t) => (
                <option key={t.v} value={t.v}>{t.label}</option>
              ))}
            </Select>
          </div>
          <div className="row">
            <span>
              Lecture
              <Hint text="Tant qu'appuyé : la macro tourne en boucle tant que tu tiens le bouton (anti-recul, tir auto). Une fois : un passage par appui. Bascule : un appui démarre, le suivant arrête." />
            </span>
            <Segmented options={MODES} value={mode} onPick={setMode} label="Mode de lecture" className="inline" />
          </div>
          {result.warnings.length > 0 && (
            <div className="card-pad small" style={{ color: 'var(--warn-fg)' }}>
              {result.warnings.map((w, i) => (
                <div key={i}>⚠ {w}</div>
              ))}
            </div>
          )}
          <div className="card-foot end">
            <button className="btn inv" disabled={!macro.steps.length} onClick={() => onConvert(toLua(macro, trigger, mode, file ?? info.ext), trigger)}>
              Convertir en script Lua
            </button>
          </div>
        </>
      )}
    </section>
  )
}
