import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { CROSS_BOX, cleanCross, crosshairSvg, imageLayout, patchImage, renameImagePrefs, selectImage } from './crosshair'

describe('MEOW/CROSS', () => {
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

describe('MEOW/CROSS : images', () => {
  const req = createRequire(import.meta.url)
  const { cleanCrossLoose } = req('../electron/crosshair.cjs')
  const { sniff, workshopId } = req('../electron/cross-images.cjs')

  it("n'accepte que des noms de la bibliothèque", () => {
    expect(cleanCross({ image: 'ws-3216272994.png' }).image).toBe('ws-3216272994.png')
    expect(cleanCross({ image: '../../secret.png' }).image).toBe('')
    expect(cleanCross({ image: 'x.svg' }).image).toBe('')
    expect(cleanCrossLoose({ image: 'ws-3216272994.png', imageAx: 12 })).toMatchObject({ image: 'ws-3216272994.png', imageAx: 12 })
    expect(cleanCrossLoose({ image: '..\\a.png' }).image).toBeUndefined()
  })

  it('place le point de visée au centre et agrandit la fenêtre', () => {
    // Image 371 × 487, doigt (pointe) à gauche, vers le milieu de la hauteur.
    const l = imageLayout({ image: 'a.png', imageAx: 10, imageAy: 400, imageScale: 100 }, 371, 487)
    expect(l).toMatchObject({ w: 371, h: 487, dx: -4, dy: -195 })
    expect(l.boxW).toBe(2 * 367)
    expect(l.boxH).toBe(2 * 292)
    // Petite image : jamais plus petit que la fenêtre du réticule.
    expect(imageLayout({ imageScale: 10 }, 100, 100)).toMatchObject({ w: 10, boxW: CROSS_BOX, boxH: CROSS_BOX })
    // Bornée par l'écran.
    expect(imageLayout({ imageScale: 400 }, 1000, 1000, 1920, 1080)).toMatchObject({ boxW: 1920, boxH: 1080 })
  })

  it("reconnaît les liens du Workshop et le type d'image", () => {
    expect(workshopId('https://steamcommunity.com/sharedfiles/filedetails/?id=3216272994')).toBe('3216272994')
    expect(workshopId('https://steamcommunity.com/sharedfiles/filedetails/?l=french&id=3216272994&searchtext=')).toBe('3216272994')
    expect(workshopId(' 3216272994 ')).toBe('3216272994')
    expect(workshopId('https://example.com/')).toBeNull()
    expect(sniff(Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0, 0, 0, 0]))).toBe('png')
    expect(sniff(Buffer.from('GIF89a000000'))).toBe('gif')
    expect(sniff(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull()
  })
})

describe('MEOW/CROSS : réglage mémorisé par image', () => {
  it('chaque image garde son point de visée et sa taille', () => {
    let c = cleanCross({ image: 'a.png' })
    c = cleanCross({ ...c, ...patchImage(c, { imageAx: 120, imageAy: 300 }) })
    c = cleanCross({ ...c, ...patchImage(c, { imageScale: 60 }) })
    c = cleanCross({ ...c, ...selectImage(c, 'b.png') })
    expect(c).toMatchObject({ image: 'b.png', imageAx: 500, imageAy: 500, imageScale: 100 })
    c = cleanCross({ ...c, ...patchImage(c, { imageAx: 900 }) })
    c = cleanCross({ ...c, ...selectImage(c, 'a.png') })
    expect(c).toMatchObject({ image: 'a.png', imageAx: 120, imageAy: 300, imageScale: 60 })
    c = cleanCross({ ...c, ...selectImage(c, 'b.png') })
    expect(c.imageAx).toBe(900)
  })

  it('suit une retouche enregistrée, disparaît avec l’image', () => {
    const c = cleanCross({ image: 'a.png', imagePrefs: { 'a.png': { ax: 1, ay: 2, scale: 30 }, '../x.png': { ax: 1 } } })
    expect(Object.keys(c.imagePrefs)).toEqual(['a.png'])
    expect(renameImagePrefs(c, 'a.png', 'a-e1.png')).toEqual({ 'a-e1.png': { ax: 1, ay: 2, scale: 30 } })
    expect(renameImagePrefs(c, 'a.png', null)).toEqual({})
  })
})
