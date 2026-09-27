import { describe, expect, it } from 'vitest'
import { MAX_GAP_MS, addDischarge, dischargeRate, dischargeSpan, formatRemaining } from './discharge'

const H = 3600_000

describe('autonomie sur batterie', () => {
  it('attend deux baisses complètes avant d’estimer', () => {
    let p = addDischarge([], 0, 90)
    p = addDischarge(p, 10 * 60_000, 90)
    expect(dischargeRate(p)).toBeNull()
    p = addDischarge(p, 0.5 * H, 89)
    expect(dischargeRate(p)).toBeNull()
    p = addDischarge(p, 1.5 * H, 88)
    expect(dischargeRate(p)).toBe(H)
    p = addDischarge(p, 3.5 * H, 86)
    expect(dischargeRate(p)).toBe(H)
    expect(dischargeSpan(p)).toBe(3)
  })

  it('ignore une remontée d’1 % mais repart de zéro après une recharge', () => {
    let p = [{ t: 0, level: 80 }, { t: H, level: 79 }, { t: 2 * H, level: 78 }]
    expect(addDischarge(p, 2.1 * H, 79)).toBe(p)
    p = addDischarge(p, 3 * H, 95)
    expect(p).toEqual([{ t: 3 * H, level: 95 }])
  })

  it('repart de zéro après une longue pause', () => {
    const p = [{ t: 0, level: 80 }, { t: H, level: 79 }]
    expect(addDischarge(p, H + MAX_GAP_MS + 1, 70)).toEqual([{ t: H + MAX_GAP_MS + 1, level: 70 }])
  })

  it('formate en minutes, heures puis jours', () => {
    expect(formatRemaining(20 * 60_000)).toBe('20 min')
    expect(formatRemaining(31 * H)).toBe('31 h')
    expect(formatRemaining(53 * H)).toBe('2 j 5 h')
  })

  it('ignore une lecture ratée à 255 %', () => {
    const p = [{ t: 0, level: 80 }, { t: H, level: 79 }]
    expect(addDischarge(p, 2 * H, 255)).toBe(p)
  })
})
