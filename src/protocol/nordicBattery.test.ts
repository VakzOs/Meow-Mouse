import { describe, expect, it } from 'vitest'
import { stableLevel } from './nordicBattery'

describe('batterie X2 V2 (pourcentage de la souris, comme la F01)', () => {
  const t0 = 1_000_000
  it('affiche la valeur de la souris', () => {
    expect(stableLevel(null, 37, false, t0)).toBe(37)
    expect(stableLevel({ level: 30, at: t0 }, 29, false, t0 + 1000)).toBe(29)
    expect(stableLevel({ level: 30, at: t0 }, 45, true, t0 + 1000)).toBe(45)
  })

  it('ignore les petits tremblements à contre-sens', () => {
    expect(stableLevel({ level: 30, at: t0 }, 35, false, t0 + 1000)).toBe(30) // 30 → 35 hors charge
    expect(stableLevel({ level: 40, at: t0 }, 36, true, t0 + 1000)).toBe(40) // baisse en charge
    expect(stableLevel({ level: 30, at: t0 }, 60, false, t0 + 1000)).toBe(60) // vraie remontée (chargée ailleurs)
    expect(stableLevel({ level: 30, at: t0 }, 35, false, t0 + 31 * 60_000)).toBe(35) // > 30 min : la mesure
  })
})
