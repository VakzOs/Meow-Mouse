import { useEffect, useRef, useState } from 'react'
import { desktop, type ProfileScripts, type ScriptButton, type ScriptItem, type ScriptKeys, type ScriptLogLine, type ScriptStatus } from '../desktop'
import { captureHotkey, formatHotkey } from '../hotkeys'
import { FORMATS, type FormatId } from '../importers/macroFiles'
import { CloseIcon, Hint, ScriptName, Segmented } from './common'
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

const EMPTY: ProfileScripts = { enabled: false, active: null, scripts: [] }
const newId = () => Math.random().toString(36).slice(2, 10)

/** Bouton qui saisit un raccourci au clavier (raccourcis globaux suspendus pendant la saisie). */
function KeyButton({ value, taken, onPick, disabled }: { value: string; taken: (k: string) => string | null; onPick: (k: string) => void; disabled?: boolean }) {
  const [capturing, setCapturing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!capturing) return
    desktop?.pauseHotkeys(true)
    const stop = () => setCapturing(false)
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const r = captureHotkey(e)
      if (r === 'wait') return
      if (r === 'cancel') return stop()
      if ('error' in r) return setError(r.error)
      const other = taken(r.accelerator)
      if (other) return setError(`Déjà utilisé : ${other}`)
      setError(null)
      onPick(r.accelerator)
      stop()
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', stop)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', stop)
      desktop?.pauseHotkeys(false)
    }
  }, [capturing])
  return (
    <span className="inline" style={{ gap: 6 }}>
      {error && <span className="small" style={{ color: 'var(--warn-fg)' }}>{error}</span>}
      <button className={`btn hotkey ${capturing ? 'capturing' : ''}`} disabled={disabled} onClick={() => { setError(null); setCapturing(!capturing) }}>
        {capturing ? 'Appuie sur la combinaison…' : value ? formatHotkey(value) : 'Aucun raccourci'}
      </button>
      <button className="btn ghost icon" aria-label="Retirer le raccourci" disabled={disabled || !value} onClick={() => onPick('')}>
        <CloseIcon />
      </button>
    </span>
  )
}

/** MEOW/SCRIPT : scripts Lua compatibles Logitech, plusieurs par profil (application de bureau). */
export default function Scripts({ profile, nameOf, reservedKeys }: { profile: number; nameOf: (p: number) => string; reservedKeys: string[] }) {
  const api = desktop!.scripts
  const [all, setAll] = useState<Record<number, ProfileScripts> | null>(null)
  const [draft, setDraft] = useState<ProfileScripts | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [keys, setKeys] = useState<ScriptKeys>({ cycle: '', toggle: '' })
  const [keysFailed, setKeysFailed] = useState<string[]>([])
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
      setKeys(r.keys)
      setKeysFailed(r.keysFailed)
      setStatus(r.status)
      setLog(r.log)
      setWindows(r.windows)
    })
    const offs = [
      api.onStatus(setStatus),
      api.onLog((l) => setLog((prev) => (l.kind === 'clear' ? [] : [...prev.slice(-499), l]))),
      // Raccourci pressé : script actif ou activation changés (le code, lui, ne change pas).
      api.onLibrary((l) => {
        setKeysFailed(l.keysFailed)
        const merge = (p: ProfileScripts | undefined, n: (typeof l.profiles)[number]) => (p ? { ...p, enabled: n.enabled, active: n.active } : p)
        setAll((a) => (a ? Object.fromEntries(Object.entries(a).map(([k, v]) => [k, merge(v, l.profiles[Number(k)]) ?? v])) : a))
        setDraft((d) => merge(d ?? undefined, l.profiles[profile]) ?? d)
      }),
    ]
    return () => offs.forEach((off) => off())
  }, [api, profile])

  useEffect(() => {
    if (!all) return
    const p = all[profile] ?? EMPTY
    setDraft(p)
    setSelected((s) => (p.scripts.some((x) => x.id === s) ? s : (p.active ?? p.scripts[0]?.id ?? null)))
  }, [all, profile])

  useEffect(() => {
    logBox.current?.scrollTo(0, logBox.current.scrollHeight)
  }, [log])

  if (!draft || !all) return <section className="card card-pad muted">Chargement des scripts…</section>

  const saved = all[profile] ?? EMPTY
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft)
  const current = draft.scripts.find((s) => s.id === selected) ?? null
  const running = status?.running && status.profile === profile

  /** Enregistre tout le profil (scripts, codes, actif). */
  const save = async (next: ProfileScripts) => {
    setSaving(true)
    setDraft(next)
    try {
      const r = await api.saveProfile(profile, next)
      setAll({ ...all, [profile]: r })
    } finally {
      setSaving(false)
    }
  }
  const editCurrent = (patch: Partial<ScriptItem>) =>
    current && setDraft({ ...draft, scripts: draft.scripts.map((s) => (s.id === current.id ? { ...s, ...patch } : s)) })

  const addScript = (name: string, code = '', block: ScriptButton[] = []) => {
    const s: ScriptItem = { id: newId(), name: name.slice(0, 40), block, key: '', code }
    setSelected(s.id)
    return save({ ...draft, active: draft.active ?? s.id, scripts: [...draft.scripts, s] })
  }
  const removeScript = (s: ScriptItem) => {
    if (!window.confirm(`Supprimer le script « ${s.name} » ?`)) return
    const scripts = draft.scripts.filter((x) => x.id !== s.id)
    save({ ...draft, scripts, active: draft.active === s.id ? (scripts[0]?.id ?? null) : draft.active })
  }

  /** Un raccourci n'appartient qu'à un seul usage : renvoie qui l'utilise déjà. */
  const keyOwner = (k: string, self?: string) => {
    if (reservedKeys.includes(k)) return 'changement de profil ou MEOW/SCOPE'
    if (k === keys.cycle && self !== 'cycle') return 'script suivant'
    if (k === keys.toggle && self !== 'toggle') return 'activer / désactiver'
    for (const [p, prof] of Object.entries(all)) {
      const s = (Number(p) === profile ? draft : prof).scripts.find((x) => x.key === k && x.id !== self)
      if (s) return `« ${s.name} » (${nameOf(Number(p))})`
    }
    return null
  }

  const importFile = async (f: File | undefined) => {
    if (!f) return
    await addScript(f.name.replace(/\.(lua|txt)$/i, ''), await f.text())
  }

  const TRIGGER_BLOCK: Record<number, ScriptButton | undefined> = { 3: 'M', 4: 'X1', 5: 'X2' }
  const onConvert = async (code: string, trigger: number) => {
    // Bouton latéral ou molette : son action d'origine gênerait (Précédent / Suivant…).
    const b = TRIGGER_BLOCK[trigger]
    await addScript('Macro convertie', code, b ? [b] : [])
    setConverted('Macro convertie en nouveau script : vérifie-la ci-dessous, puis rends-la active.')
    setTab('logitech')
  }

  return (
    <div className="stack scriptvak" style={{ maxWidth: 1100 }}>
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

      {tab === 'logitech' && (
        <>
          <section className="card">
            <div className="row" style={{ borderTop: 'none' }}>
              <span>
                Activer <ScriptName /> sur « {nameOf(profile)} »
                <span className="muted small" style={{ display: 'block' }}>
                  {running
                    ? `En cours : « ${status?.scriptName ?? ''} »`
                    : draft.enabled
                      ? draft.scripts.length ? 'Activé, démarre quand ce profil est actif' : 'Activé, mais aucun script'
                      : 'Désactivé'}
                  {status?.error && status.profile === profile ? ` · erreur : ${status.error}` : ''}
                </span>
              </span>
              <input className="sw" type="checkbox" aria-label="Activer MEOW/SCRIPT sur ce profil" checked={draft.enabled} disabled={saving} onChange={(e) => save({ ...draft, enabled: e.target.checked })} />
            </div>
            {draft.scripts.map((s) => (
              <div key={s.id} className={`row script-row ${s.id === selected ? 'selected' : ''}`}>
                <span className="inline" style={{ gap: 10 }}>
                  <button
                    className={`script-active ${s.id === draft.active ? 'on' : ''}`}
                    aria-label={s.id === draft.active ? `« ${s.name} » est le script actif` : `Rendre « ${s.name} » actif`}
                    title={s.id === draft.active ? 'Script actif' : 'Rendre actif'}
                    disabled={saving}
                    onClick={() => s.id !== draft.active && save({ ...draft, active: s.id })}
                  />
                  <button className="linkish script-name" onClick={() => setSelected(s.id)}>
                    {s.name}
                  </button>
                  {s.id === draft.active && <span className="tag">actif</span>}
                  {keysFailed.includes(s.key) && <span className="small" style={{ color: 'var(--warn-fg)' }}>raccourci pris par une autre appli</span>}
                </span>
                <span className="inline">
                  <KeyButton value={s.key} disabled={saving} taken={(k) => keyOwner(k, s.id)} onPick={(k) => save({ ...draft, scripts: draft.scripts.map((x) => (x.id === s.id ? { ...x, key: k } : x)) })} />
                  <button className="btn ghost" disabled={saving || draft.scripts.length >= 20} onClick={() => addScript(`${s.name} (copie)`, s.code, s.block)}>
                    Dupliquer
                  </button>
                  <button className="icon-btn" aria-label={`Supprimer ${s.name}`} disabled={saving} onClick={() => removeScript(s)}>
                    <CloseIcon />
                  </button>
                </span>
              </div>
            ))}
            <div className="card-foot">
              <span className="inline">
                <button className="btn" disabled={saving || draft.scripts.length >= 20} onClick={() => addScript(`Script ${draft.scripts.length + 1}`)}>
                  + Nouveau script
                </button>
                <input ref={file} type="file" accept=".lua,.txt" hidden onChange={(e) => { importFile(e.target.files?.[0]); e.target.value = '' }} />
                <button className="btn" disabled={saving || draft.scripts.length >= 20} onClick={() => file.current?.click()}>
                  Importer un .lua
                </button>
              </span>
              <span className="muted small">Un seul script actif par profil ; le rond vert le choisit.</span>
            </div>
          </section>

          <section className="card">
            <div className="card-head">
              <h2>
                Changer de script en jeu
                <Hint text="Raccourcis globaux, même fenêtre fermée : chaque script peut avoir le sien (liste ci-dessus), et deux raccourcis agissent sur le profil en cours. Une bulle à l'écran indique le script choisi." />
              </h2>
            </div>
            <div className="row">
              <span>Script suivant</span>
              <KeyButton value={keys.cycle} taken={(k) => keyOwner(k, 'cycle')} onPick={async (k) => setKeys(await api.setKeys({ ...keys, cycle: k }))} />
            </div>
            <div className="row">
              <span>Activer / désactiver les scripts</span>
              <KeyButton value={keys.toggle} taken={(k) => keyOwner(k, 'toggle')} onPick={async (k) => setKeys(await api.setKeys({ ...keys, toggle: k }))} />
            </div>
          </section>

          {current ? (
            <section className="card">
              <div className="row" style={{ borderTop: 'none' }}>
                <span>Nom</span>
                <input className="input" style={{ width: 280 }} maxLength={40} value={current.name} onChange={(e) => editCurrent({ name: e.target.value })} aria-label="Nom du script" />
              </div>
              <div className="row">
                <span>
                  Bloquer le clic d'origine
                  <Hint text="Le script reçoit toujours l'appui, mais Windows et les jeux ne voient plus l'action normale du bouton (ex. « Suivant »). Le clic gauche ne peut pas être bloqué." />
                </span>
                <div className="inline">
                  {BLOCK_CHOICES.map((b) => (
                    <label key={b.id} className="small inline" style={{ gap: 4 }}>
                      <input
                        type="checkbox"
                        checked={current.block.includes(b.id)}
                        onChange={(e) => editCurrent({ block: e.target.checked ? [...current.block, b.id] : current.block.filter((x) => x !== b.id) })}
                      />
                      {b.label}
                    </label>
                  ))}
                </div>
              </div>
              <textarea
                className="code-editor"
                spellCheck={false}
                value={current.code}
                placeholder={EXAMPLE}
                aria-label="Script Lua"
                onChange={(e) => editCurrent({ code: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key !== 'Tab') return
                  e.preventDefault()
                  const t = e.currentTarget
                  const { selectionStart: a, selectionEnd: b } = t
                  editCurrent({ code: current.code.slice(0, a) + '  ' + current.code.slice(b) })
                  requestAnimationFrame(() => t.setSelectionRange(a + 2, a + 2))
                }}
              />
              <div className="card-foot">
                <div className="inline">
                  {!current.code && (
                    <button className="btn ghost" onClick={() => editCurrent({ code: EXAMPLE })}>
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
            </section>
          ) : (
            <section className="card card-pad muted">Aucun script sur ce profil : « + Nouveau script » ou « Importer un .lua ».</section>
          )}
        </>
      )}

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
    </div>
  )
}
