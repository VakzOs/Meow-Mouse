import { useEffect, useRef, useState } from 'react'
import { desktop, type ScriptButton, type ScriptConfig, type ScriptLogLine, type ScriptStatus } from '../desktop'
import { FORMATS, type FormatId } from '../importers/macroFiles'
import { Segmented } from './common'
import ImportMacro from './ImportMacro'

const BLOCK_CHOICES: { id: ScriptButton; label: string }[] = [
  { id: 'R', label: 'Clic droit (2)' },
  { id: 'M', label: 'Clic molette (3)' },
  { id: 'X1', label: 'Latéral arrière (4, « Précédent »)' },
  { id: 'X2', label: 'Latéral avant (5, « Suivant »)' },
]

const EXAMPLE = `-- Script compatible Logitech (LGS / G HUB).
-- Boutons : 1 gauche, 2 droit, 3 molette,
-- 4 latéral arrière (« Précédent », côté paume), 5 latéral avant (« Suivant », côté doigts).
function OnEvent(event, arg, family)
  OutputLogMessage("%s %d\\n", event, arg)
  if event == "MOUSE_BUTTON_PRESSED" and arg == 5 then
    PressAndReleaseKey("f")
  end
end
`

/** Scripts Lua compatibles Logitech, un par profil (application de bureau). */
export default function Scripts({ profile, nameOf }: { profile: number; nameOf: (p: number) => string }) {
  const api = desktop!.scripts
  const [all, setAll] = useState<Record<number, ScriptConfig> | null>(null)
  const [draft, setDraft] = useState<ScriptConfig | null>(null)
  const [status, setStatus] = useState<ScriptStatus | null>(null)
  const [log, setLog] = useState<ScriptLogLine[]>([])
  const [windows, setWindows] = useState(true)
  const [saving, setSaving] = useState(false)
  const [tab, setTab] = useState<FormatId>('logitech')
  const [converted, setConverted] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const logBox = useRef<HTMLPreElement>(null)

  useEffect(() => {
    api.get().then((r) => {
      setAll(r.profiles)
      setStatus(r.status)
      setLog(r.log)
      setWindows(r.windows)
    })
    const offs = [
      api.onStatus(setStatus),
      api.onLog((l) => setLog((prev) => (l.kind === 'clear' ? [] : [...prev.slice(-499), l]))),
    ]
    return () => offs.forEach((off) => off())
  }, [api])

  useEffect(() => {
    if (all) setDraft(all[profile] ?? { enabled: false, block: [], code: '' })
  }, [all, profile])

  useEffect(() => {
    logBox.current?.scrollTo(0, logBox.current.scrollHeight)
  }, [log])

  if (!draft || !all) return <section className="card card-pad muted">Chargement des scripts…</section>

  const saved = all[profile]
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft)
  const running = status?.running && status.profile === profile

  const save = async (next: ScriptConfig) => {
    setSaving(true)
    try {
      const r = await api.save(profile, next)
      setAll({ ...all, [profile]: r })
      setDraft(r)
    } finally {
      setSaving(false)
    }
  }

  const importFile = async (f: File | undefined) => {
    if (!f) return
    const code = await f.text()
    setDraft({ ...draft, code })
  }

  const TRIGGER_BLOCK: Record<number, ScriptButton | undefined> = { 3: 'M', 4: 'X1', 5: 'X2' }
  const onConvert = (code: string, trigger: number) => {
    if (draft.code.trim() && !window.confirm('Remplacer le script actuel de ce profil par la macro convertie ?')) return
    // Bouton latéral ou molette : son action d'origine gênerait (Précédent / Suivant…).
    const b = TRIGGER_BLOCK[trigger]
    setDraft({ ...draft, code, block: b && !draft.block.includes(b) ? [...draft.block, b] : draft.block })
    setConverted('Macro convertie : vérifie le script ci-dessous, puis « Enregistrer » et active le script.')
    setTab('logitech')
  }

  return (
    <div className="stack" style={{ maxWidth: 1100 }}>
      {!windows && <div className="notice">Les clics et touches simulés ne fonctionnent que sous Windows.</div>}
      <Segmented
        options={FORMATS.map((f) => ({ value: f.id, label: <span title={`${f.soft} · ${f.ext}`}>{f.label}</span> }))}
        value={tab}
        onPick={(t) => { setTab(t); setConverted(null) }}
        label="Format"
        className="big"
      />
      {tab !== 'logitech' && <ImportMacro key={tab} format={tab} onConvert={onConvert} />}
      {tab === 'logitech' && converted && <div className="notice">{converted}</div>}
      {tab === 'logitech' && <section className="card">
        <div className="row" style={{ borderTop: 'none' }}>
          <span>
            Script de « {nameOf(profile)} »
            <span className="muted small" style={{ display: 'block' }}>
              {running ? 'En cours d’exécution' : draft.enabled ? 'Activé, démarre quand ce profil est actif' : 'Désactivé'}
              {status?.error && status.profile === profile ? ` · erreur : ${status.error}` : ''}
            </span>
          </span>
          <input className="sw" type="checkbox" aria-label="Activer le script" checked={draft.enabled} disabled={saving} onChange={(e) => save({ ...draft, enabled: e.target.checked })} />
        </div>
        <div className="row">
          <span>
            Bloquer le clic d'origine
            <span className="muted small" style={{ display: 'block' }}>Le script reçoit toujours l'appui ; Windows ne voit plus le clic.</span>
          </span>
          <div className="inline">
            {BLOCK_CHOICES.map((b) => (
              <label key={b.id} className="small inline" style={{ gap: 4 }}>
                <input
                  type="checkbox"
                  checked={draft.block.includes(b.id)}
                  onChange={(e) => setDraft({ ...draft, block: e.target.checked ? [...draft.block, b.id] : draft.block.filter((x) => x !== b.id) })}
                />
                {b.label}
              </label>
            ))}
          </div>
        </div>
        <textarea
          className="code-editor"
          spellCheck={false}
          value={draft.code}
          placeholder={EXAMPLE}
          aria-label="Script Lua"
          onChange={(e) => setDraft({ ...draft, code: e.target.value })}
          onKeyDown={(e) => {
            if (e.key !== 'Tab') return
            e.preventDefault()
            const t = e.currentTarget
            const { selectionStart: a, selectionEnd: b } = t
            const code = draft.code.slice(0, a) + '  ' + draft.code.slice(b)
            setDraft({ ...draft, code })
            requestAnimationFrame(() => t.setSelectionRange(a + 2, a + 2))
          }}
        />
        <div className="card-foot">
          <div className="inline">
            <input ref={file} type="file" accept=".lua,.txt" hidden onChange={(e) => importFile(e.target.files?.[0])} />
            <button className="btn" onClick={() => file.current?.click()}>Importer un .lua</button>
            {!draft.code && (
              <button className="btn ghost" onClick={() => setDraft({ ...draft, code: EXAMPLE })}>
                Exemple
              </button>
            )}
          </div>
          <div className="inline">
            <button className="btn" disabled={saving || !running} onClick={() => api.restart()}>Relancer</button>
            <button className="btn inv" disabled={saving || !dirty} onClick={() => save(draft)}>
              {dirty ? 'Enregistrer' : 'Enregistré'}
            </button>
          </div>
        </div>
      </section>}

      <section className="card">
        <div className="card-head">
          <h2>Journal du script</h2>
          <button className="btn ghost" onClick={() => api.clear()}>Effacer</button>
        </div>
        <pre className="log" ref={logBox} style={{ maxHeight: 260 }}>
          {log.length === 0 && <span className="info">OutputLogMessage écrit ici.</span>}
          {log.map((l, i) => (
            <div key={i} className={l.kind === 'error' ? 'error' : l.kind === 'out' ? 'in' : 'info'}>
              {l.text.replace(/\n$/, '')}
            </div>
          ))}
        </pre>
      </section>

      <section className="card card-pad small muted" style={{ lineHeight: 1.6 }}>
        <b>Autres logiciels</b>Les onglets Razer (.xml), Corsair (.cueprofile), Bloody, A4Tech X7 et Sharkoon (.amc) convertissent
        leurs macros en script Lua. <b>Compatible Logitech</b> OnEvent (PROFILE_ACTIVATED / DEACTIVATED, MOUSE_BUTTON_PRESSED / RELEASED), PressKey, ReleaseKey,
        PressAndReleaseKey, PressMouseButton, ReleaseMouseButton, PressAndReleaseMouseButton, IsMouseButtonPressed, MoveMouseRelative,
        MoveMouseTo, MoveMouseWheel, GetMousePosition, IsModifierPressed, IsKeyLockOn, Sleep, GetRunningTime, GetDate, OutputLogMessage,
        ClearLog, EnablePrimaryMouseButtonEvents, SetMouseDPITableIndex (palier de la souris), SetMouseSpeed / GetMouseSpeed (vitesse du
        pointeur Windows, rétablie à l'arrêt du script), PlayMacro / PressMacro / ReleaseMacro / AbortMacro avec le nom d'une macro de la
        page Macros. Comme chez Logitech, le clic gauche n'arrive au script qu'après EnablePrimaryMouseButtonEvents(true).
        <br />
        Attention : certains anti-triches (Vanguard, FACEIT…) peuvent refuser ou sanctionner les entrées simulées.
      </section>
    </div>
  )
}
