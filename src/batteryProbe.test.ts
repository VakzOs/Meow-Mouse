import { describe, expect, it } from 'vitest'
import { voltageGuesses } from './batteryProbe'

describe('sonde batterie', () => {
  it('repère une tension en millivolts (petit ou gros boutiste)', () => {
    // 3920 mV = 0x0F50 : LE 50 0F ; BE 0F 50
    const g = voltageGuesses([
      { reg: 4, sub: 2, bytes: [0, 0x50, 0x0f, 0, 0] },
      { reg: 5, sub: 2, bytes: null },
      { reg: 6, sub: 1, bytes: [70, 0, 0] },
    ])
    expect(g.find((x) => x.order === 'LE')).toMatchObject({ reg: 4, at: 1, mv: 3920 })
    expect(g.every((x) => x.reg === 4)).toBe(true)
  })
})
