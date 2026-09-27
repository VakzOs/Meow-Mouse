import { describe, expect, it } from 'vitest'
import { addReading, chargeEta, formatEta } from './charge'

describe('estimation de la charge', () => {
  it('attend un pourcentage complet, puis extrapole', () => {
    let p = addReading([], 0, 50) // lecture en cours de 50 %
    expect(chargeEta(p, 50)).toBeNull()
    p = addReading(p, 30_000, 51)
    p = addReading(p, 30_500, 51) // même niveau : ignoré
    expect(p).toHaveLength(2)
    expect(chargeEta(p, 51)).toBeNull()
    p = addReading(p, 90_000, 52) // 1 % par minute
    const eta = chargeEta(p, 52)!
    // 28 % rapides (52→79) + 20 % lents (80→99) × 1,6 = 28 + 32 = 60 min
    expect(Math.round(eta / 60_000)).toBe(60)
    expect(formatEta(eta)).toBe('1 h 00')
  })

  it('100 % : terminé ; une baisse ne compte pas', () => {
    expect(chargeEta([], 100)).toBe(0)
    const p = addReading(addReading([], 0, 60), 1000, 59)
    expect(p).toEqual([{ t: 0, level: 60 }])
    expect(formatEta(5 * 60_000)).toBe('5 min')
  })
})

describe('vitesse de la dernière charge', () => {
  it('fastRate + etaFromRate redonnent la même estimation', async () => {
    const { addReading, chargeEta, etaFromRate, fastRate } = await import('./charge')
    let p = addReading([], 0, 50)
    p = addReading(p, 30_000, 51)
    p = addReading(p, 90_000, 52)
    const r = fastRate(p)!
    expect(r).toBe(60_000)
    expect(etaFromRate(r, 52)).toBe(chargeEta(p, 52))
  })
})

describe('lecture ratée', () => {
  it('ignore 255 % pendant la charge', () => {
    const p = [{ t: 0, level: 50 }]
    expect(addReading(p, 1000, 255)).toBe(p)
  })
})
