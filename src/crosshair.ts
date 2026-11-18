// MEOW/CROSS : dessin du réticule (SVG), partagé par l'aperçu de la page et la
// fenêtre affichée par-dessus le jeu (crosshair.html).

export type CrossStyle = 'cross' | 'cross-dot' | 'dot' | 'circle' | 'circle-dot' | 't' | 'none'

export interface CrossConfig {
  enabled: boolean
  /** Seulement dans les jeux où MEOW/CROSS est coché (section Jeux). */
  onlyGames: boolean
  style: CrossStyle
  color: string
  /** Longueur des branches, ou rayon du cercle (px). */
  size: number
  thickness: number
  /** Écart entre le centre et les branches (px). */
  gap: number
  /** Diamètre du point central (px). */
  dot: number
  /** Liseré noir autour, pour rester visible sur tous les fonds. */
  outline: boolean
  /** Opacité en %. */
  opacity: number
  /** Image sous le réticule (fichier de la bibliothèque, '' = aucune). */
  image: string
  /** Taille de l'image en % de sa taille d'origine. */
  imageScale: number
  /** Point de l'image placé au centre de l'écran, en ‰ de sa largeur et de sa hauteur. */
  imageAx: number
  imageAy: number
  /** Réglages mémorisés pour chaque image de la bibliothèque (point de visée, taille). */
  imagePrefs: Record<string, ImagePref>
}

export interface ImagePref {
  ax: number
  ay: number
  scale: number
}

export const CROSS_DEFAULT: CrossConfig = {
  enabled: false, onlyGames: true, style: 'cross-dot', color: '#ffd60a', size: 8, thickness: 2, gap: 4, dot: 2, outline: true, opacity: 100,
  image: '', imageScale: 100, imageAx: 500, imageAy: 500, imagePrefs: {},
}

export const CROSS_STYLES: CrossStyle[] = ['cross', 'cross-dot', 'dot', 'circle', 'circle-dot', 't', 'none']

/** Nom d'un fichier de la bibliothèque d'images (même règle que electron/cross-images.cjs). */
export const CROSS_IMAGE_RE = /^[a-z0-9-]{1,60}\.(png|gif|webp|jpg)$/

/** Adresse d'une image de la bibliothèque, servie par l'appli (app://). */
export const crossImageUrl = (file: string) => `/user-cross/${file}`

/** Côté de la fenêtre du réticule (px) : assez grand pour les plus grands réglages. */
export const CROSS_BOX = 200

const num = (v: unknown, min: number, max: number, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : d

/** Réglages validés (fichier de config, interface). */
export function cleanCross(v: unknown): CrossConfig {
  const c = (v && typeof v === 'object' ? v : {}) as Partial<CrossConfig>
  return {
    enabled: !!c.enabled,
    onlyGames: c.onlyGames !== false,
    style: CROSS_STYLES.includes(c.style as CrossStyle) ? (c.style as CrossStyle) : CROSS_DEFAULT.style,
    color: typeof c.color === 'string' && /^#[0-9a-f]{6}$/i.test(c.color) ? c.color.toLowerCase() : CROSS_DEFAULT.color,
    size: num(c.size, 1, 40, CROSS_DEFAULT.size),
    thickness: num(c.thickness, 1, 8, CROSS_DEFAULT.thickness),
    gap: num(c.gap, 0, 30, CROSS_DEFAULT.gap),
    dot: num(c.dot, 1, 10, CROSS_DEFAULT.dot),
    outline: c.outline !== false,
    opacity: num(c.opacity, 10, 100, CROSS_DEFAULT.opacity),
    image: typeof c.image === 'string' && CROSS_IMAGE_RE.test(c.image) ? c.image : '',
    imageScale: num(c.imageScale, 5, 400, CROSS_DEFAULT.imageScale),
    imageAx: num(c.imageAx, 0, 1000, CROSS_DEFAULT.imageAx),
    imageAy: num(c.imageAy, 0, 1000, CROSS_DEFAULT.imageAy),
    imagePrefs: cleanPrefs(c.imagePrefs),
  }
}

const MAX_PREFS = 200

function cleanPrefs(v: unknown): Record<string, ImagePref> {
  const out: Record<string, ImagePref> = {}
  if (!v || typeof v !== 'object') return out
  for (const [file, p] of Object.entries(v as Record<string, Partial<ImagePref>>).slice(0, MAX_PREFS)) {
    if (!CROSS_IMAGE_RE.test(file) || !p || typeof p !== 'object') continue
    out[file] = { ax: num(p.ax, 0, 1000, 500), ay: num(p.ay, 0, 1000, 500), scale: num(p.scale, 5, 400, 100) }
  }
  return out
}

/** Réglage de l'image courante modifié : il est aussi mémorisé pour cette image. */
export function patchImage(c: CrossConfig, patch: Partial<Pick<CrossConfig, 'imageAx' | 'imageAy' | 'imageScale'>>): Partial<CrossConfig> {
  const next = { ...c, ...patch }
  if (!c.image) return patch
  return { ...patch, imagePrefs: { ...c.imagePrefs, [c.image]: { ax: next.imageAx, ay: next.imageAy, scale: next.imageScale } } }
}

/** Choix d'une image : reprend son réglage mémorisé (centre et 100 % sinon). */
export function selectImage(c: CrossConfig, file: string): Partial<CrossConfig> {
  if (!file) return { image: '' }
  const p = c.imagePrefs[file] ?? { ax: 500, ay: 500, scale: 100 }
  return { image: file, imageAx: p.ax, imageAy: p.ay, imageScale: p.scale, imagePrefs: { ...c.imagePrefs, [file]: p } }
}

/** Image renommée (retouche enregistrée) ou retirée : son réglage suit ou disparaît. */
export function renameImagePrefs(c: CrossConfig, from: string, to: string | null): Record<string, ImagePref> {
  const { [from]: p, ...rest } = c.imagePrefs
  return to && p ? { ...rest, [to]: p } : rest
}

export interface ImageLayout {
  /** Taille affichée de l'image (px). */
  w: number
  h: number
  /** Décalage de l'image par rapport au centre (px, bord gauche et bord haut). */
  dx: number
  dy: number
  /** Fenêtre nécessaire pour tout montrer autour du centre (px, paire, bornée par l'écran). */
  boxW: number
  boxH: number
}

/** Placement de l'image : son point de visée tombe au centre. */
export function imageLayout(input: unknown, natW: number, natH: number, maxW = 8000, maxH = 8000): ImageLayout {
  const c = cleanCross(input)
  const w = Math.max(1, Math.round((natW * c.imageScale) / 100))
  const h = Math.max(1, Math.round((natH * c.imageScale) / 100))
  const ax = Math.round((w * c.imageAx) / 1000)
  const ay = Math.round((h * c.imageAy) / 1000)
  const even = (v: number, max: number) => Math.min(max - (max % 2), 2 * Math.ceil(Math.max(CROSS_BOX / 2, v)))
  return { w, h, dx: -ax, dy: -ay, boxW: even(Math.max(ax, w - ax), maxW), boxH: even(Math.max(ay, h - ay), maxH) }
}

/** Réticule en SVG, centré dans un carré de `box` px. */
export function crosshairSvg(input: unknown, box = CROSS_BOX): string {
  const c = cleanCross(input)
  const t = c.thickness
  const h = t / 2
  const out = c.outline ? ` stroke="#000" stroke-width="2" paint-order="stroke" stroke-opacity="0.85"` : ''
  const shapes: string[] = []
  const rect = (x: number, y: number, w: number, hh: number) => shapes.push(`<rect x="${x}" y="${y}" width="${w}" height="${hh}" fill="${c.color}"${out}/>`)
  if (c.style === 'cross' || c.style === 'cross-dot' || c.style === 't') {
    rect(c.gap, -h, c.size, t) // droite
    rect(-c.gap - c.size, -h, c.size, t) // gauche
    rect(-h, c.gap, t, c.size) // bas
    if (c.style !== 't') rect(-h, -c.gap - c.size, t, c.size) // haut
  }
  if (c.style === 'circle' || c.style === 'circle-dot') {
    const ring = c.outline ? `<circle r="${c.size}" fill="none" stroke="#000" stroke-opacity="0.85" stroke-width="${t + 2}"/>` : ''
    shapes.push(`${ring}<circle r="${c.size}" fill="none" stroke="${c.color}" stroke-width="${t}"/>`)
  }
  if (c.style === 'dot' || c.style === 'cross-dot' || c.style === 'circle-dot') {
    const d = c.dot / 2
    rect(-d, -d, c.dot, c.dot)
  }
  const half = box / 2
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${box}" height="${box}" viewBox="${-half} ${-half} ${box} ${box}" shape-rendering="crispEdges"><g opacity="${c.opacity / 100}">${shapes.join('')}</g></svg>`
}
