import { describe, expect, it } from 'vitest'
import { eraseFill } from './eraseFill'

/** Image w × h d'après une grille de lettres : G gris, R rose, B noir. */
function img(rows: string[]) {
  const col: Record<string, number[]> = { G: [60, 60, 60], g: [66, 62, 60], R: [230, 120, 200], B: [10, 10, 10] }
  const d = new Uint8ClampedArray(rows.length * rows[0].length * 4)
  rows.join('').split('').forEach((c, i) => d.set([...col[c], 255], i * 4))
  return { d, w: rows[0].length, h: rows.length }
}
const alpha = (d: Uint8ClampedArray) => Array.from({ length: d.length / 4 }, (_, i) => (d[i * 4 + 3] ? 1 : 0)).join('')

describe('gomme magique', () => {
  it('efface le cadre contigu sans traverser la bordure rose', () => {
    const { d, w, h } = img(['GGGGG', 'GRRRG', 'GRBRG', 'GRRRG', 'GgGGG'])
    expect(eraseFill(d, w, h, 0, 0, 5)).toBe(16) // le gris proche (g) compris
    expect(alpha(d)).toBe('00000' + '01110' + '01110' + '01110' + '00000')
  })

  it('tolérance nulle : seulement la couleur exacte', () => {
    const { d, w, h } = img(['GGGGG', 'GRRRG', 'GRBRG', 'GRRRG', 'GgGGG'])
    expect(eraseFill(d, w, h, 0, 0, 0)).toBe(15)
  })

  it('partout : la couleur même hors de la zone cliquée', () => {
    const { d, w, h } = img(['BRB', 'RRR', 'BRB'])
    expect(eraseFill(d, w, h, 0, 0, 5, true)).toBe(4)
    expect(eraseFill(d, w, h, 1, 1, 5)).toBe(5)
    expect(alpha(d)).toBe('000000000')
  })

  it('ne traverse pas les zones déjà effacées', () => {
    // Deux zones noires séparées par du rose : effacer le rose puis cliquer à
    // gauche ne doit pas atteindre le noir de droite.
    const { d, w, h } = img(['BRB'])
    eraseFill(d, w, h, 1, 0, 0)
    expect(eraseFill(d, w, h, 0, 0, 0)).toBe(1)
    expect(alpha(d)).toBe('001')
  })

  it('clic sur une zone déjà transparente : rien', () => {
    const { d, w, h } = img(['BB'])
    eraseFill(d, w, h, 0, 0, 0)
    expect(eraseFill(d, w, h, 0, 0, 100)).toBe(0)
  })
})
