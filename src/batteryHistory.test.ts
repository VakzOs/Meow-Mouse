import { describe, expect, it } from 'vitest'
import { EVERY_MS, GAP_MS, KEEP_MS, addSample, chargeSpans, parseHistory, segments, type Sample } from './batteryHistory'

const M = 60_000

describe('historique de la batterie', () => {
  it('ne garde un point que si quelque chose change, ou toutes les 10 min', () => {
    let h: Sample[] = addSample([], 0, 80, false)
    h = addSample(h, M, 80, false)
    expect(h).toHaveLength(1)
    h = addSample(h, 2 * M, 79, false)
    h = addSample(h, 2 * M + EVERY_MS, 79, false)
    h = addSample(h, 3 * M + EVERY_MS, 79, true)
    expect(h.map((s) => s[1])).toEqual([80, 79, 79, 79])
    expect(addSample(h, 4 * M + EVERY_MS, 255, false)).toBe(h) // lecture ratée
  })
  it('oublie ce qui a plus de 7 jours', () => {
    const h: Sample[] = [[0, 90, 0], [KEEP_MS / 2, 50, 0]]
    expect(addSample(h, KEEP_MS + 1000, 40, false).map((s) => s[0])).toEqual([KEEP_MS / 2, KEEP_MS + 1000])
  })
  it('coupe la courbe aux trous et repère les charges', () => {
    const h: Sample[] = [[0, 50, 0], [10 * M, 49, 0], [10 * M + GAP_MS + 1, 40, 1], [11 * M + GAP_MS, 60, 1], [12 * M + GAP_MS, 60, 0]]
    expect(segments(h, 0, Infinity).map((s) => s.length)).toEqual([2, 3])
    expect(chargeSpans(h, 0, Infinity)).toEqual([[10 * M + GAP_MS + 1, 12 * M + GAP_MS]])
  })
  it('relit un stockage abîmé sans planter', () => {
    expect(parseHistory('oups')).toEqual([])
    expect(parseHistory('[[1,50,0],[2,255,0],"x"]')).toEqual([[1, 50, 0]])
  })
})
