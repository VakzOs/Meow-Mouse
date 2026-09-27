import { CROSS_DEFAULT, cleanCross, crosshairSvg, type CrossConfig, type CrossStyle } from '../crosshair'
import { desktop, type AutoConfig } from '../desktop'
import { ColorInput, CrossName, Hint, Range, Segmented } from './common'

const STYLES: { value: CrossStyle; label: string }[] = [
  { value: 'cross', label: 'Croix' },
  { value: 'cross-dot', label: 'Croix + point' },
  { value: 't', label: 'T' },
  { value: 'dot', label: 'Point' },
  { value: 'circle', label: 'Cercle' },
  { value: 'circle-dot', label: 'Cercle + point' },
]

const SWATCHES = ['#ffd60a', '#00ff66', '#00e5ff', '#ff3b30', '#ff2bd6', '#ffffff']

/** CROSS/VAK : réticule à l'écran, type Crosshair X (application de bureau). */
export default function Cross({ config, onChange }: { config: AutoConfig; onChange: (c: AutoConfig) => void }) {
  const c: CrossConfig = cleanCross({ ...CROSS_DEFAULT, ...config.cross })
  const set = (patch: Partial<CrossConfig>) => onChange({ ...config, cross: { ...c, ...patch } })
  const off = !c.enabled
  const chosen = config.rules.filter((r) => r.cross).map((r) => r.exe)
  const svg = crosshairSvg(c)

  return (
    <div className="stack cross" style={{ maxWidth: 960 }}>
      <section className="card">
        <div className="row" style={{ borderTop: 'none' }}>
          <span>
            Activer <CrossName />
            <span className="muted small" style={{ display: 'block' }}>
              Réticule au centre de l'écran, par-dessus le jeu.
            </span>
          </span>
          <input className="sw" type="checkbox" aria-label="Activer CROSS/VAK" checked={c.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
        </div>
        <div className="row">
          <span>
            Seulement dans les jeux choisis
            <Hint text="Le réticule n'apparaît que dans les jeux où « Utiliser CROSS/VAK dans ce jeu » est coché (section Jeux). Décoché : tout le temps." />
            {c.onlyGames && (
              <span className="muted small" style={{ display: 'block' }}>
                {chosen.length ? chosen.join(', ') : 'Aucun jeu choisi : coche « Utiliser CROSS/VAK dans ce jeu » dans la section Jeux.'}
              </span>
            )}
          </span>
          <input className="sw" type="checkbox" aria-label="Seulement dans les jeux choisis" disabled={off} checked={c.onlyGames} onChange={(e) => set({ onlyGames: e.target.checked })} />
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Réticule</h2>
          <button className="btn inv" disabled={off} onClick={() => desktop?.testCross()}>
            Essayer (4 s)
          </button>
        </div>
        <div className="cross-preview">
          <div className="cross-scene" aria-label="Aperçu du réticule" dangerouslySetInnerHTML={{ __html: svg }} />
          <div className="cross-zoom" aria-hidden="true">
            <div style={{ transform: 'scale(3)' }} dangerouslySetInnerHTML={{ __html: svg }} />
            <span className="muted small">×3</span>
          </div>
        </div>
        <div className="row">
          <span>Forme</span>
          <Segmented label="Forme" className="inline" options={STYLES} value={c.style} disabled={off} onPick={(v) => set({ style: v })} />
        </div>
        <div className="row">
          <span>Couleur</span>
          <div className="inline">
            {SWATCHES.map((col) => (
              <button
                key={col}
                className={`swatch ${c.color === col ? 'on' : ''}`}
                style={{ background: col }}
                aria-label={`Couleur ${col}`}
                disabled={off}
                onClick={() => set({ color: col })}
              />
            ))}
            <ColorInput value={c.color} label="Couleur personnalisée" disabled={off} onCommit={(col) => set({ color: col })} />
          </div>
        </div>
        {c.style !== 'dot' && (
          <div className="row">
            <span>{c.style.startsWith('circle') ? 'Rayon' : 'Longueur'}</span>
            <div className="inline">
              <Range value={c.size} min={1} max={40} width={220} disabled={off} format={(v) => `${v} px`} onCommit={(v) => set({ size: v })} />
            </div>
          </div>
        )}
        {c.style !== 'dot' && (
          <div className="row">
            <span>Épaisseur</span>
            <div className="inline">
              <Range value={c.thickness} min={1} max={8} width={220} disabled={off} format={(v) => `${v} px`} onCommit={(v) => set({ thickness: v })} />
            </div>
          </div>
        )}
        {(c.style === 'cross' || c.style === 'cross-dot' || c.style === 't') && (
          <div className="row">
            <span>Écart au centre</span>
            <div className="inline">
              <Range value={c.gap} min={0} max={30} width={220} disabled={off} format={(v) => `${v} px`} onCommit={(v) => set({ gap: v })} />
            </div>
          </div>
        )}
        {c.style.endsWith('dot') && (
          <div className="row">
            <span>Taille du point</span>
            <div className="inline">
              <Range value={c.dot} min={1} max={10} width={220} disabled={off} format={(v) => `${v} px`} onCommit={(v) => set({ dot: v })} />
            </div>
          </div>
        )}
        <div className="row">
          <span>Opacité</span>
          <div className="inline">
            <Range value={c.opacity} min={10} max={100} width={220} disabled={off} format={(v) => `${v} %`} onCommit={(v) => set({ opacity: v })} />
          </div>
        </div>
        <div className="row">
          <span>
            Liseré noir
            <Hint text="Fin contour noir autour du réticule : il reste visible sur les fonds clairs comme sombres." />
          </span>
          <input className="sw" type="checkbox" aria-label="Liseré noir" disabled={off} checked={c.outline} onChange={(e) => set({ outline: e.target.checked })} />
        </div>
        <div className="card-foot">
          <span className="muted small">
            Centré sur l'écran principal. Visible en plein écran fenêtré (sans bordure), pas en plein écran exclusif. Reste au-dessus de la loupe
            SCOPE/VAK.
          </span>
        </div>
      </section>
    </div>
  )
}
