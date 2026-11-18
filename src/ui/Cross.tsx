import { useEffect, useState } from 'react'
import { CROSS_DEFAULT, cleanCross, crossImageUrl, crosshairSvg, imageLayout, patchImage, renameImagePrefs, selectImage, type CrossConfig, type CrossStyle } from '../crosshair'
import { desktop, type AutoConfig, type CrossImage } from '../desktop'
import AimPicker from './AimPicker'
import { ColorInput, CrossName, Hint, Range, Segmented } from './common'

const STYLES: { value: CrossStyle; label: string }[] = [
  { value: 'cross', label: 'Croix' },
  { value: 'cross-dot', label: 'Croix + point' },
  { value: 't', label: 'T' },
  { value: 'dot', label: 'Point' },
  { value: 'circle', label: 'Cercle' },
  { value: 'circle-dot', label: 'Cercle + point' },
  { value: 'none', label: 'Aucune' },
]

const WORKSHOP_URL = 'https://steamcommunity.com/app/1366800/workshop/'

type Size = { file: string; w: number; h: number }

/** Image (point de visée au centre) puis réticule par-dessus, centrés dans le parent. */
function CrossLayers({ c, svg, nat, onNat }: { c: CrossConfig; svg: string; nat: Size | null; onNat: (s: Size) => void }) {
  const l = c.image && nat?.file === c.image ? imageLayout(c, nat.w, nat.h) : null
  return (
    <div className="cross-layers">
      {c.image && (
        <img
          src={crossImageUrl(c.image)}
          alt=""
          style={l ? { width: l.w, height: l.h, marginLeft: l.dx, marginTop: l.dy, opacity: c.opacity / 100 } : { visibility: 'hidden' }}
          onLoad={(e) => onNat({ file: c.image, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
        />
      )}
      <div className="cross-svg" dangerouslySetInnerHTML={{ __html: svg }} />
    </div>
  )
}

/** Bibliothèque d'images : fichier, lien du Workshop Steam de Crosshair X, choix, point de visée. */
function ImageCard({ c, off, set }: { c: CrossConfig; off: boolean; set: (p: Partial<CrossConfig>) => void }) {
  const api = desktop?.crossImages
  const [images, setImages] = useState<CrossImage[]>([])
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ text: string; error?: boolean } | null>(null)

  const reload = async () => {
    const r = await api?.list()
    if (r?.ok) setImages(r.value)
  }
  useEffect(() => {
    void reload()
  }, [])

  const added = (img: CrossImage | null) => {
    if (!img) return
    void reload()
    set(selectImage({ ...c, imagePrefs: renameImagePrefs(c, img.file, null) }, img.file)) // nouvelle image : centre, 100 %
    setMsg({
      text: `« ${img.name} » ajoutée. Clique sur l'image pour choisir le point qui tombe au centre de l'écran.`,
    })
  }
  const run = async <T,>(p: Promise<{ ok: true; value: T } | { ok: false; error: string }> | undefined, done: (v: T) => void) => {
    if (!p) return
    setBusy(true)
    setMsg(null)
    const r = await p
    setBusy(false)
    if (r.ok) done(r.value)
    else setMsg({ text: r.error, error: true })
  }
  const remove = (img: CrossImage) =>
    run(api?.remove(img.file), () => {
      set({ ...(c.image === img.file ? { image: '' } : {}), imagePrefs: renameImagePrefs(c, img.file, null) })
      void reload()
    })

  return (
    <section className="card">
      <div className="card-head">
        <h2>Image</h2>
        <div className="inline">
          <a className="btn" href={WORKSHOP_URL} target="_blank" rel="noreferrer">
            Parcourir le Workshop
          </a>
          <button className="btn" disabled={off || busy} onClick={() => run(api?.importFile(), added)}>
            Importer un fichier
          </button>
        </div>
      </div>
      <div className="row">
        <span>
          Lien du Workshop
          <Hint text="Réticules du Workshop Steam de Crosshair X : ouvre un objet, copie son lien et colle-le ici. L'image d'aperçu de l'objet est récupérée : parfait pour les réticules image, moins pour ceux faits avec le Designer de Crosshair X (aperçu sur fond)." />
        </span>
        <form
          className="inline"
          onSubmit={(e) => {
            e.preventDefault()
            void run(api?.fromWorkshop(link), (img) => {
              setLink('')
              added(img)
            })
          }}
        >
          <input
            className="input"
            style={{ width: 300 }}
            placeholder="https://steamcommunity.com/sharedfiles/filedetails/?id=…"
            aria-label="Lien du Workshop"
            value={link}
            disabled={off || busy}
            onChange={(e) => setLink(e.target.value)}
          />
          <button className="btn inv" type="submit" disabled={off || busy || !link.trim()}>
            {busy ? 'Ajout…' : 'Ajouter'}
          </button>
        </form>
      </div>
      {msg && <p className={`small cross-msg ${msg.error ? 'error' : 'muted'}`}>{msg.text}</p>}
      <div className="cross-gallery" role="listbox" aria-label="Images">
        <button role="option" aria-selected={!c.image} className={`cross-tile none ${!c.image ? 'on' : ''}`} disabled={off} onClick={() => set(selectImage(c, ''))}>
          <span>Aucune</span>
        </button>
        {images.map((img) => (
          <div key={img.file} className={`cross-tile ${c.image === img.file ? 'on' : ''}`}>
            <button
              role="option"
              aria-selected={c.image === img.file}
              title={img.name}
              disabled={off}
              onClick={() => set(selectImage(c, img.file))}
            >
              <img src={crossImageUrl(img.file)} alt="" />
              <span>{img.name}</span>
            </button>
            <button className="cross-del" aria-label={`Retirer ${img.name}`} title="Retirer" disabled={busy} onClick={() => void remove(img)}>
              <svg viewBox="0 0 12 12" aria-hidden="true">
                <path d="M3 3l6 6M9 3l-6 6" />
              </svg>
            </button>
          </div>
        ))}
      </div>
      {c.image && (
        <>
          <div className="row" style={{ borderBottom: 'none' }}>
            <span>
              Point de visée
              <span className="muted small" style={{ display: 'block' }}>
                Ce point de l'image tombe au centre de l'écran.
              </span>
            </span>
          </div>
          <AimPicker src={crossImageUrl(c.image)} ax={c.imageAx} ay={c.imageAy} disabled={off}
            onPick={(x, y) => set(patchImage(c, { imageAx: x, imageAy: y }))}
            onSave={async (png) => {
              const r = await api?.replace(c.image, png)
              if (!r?.ok) {
                setMsg({ text: r ? r.error : 'Enregistrement impossible.', error: true })
                return false
              }
              await reload()
              set({ image: r.value.file, imagePrefs: renameImagePrefs(c, c.image, r.value.file) })
              setMsg({ text: 'Image retouchée enregistrée.' })
              return true
            }}
          />
          <div className="row">
            <span>Taille de l'image</span>
            <div className="inline">
              <Range value={c.imageScale} min={5} max={400} width={220} disabled={off} format={(v) => `${v} %`} onCommit={(v) => set(patchImage(c, { imageScale: v }))} />
            </div>
          </div>
        </>
      )}
    </section>
  )
}

const SWATCHES = ['#ffd60a', '#00ff66', '#00e5ff', '#ff3b30', '#ff2bd6', '#ffffff']

/** MEOW/CROSS : réticule à l'écran, type Crosshair X (application de bureau). */
export default function Cross({ config, onChange }: { config: AutoConfig; onChange: (c: AutoConfig) => void }) {
  const c: CrossConfig = cleanCross({ ...CROSS_DEFAULT, ...config.cross })
  const set = (patch: Partial<CrossConfig>) => onChange({ ...config, cross: { ...c, ...patch } })
  const off = !c.enabled
  const chosen = config.rules.filter((r) => r.cross).map((r) => r.exe)
  const svg = crosshairSvg(c)
  const [nat, setNat] = useState<Size | null>(null)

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
          <input className="sw" type="checkbox" aria-label="Activer MEOW/CROSS" checked={c.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
        </div>
        <div className="row">
          <span>
            Seulement dans les jeux choisis
            <Hint text="Le réticule n'apparaît que dans les jeux où « Utiliser MEOW/CROSS dans ce jeu » est coché (section Jeux). Décoché : tout le temps." />
            {c.onlyGames && (
              <span className="muted small" style={{ display: 'block' }}>
                {chosen.length ? chosen.join(', ') : 'Aucun jeu choisi : coche « Utiliser MEOW/CROSS dans ce jeu » dans la section Jeux.'}
              </span>
            )}
          </span>
          <input
            className="sw"
            type="checkbox"
            aria-label="Seulement dans les jeux choisis"
            disabled={off}
            checked={c.onlyGames}
            onChange={(e) => set({ onlyGames: e.target.checked })}
          />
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
          <div className="cross-scene" aria-label="Aperçu du réticule">
            <CrossLayers c={c} svg={svg} nat={nat} onNat={setNat} />
          </div>
          <div className="cross-zoom" aria-hidden="true">
            <div className="cross-x3">
              <CrossLayers c={c} svg={svg} nat={nat} onNat={setNat} />
            </div>
            <span className="muted small">×3</span>
          </div>
        </div>
        <div className="row">
          <span>Forme</span>
          <Segmented label="Forme" className="inline" options={STYLES} value={c.style} disabled={off} onPick={(v) => set({ style: v })} />
        </div>
        {c.style !== 'none' && (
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
        )}
        {c.style !== 'dot' && c.style !== 'none' && (
          <div className="row">
            <span>{c.style.startsWith('circle') ? 'Rayon' : 'Longueur'}</span>
            <div className="inline">
              <Range value={c.size} min={1} max={40} width={220} disabled={off} format={(v) => `${v} px`} onCommit={(v) => set({ size: v })} />
            </div>
          </div>
        )}
        {c.style !== 'dot' && c.style !== 'none' && (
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
        {c.style !== 'none' && (
          <div className="row">
            <span>
              Liseré noir
              <Hint text="Fin contour noir autour du réticule : il reste visible sur les fonds clairs comme sombres." />
            </span>
            <input
              className="sw"
              type="checkbox"
              aria-label="Liseré noir"
              disabled={off}
              checked={c.outline}
              onChange={(e) => set({ outline: e.target.checked })}
            />
          </div>
        )}
        <div className="card-foot">
          <span className="muted small">
            Centré sur l'écran principal. Visible en plein écran fenêtré (sans bordure), pas en plein écran exclusif. Reste au-dessus de la loupe MEOW/SCOPE.
          </span>
        </div>
      </section>

      <ImageCard c={c} off={off} set={set} />
    </div>
  )
}
