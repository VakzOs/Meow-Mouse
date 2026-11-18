import { useEffect, useState } from 'react'
import { desktop, profileFor, toolOff, type AutoConfig, type OpenWindow } from '../desktop'
import { captureHotkey, formatHotkey, normalizeHotkeys } from '../hotkeys'
import { CloseIcon, CrossName, Hint, ScopeName, Select } from './common'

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
            Afficher le DPI et le profil à l'écran
            <Hint text="Petite bulle en bas de l'écran quand tu changes de palier DPI (bouton de la souris) ou de profil, même en jeu. Pas visible dans un jeu en plein écran exclusif : utilise le mode fenêtré sans bordure." />
          </span>
          <input className="sw" type="checkbox" aria-label="Afficher le DPI et le profil à l'écran" checked={config.osd !== false} onChange={(e) => onChange({ ...config, osd: e.target.checked })} />
        </div>
      </section>

      <HotkeysCard config={config} onChange={onChange} taken={taken} nameOf={nameOf} />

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
              {config.zoom?.enabled && !toolOff(config, 'zoom') && (
                <label className="scope scope-game">
                  <input
                    className="sw"
                    type="checkbox"
                    checked={!!r.scope}
                    onChange={(e) => onChange({ ...config, rules: config.rules.map((x, j) => (j === i ? { ...x, scope: e.target.checked } : x)) })}
                  />
                  <span>
                    Utiliser <ScopeName /> dans ce jeu
                  </span>
                </label>
              )}
              {config.cross?.enabled && !toolOff(config, 'cross') && (
                <label className="cross scope-game">
                  <input
                    className="sw"
                    type="checkbox"
                    checked={!!r.cross}
                    onChange={(e) => onChange({ ...config, rules: config.rules.map((x, j) => (j === i ? { ...x, cross: e.target.checked } : x)) })}
                  />
                  <span>
                    Utiliser <CrossName /> dans ce jeu
                  </span>
                </label>
              )}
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

/** Raccourcis globaux : une combinaison par profil, saisie au clavier. */
function HotkeysCard({ config, onChange, taken, nameOf }: {
  config: AutoConfig
  onChange: (c: AutoConfig) => void
  taken: number[]
  nameOf: (p: number) => string
}) {
  const keys = normalizeHotkeys(config.hotkeyKeys)
  const enabled = config.hotkeys !== false
  const [capturing, setCapturing] = useState<number | null>(null)
  const [message, setMessage] = useState<string | null>(null)

  const setKey = (p: number, accel: string) => {
    // Une combinaison ne sert qu'à un profil : elle est retirée de l'ancien.
    const next = keys.map((k, i) => (i === p - 1 ? accel : accel && k === accel ? '' : k))
    const moved = keys.findIndex((k, i) => accel && k === accel && i !== p - 1)
    setMessage(moved >= 0 ? `${formatHotkey(accel)} retiré de « ${nameOf(moved + 1)} »` : null)
    onChange({ ...config, hotkeyKeys: next })
  }

  // Saisie : les raccourcis sont suspendus pour ne pas changer de profil en tapant.
  useEffect(() => {
    if (capturing === null) return
    desktop?.pauseHotkeys(true)
    const stop = () => setCapturing(null)
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      const r = captureHotkey(e)
      if (r === 'wait') return
      if (r === 'cancel') return stop()
      if ('error' in r) return setMessage(r.error)
      setKey(capturing, r.accelerator)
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
    <section className="card">
      <div className="card-head">
        <h2>
          Raccourcis des profils
          <Hint text="Active un profil au clavier, même fenêtre fermée ou en jeu. Clique sur un raccourci puis appuie sur la combinaison voulue (avec Ctrl, Alt ou Maj ; les touches F peuvent être seules). Échap annule." />
        </h2>
        <input className="sw" type="checkbox" aria-label="Raccourcis des profils" checked={enabled} onChange={(e) => onChange({ ...config, hotkeys: e.target.checked })} />
      </div>
      {enabled &&
        [1, 2, 3, 4, 5, 6].map((p) => (
          <div key={p} className="row">
            <span>
              {nameOf(p)}
              {taken.includes(p) && keys[p - 1] && (
                <span className="small" style={{ display: 'block', color: 'var(--warn-fg)' }}>
                  déjà pris par une autre application : choisis-en un autre
                </span>
              )}
            </span>
            <div className="inline">
              <button className={`btn hotkey ${capturing === p ? 'capturing' : ''}`} onClick={() => { setMessage(null); setCapturing(capturing === p ? null : p) }}>
                {capturing === p ? 'Appuie sur la combinaison…' : formatHotkey(keys[p - 1])}
              </button>
              <button className="btn ghost icon" aria-label={`Retirer le raccourci de ${nameOf(p)}`} disabled={!keys[p - 1]} onClick={() => setKey(p, '')}>
                <CloseIcon />
              </button>
            </div>
          </div>
        ))}
      {enabled && (
        <div className="card-foot">
          <span className="muted small" style={{ flex: 1 }}>{message ?? 'Reset d’urgence des boutons : Ctrl + Alt + Maj + R (fixe).'}</span>
          <button className="btn" onClick={() => { setMessage(null); onChange({ ...config, hotkeyKeys: undefined }) }}>
            Par défaut (Ctrl + Alt + 1 à 6)
          </button>
        </div>
      )}
    </section>
  )
}
