import { describe, expect, it } from 'vitest'
import { adviseDebounce, estimateRate, measuredDpi, onPress, onRelease, regularity, type ButtonStats } from './MouseTester'

const empty: ButtonStats = { down: false, presses: 0, chatters: 0, minGap: null, maxChatterGap: null, lastHold: null, lastUp: null, lastDown: null }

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
  it('un double-clic à deux doigts (15 ms) n’est pas signalé, un rebond (4 ms) oui', async () => {
    const { DEFAULT_CHATTER_MS } = await import('./MouseTester')
    let s = onRelease(onPress(empty, 0, DEFAULT_CHATTER_MS), 70)
    s = onRelease(onPress(s, 85, DEFAULT_CHATTER_MS), 180) // deux doigts : 15 ms
    expect(s.chatters).toBe(0)
    s = onRelease(onPress(s, 184, DEFAULT_CHATTER_MS), 190) // rebond : 4 ms
    expect(s.chatters).toBe(1)
  })
})

describe('conseils du testeur', () => {
  it('conseille un debounce au-dessus du plus long rebond', () => {
    let s = onRelease(onPress(empty, 0, 10), 60)
    s = onRelease(onPress(s, 66, 10), 120) // rebond de 6 ms
    expect(s.maxChatterGap).toBe(6)
    expect(adviseDebounce([s], 2)).toContain('règle le debounce à 8 ms')
    expect(adviseDebounce([s], 10)).toContain('déjà à 10 ms')
  })
  it('propose de baisser le debounce sans rebond, après 50 clics', () => {
    const s = { ...empty, presses: 60 }
    expect(adviseDebounce([s], 3)).toContain('essayer 2 ms')
    expect(adviseDebounce([{ ...empty, presses: 10 }], 3)).toBeNull()
  })
  it('mesure le DPI réel et la régularité', () => {
    expect(measuredDpi(3150, 0, 10)).toBeCloseTo(800, 0) // 3150 comptes sur 10 cm
    const regular = Array.from({ length: 100 }, (_, i) => i)
    expect(regularity(regular)).toBe(1)
    const jitter = Array.from({ length: 100 }, (_, i) => i + (i % 2 ? 0.5 : 0))
    expect(regularity(jitter)).toBeCloseTo(0.5, 1) // un envoi sur deux décalé
  })
})
