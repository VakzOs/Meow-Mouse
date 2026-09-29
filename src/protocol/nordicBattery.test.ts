import { describe, expect, it } from 'vitest'
import { levelFromVoltage, smoothLevel } from './nordicBattery'

describe('batterie X2 V2 (méthode du pilote Pulsar)', () => {
  it('pourcentage depuis la tension (mesures réelles)', () => {
    expect(levelFromVoltage(3725, false)).toBe(31) // la souris disait 30
    expect(levelFromVoltage(3733, false)).toBe(32)
    expect(levelFromVoltage(3720, false)).toBe(30)
    expect(levelFromVoltage(4200, false)).toBe(100)
    expect(levelFromVoltage(4200, true)).toBe(99)
    expect(levelFromVoltage(3000, false)).toBe(0)
  })

  it('lisse : pas de saut de 50 à 25 %', () => {
    const t0 = 1_000_000
    const prev = { level: 50, at: t0 }
    expect(smoothLevel(prev, 25, false, t0 + 30_000)).toBe(50) // < 1 min : inchangé
    expect(smoothLevel(prev, 25, false, t0 + 600_000)).toBe(42) // 10 min : -8 % au plus
    expect(smoothLevel(prev, 60, false, t0 + 600_000)).toBe(50) // ne remonte pas hors charge
    expect(smoothLevel(prev, 60, true, t0 + 600_000)).toBe(50) // en charge : +10 de surtension, pas de montée
    expect(smoothLevel(prev, 75, true, t0 + 600_000)).toBe(65) // en charge : monte (mesure - 10)
    expect(smoothLevel({ level: 23, at: t0 }, 39, true, t0 + 5_000)).toBe(23) // branchement : pas de saut de 23 à 39
    expect(smoothLevel(prev, 25, false, t0 + 40 * 60_000)).toBe(25) // > 30 min : la mesure
    expect(smoothLevel(null, 37, false, t0)).toBe(37)
  })
})
