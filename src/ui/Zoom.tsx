import { useEffect, useState } from 'react'
import { desktop, ZOOM_DEFAULT, type AutoConfig, type ZoomConfig } from '../desktop'
import { captureHotkey, formatHotkey } from '../hotkeys'
import { Hint, Range, ScopeName, Segmented, Select } from './common'

const TRIGGERS: { value: ZoomConfig['trigger']; label: string }[] = [
  { value: 'R', label: 'Clic droit' },
  { value: 'M', label: 'Clic molette' },
  { value: 'X2', label: 'Latéral avant' },
  { value: 'X1', label: 'Latéral arrière' },
  { value: 'key', label: 'Raccourci clavier' },
]

/** MEOW/SCOPE : loupe à l'écran type Scope X (application de bureau). */
export default function Zoom({ config, onChange }: { config: AutoConfig; onChange: (c: AutoConfig) => void }) {
  const z: ZoomConfig = { ...ZOOM_DEFAULT, ...config.zoom }
  const set = (patch: Partial<ZoomConfig>) => onChange({ ...config, zoom: { ...z, ...patch } })
  const [capturing, setCapturing] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  // Saisie du raccourci : les raccourcis des profils sont suspendus pendant ce temps.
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
      if ('error' in r) return setMessage(r.error)
      if ((config.hotkeyKeys ?? []).includes(r.accelerator)) return setMessage('Déjà utilisé pour changer de profil')
      setMessage(null)
      set({ key: r.accelerator })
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

  const off = !z.enabled
  const chosen = config.rules.filter((r) => r.scope).map((r) => r.exe)
  const keyTrigger = z.trigger === 'key'

  return (
    <div className="stack scope" style={{ maxWidth: 960 }}>
      <section className="card">
        <div className="row" style={{ borderTop: 'none' }}>
          <span>
            Activer <ScopeName />
            <span className="muted small" style={{ display: 'block' }}>
              Grossit le centre de l'écran par-dessus le jeu tant que tu maintiens le bouton choisi.
            </span>
          </span>
          <input className="sw" type="checkbox" aria-label="Activer MEOW/SCOPE" checked={z.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
        </div>
        <div className="row">
          <span>Activation</span>
          <div className="inline">
            <Select value={z.trigger} label="Activation" minWidth={190} disabled={off} onChange={(v) => set({ trigger: v as ZoomConfig['trigger'], mode: v === 'key' ? 'toggle' : z.mode })}>
              {TRIGGERS.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </Select>
            {keyTrigger ? (
              <button className={`btn hotkey ${capturing ? 'capturing' : ''}`} disabled={off} onClick={() => { setMessage(null); setCapturing(!capturing) }}>
                {capturing ? 'Appuie sur la combinaison…' : z.key ? formatHotkey(z.key) : 'Choisir un raccourci'}
              </button>
            ) : (
              <Segmented
                label="Mode"
                className="inline"
                options={[{ value: 'hold', label: 'Maintenir' }, { value: 'toggle', label: 'Basculer' }]}
                value={z.mode}
                disabled={off}
                onPick={(v) => set({ mode: v })}
              />
            )}
          </div>
        </div>
        {message && (
          <div className="row">
            <span className="small" style={{ color: 'var(--warn-fg)' }}>{message}</span>
          </div>
        )}
        <div className="row">
          <span>
            Seulement dans les jeux choisis
            <Hint text="La loupe ne marche que dans les jeux où « Utiliser MEOW/SCOPE dans ce jeu » est coché (section Jeux) : un clic droit ailleurs ne l'ouvre pas. Décoché : partout." />
            {z.onlyGames && (
              <span className="muted small" style={{ display: 'block' }}>
                {chosen.length
                  ? chosen.join(', ')
                  : 'Aucun jeu choisi : coche « Utiliser MEOW/SCOPE dans ce jeu » dans la section Jeux.'}
              </span>
            )}
          </span>
          <input className="sw" type="checkbox" aria-label="Seulement dans les jeux choisis" disabled={off} checked={z.onlyGames} onChange={(e) => set({ onlyGames: e.target.checked })} />
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Apparence</h2>
          <button className="btn inv" disabled={off || (keyTrigger && !z.key)} onClick={() => desktop?.testZoom()}>
            Essayer (4 s)
          </button>
        </div>
        <div className="row">
          <span>Grossissement</span>
          <Segmented
            label="Grossissement"
            className="inline"
            options={[1.5, 2, 3, 4, 6, 8].map((f) => ({ value: f, label: `×${String(f).replace('.', ',')}` }))}
            value={z.factor}
            disabled={off}
            onPick={(v) => set({ factor: v })}
          />
        </div>
        {z.engine === 'native' && (
          <div className="row">
            <span>
              Molette : change le grossissement
              <Hint text="Loupe ouverte, la molette passe au cran suivant (×1,5, ×2, ×3, ×4, ×6, ×8) et n'est pas envoyée au jeu (pas de changement d'arme). Chaque ouverture repart du grossissement réglé ci-dessus." />
            </span>
            <input className="sw" type="checkbox" aria-label="Molette : change le grossissement" disabled={off} checked={z.wheel} onChange={(e) => set({ wheel: e.target.checked })} />
          </div>
        )}
        <div className="row">
          <span>Taille</span>
          <div className="inline">
            <Range value={z.size} min={120} max={800} width={220} disabled={off} format={(v) => `${Math.round(v / 10) * 10} px`} onCommit={(v) => set({ size: Math.round(v / 10) * 10 })} />
          </div>
        </div>
        <div className="row">
          <span>Forme</span>
          <Segmented
            label="Forme"
            className="inline"
            options={[{ value: 'circle', label: 'Rond' }, { value: 'square', label: 'Carré' }]}
            value={z.shape}
            disabled={off}
            onPick={(v) => set({ shape: v })}
          />
        </div>
        <div className="row">
          <span>Contour rouge</span>
          <input className="sw" type="checkbox" aria-label="Contour rouge" disabled={off} checked={z.border} onChange={(e) => set({ border: e.target.checked })} />
        </div>
        <div className="row">
          <span>
            Moteur
            <Hint text="Windows : la loupe intégrée à Windows grossit l'image directement à l'affichage, à chaque rafraîchissement de l'écran (latence minimale). Capture : ancienne méthode par capture de l'écran, à utiliser si la loupe Windows ne s'affiche pas." />
          </span>
          <Segmented
            label="Moteur"
            className="inline"
            options={[{ value: 'native', label: 'Windows (rapide)' }, { value: 'capture', label: 'Capture' }]}
            value={z.engine}
            disabled={off}
            onPick={(v) => set({ engine: v })}
          />
        </div>
        {z.engine === 'capture' && (
          <div className="row">
            <span>
              Images par seconde
              <Hint text="Fluidité de la loupe. Plus c'est haut, plus la capture de l'écran consomme (processeur et carte graphique)." />
            </span>
            <Segmented
              label="Images par seconde"
              className="inline"
              options={[30, 60, 120, 144, 165].map((f) => ({ value: f as ZoomConfig['fps'], label: String(f) }))}
              value={z.fps}
              disabled={off}
              onPick={(v) => set({ fps: v })}
            />
          </div>
        )}
        <div className="card-foot">
          <span className="muted small">
            Centrée sur l'écran principal. Visible en plein écran fenêtré (sans bordure), pas en plein écran exclusif. Certains anti-triches ou
            tournois interdisent les loupes : vérifie les règles du jeu.
          </span>
        </div>
      </section>
    </div>
  )
}
