import { useEffect, useState } from 'react'
import { desktop, profileFor, type AutoConfig, type OpenWindow } from '../desktop'
import { CloseIcon, Hint, Select } from './common'

/** Profils automatiques selon le programme au premier plan (application de bureau). */
export default function Games({ config, onChange, foreground, activeProfile, nameOf }: {
  config: AutoConfig
  onChange: (c: AutoConfig) => void
  foreground: string
  activeProfile: number | null
  nameOf: (p: number) => string
}) {
  const [windows, setWindows] = useState<OpenWindow[] | null>(null)
  const [pick, setPick] = useState('')
  const [typed, setTyped] = useState('')
  const [autoStart, setAutoStart] = useState<boolean | null>(null)
  const [taken, setTaken] = useState<number[]>([])
  // Relu après chaque changement de réglage (les raccourcis sont réinscrits).
  useEffect(() => {
    desktop?.hotkeysFailed().then(setTaken)
  }, [config])

  useEffect(() => {
    desktop?.getAutoStart().then(setAutoStart)
  }, [])

  const refresh = async () => {
    setWindows(null)
    const w = (await desktop?.listWindows()) ?? []
    setWindows(w)
    setPick((p) => p || w[0]?.name || '')
  }
  useEffect(() => {
    refresh()
  }, [])

  const add = (exe: string) => {
    const name = exe.trim().replace(/\.exe$/i, '')
    if (!name || config.rules.some((r) => r.exe.toLowerCase() === name.toLowerCase())) return
    onChange({ ...config, rules: [...config.rules, { exe: name, profile: activeProfile ?? 1 }] })
    setTyped('')
  }
  const target = profileFor({ ...config, enabled: true }, foreground)
  const profiles = [1, 2, 3, 4, 5, 6]

  return (
    <div className="stack" style={{ maxWidth: 960 }}>
      <section className="card">
        <div className="row" style={{ borderTop: 'none' }}>
          <span>
            Profils automatiques
            <span className="muted small" style={{ display: 'block' }}>
              Change de profil quand un jeu passe au premier plan. Ça marche aussi fenêtre fermée (icône près de l'horloge).
            </span>
          </span>
          <input className="sw" type="checkbox" aria-label="Profils automatiques" checked={config.enabled} onChange={(e) => onChange({ ...config, enabled: e.target.checked })} />
        </div>
        <div className="row">
          <span>
            Hors jeu
            <Hint text="Profil activé quand aucun jeu de la liste n'est au premier plan. « Ne rien changer » laisse le profil en cours." />
          </span>
          <Select value={config.defaultProfile} label="Profil hors jeu" minWidth={220} onChange={(v) => onChange({ ...config, defaultProfile: Number(v) })}>
            <option value={0}>Ne rien changer</option>
            {profiles.map((p) => (
              <option key={p} value={p}>{nameOf(p)}</option>
            ))}
          </Select>
        </div>
        <div className="row">
          <span>
            Au premier plan
            <span className="muted small" style={{ display: 'block' }}>
              {target ? `→ ${nameOf(target)}` : 'ne change pas le profil'}
            </span>
          </span>
          <code className="small">{foreground || '—'}</code>
        </div>
        <div className="row">
          <span>Lancer au démarrage de Windows (caché)</span>
          <input
            className="sw"
            type="checkbox"
            aria-label="Lancer au démarrage"
            disabled={autoStart === null}
            checked={!!autoStart}
            onChange={async (e) => {
              const on = e.target.checked
              await desktop?.setAutoStart(on)
              setAutoStart(on)
            }}
          />
        </div>
        <div className="row">
          <span>
            Raccourcis des profils
            <Hint text="Ctrl + Alt + Maj + 1 à 6 active le profil correspondant, même fenêtre fermée ou en jeu. Pas Ctrl + Alt seul : sur un clavier AZERTY c'est AltGr, qui sert à taper # { [ |." />
            <span className="muted small" style={{ display: 'block' }}>
              {config.hotkeys === false
                ? 'désactivés'
                : taken.length
                  ? `Ctrl + Alt + Maj + 1 à 6 · déjà pris par une autre appli : ${taken.map((p) => `+${p}`).join(', ')}`
                  : 'Ctrl + Alt + Maj + 1 à 6'}
            </span>
          </span>
          <input className="sw" type="checkbox" aria-label="Raccourcis des profils" checked={config.hotkeys !== false} onChange={(e) => onChange({ ...config, hotkeys: e.target.checked })} />
        </div>
        <div className="row">
          <span>
            Afficher le DPI et le profil à l'écran
            <Hint text="Petite bulle en bas de l'écran quand tu changes de palier DPI (bouton de la souris) ou de profil, même en jeu. Pas visible dans un jeu en plein écran exclusif : utilise le mode fenêtré sans bordure." />
          </span>
          <input className="sw" type="checkbox" aria-label="Afficher le DPI et le profil à l'écran" checked={config.osd !== false} onChange={(e) => onChange({ ...config, osd: e.target.checked })} />
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Jeux</h2>
          <span className="muted small">{config.rules.length} programme{config.rules.length > 1 ? 's' : ''}</span>
        </div>
        {config.rules.length === 0 && <div className="ev-empty">Aucun jeu. Lance ton jeu, puis choisis-le ci-dessous.</div>}
        {config.rules.map((r, i) => (
          <div key={r.exe} className="row">
            <span>
              {r.exe}
              {r.exe.toLowerCase() === foreground.toLowerCase() && <span className="tag" style={{ marginLeft: 8 }}>au premier plan</span>}
            </span>
            <div className="inline">
              <Select
                value={r.profile}
                label={`Profil pour ${r.exe}`}
                minWidth={200}
                onChange={(v) => onChange({ ...config, rules: config.rules.map((x, j) => (j === i ? { ...x, profile: Number(v) } : x)) })}
              >
                {profiles.map((p) => (
                  <option key={p} value={p}>{nameOf(p)}</option>
                ))}
              </Select>
              <button className="icon-btn" aria-label={`Retirer ${r.exe}`} onClick={() => onChange({ ...config, rules: config.rules.filter((_, j) => j !== i) })}>
                <CloseIcon />
              </button>
            </div>
          </div>
        ))}
        <div className="card-foot">
          <div className="inline" style={{ flexWrap: 'wrap' }}>
            <Select value={pick} label="Fenêtre ouverte" minWidth={260} disabled={!windows?.length} onChange={setPick}>
              {!windows && <option value="">Recherche des fenêtres…</option>}
              {windows?.length === 0 && <option value="">Aucune fenêtre trouvée</option>}
              {windows?.map((w) => (
                <option key={w.name} value={w.name}>
                  {w.name} — {w.title.slice(0, 40)}
                </option>
              ))}
            </Select>
            <button className="btn" onClick={refresh}>Actualiser</button>
            <button className="btn inv" disabled={!pick} onClick={() => add(pick)}>Ajouter</button>
          </div>
          <div className="inline">
            <input className="input" placeholder="ou nom du programme (ex. cs2)" value={typed} onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add(typed)} />
            <button className="btn" disabled={!typed.trim()} onClick={() => add(typed)}>Ajouter</button>
          </div>
        </div>
      </section>
    </div>
  )
}
