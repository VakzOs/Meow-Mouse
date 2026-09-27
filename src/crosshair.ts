// CROSS/VAK : dessin du réticule (SVG), partagé par l'aperçu de la page et la
// fenêtre affichée par-dessus le jeu (crosshair.html).

export type CrossStyle = 'cross' | 'cross-dot' | 'dot' | 'circle' | 'circle-dot' | 't'

export interface CrossConfig {
  enabled: boolean
  /** Seulement dans les jeux où CROSS/VAK est coché (section Jeux). */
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
}

export const CROSS_DEFAULT: CrossConfig = {
  enabled: false, onlyGames: true, style: 'cross-dot', color: '#ffd60a', size: 8, thickness: 2, gap: 4, dot: 2, outline: true, opacity: 100,
}

export const CROSS_STYLES: CrossStyle[] = ['cross', 'cross-dot', 'dot', 'circle', 'circle-dot', 't']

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
  }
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
