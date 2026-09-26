import { describe, expect, it } from 'vitest'
import { estimateRate, onPress, onRelease, type ButtonStats } from './MouseTester'

const empty: ButtonStats = { down: false, presses: 0, chatters: 0, minGap: null, lastHold: null, lastUp: null, lastDown: null }

describe('testeur de souris', () => {
  it('compte les appuis et mesure la durée d’appui', () => {
    let s = onPress(empty, 1000, 80)
    s = onRelease(s, 1090)
    expect(s).toMatchObject({ presses: 1, down: false, lastHold: 90, chatters: 0 })
  })

  it('signale un double-clic parasite (écart < seuil)', () => {
    let s = onRelease(onPress(empty, 0, 80), 60)
    s = onRelease(onPress(s, 95, 80), 150) // écart 35 ms : suspect
    s = onRelease(onPress(s, 400, 80), 460) // écart 250 ms : normal
    expect(s.presses).toBe(3)
    expect(s.chatters).toBe(1)
    expect(s.minGap).toBe(35)
  })

  it('estime le polling à partir des horodatages', () => {
    const at = (hz: number, n = 200) => Array.from({ length: n }, (_, i) => i * (1000 / hz))
    expect(estimateRate(at(1000))).toBeCloseTo(1000, 0)
    expect(estimateRate(at(8000))).toBeCloseTo(8000, 0)
    expect(estimateRate(at(125))).toBeCloseTo(125, 0)
    expect(estimateRate(at(1000, 5))).toBeNull() // pas assez d'échantillons
  })

  it('ignore les pauses de mouvement', () => {
    const t = [...Array.from({ length: 50 }, (_, i) => i), ...Array.from({ length: 50 }, (_, i) => 5000 + i)]
    expect(estimateRate(t)).toBeCloseTo(1000, 0)
  })
})

describe('seuil par défaut', () => {
  it('un double-clic volontaire rapide (45 ms) n’est pas signalé, un rebond (6 ms) oui', async () => {
    const { DEFAULT_CHATTER_MS } = await import('./MouseTester')
    let s = onRelease(onPress(empty, 0, DEFAULT_CHATTER_MS), 70)
    s = onRelease(onPress(s, 115, DEFAULT_CHATTER_MS), 180) // humain : 45 ms
    expect(s.chatters).toBe(0)
    s = onRelease(onPress(s, 186, DEFAULT_CHATTER_MS), 190) // rebond : 6 ms
    expect(s.chatters).toBe(1)
  })
})
