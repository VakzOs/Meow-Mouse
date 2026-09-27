import { describe, expect, it } from 'vitest'
import { cleanCross, crosshairSvg } from './crosshair'

describe('CROSS/VAK', () => {
  it('dessine une croix avec point : 4 branches + le point', () => {
    const svg = crosshairSvg({ style: 'cross-dot', size: 8, thickness: 2, gap: 4, dot: 2 })
    expect(svg.match(/<rect/g)).toHaveLength(5)
    expect(svg).toContain('x="4" y="-1" width="8" height="2"') // branche droite après l'écart
  })
  it('style T : pas de branche du haut ; cercle : un cercle', () => {
    expect(crosshairSvg({ style: 't' }).match(/<rect/g)).toHaveLength(3)
    expect(crosshairSvg({ style: 'circle', outline: false }).match(/<circle/g)).toHaveLength(1)
  })
  it('valide les réglages (couleur, bornes)', () => {
    const c = cleanCross({ color: 'red"/><script>', size: 999, opacity: 0, style: 'x' })
    expect(c.color).toBe('#ffd60a')
    expect(c.size).toBe(40)
    expect(c.opacity).toBe(10)
    expect(c.style).toBe('cross-dot')
    expect(crosshairSvg({ color: 'red"/><script>' })).not.toContain('script')
  })
})
