import { describe, expect, it } from 'vitest'
import { addWheel, axisMax, buildReport, emptyWheel, minSpeedCm, statsFromStamps } from './testerReport'

describe('MEOW/TEST', () => {
  it('repère un cran isolé à contresens (molette usée)', () => {
    let w = emptyWheel()
    for (const t of [0, 20, 40, 60]) w = addWheel(w, t, 1) // 4 crans vers le bas
    w = addWheel(w, 75, -1) // parasite…
    w = addWheel(w, 95, 1) // …puis retour aussitôt vers le bas
    expect(w.reversals).toBe(1)
    expect([w.up, w.down]).toEqual([1, 5])
  })
  it('ne compte pas les allers-retours volontaires', () => {
    let w = emptyWheel()
    for (let round = 0; round < 5; round++) {
      const base = round * 200
      for (let i = 0; i < 4; i++) w = addWheel(w, base + i * 15, 1) // vers le bas
      for (let i = 0; i < 4; i++) w = addWheel(w, base + 70 + i * 15, -1) // puis aussitôt vers le haut
    }
    expect(w.reversals).toBe(0)
    expect([w.up, w.down]).toEqual([20, 20])
  })
  it('gradue l’axe à la fréquence courante qui encadre le maximum', () => {
    expect(axisMax([7900])).toBe(8000)
    expect(axisMax([950])).toBe(1000)
  })
  it('écrit un rapport lisible', () => {
    const r = buildReport({
      date: new Date(2026, 8, 27, 12, 0), app: 'pulsar-vak 0.28.0',
      mouse: { model: 'Feinmann F01', pollingHz: 8000, dpi: 800, debounceMs: 2 },
      windows: { hz: 7980, peak: 8010, sd: 12, regular: 0.9 },
      browser: { hz: 1000, peak: 1000, regular: 0.95 },
      buttons: [{ label: 'Clic gauche', presses: 12, chatters: 1, minGap: 6 }],
      wheel: { ...emptyWheel(), up: 3, down: 4, reversals: 0 },
      dpiTrials: [790, 810], advice: 'Aucun rebond.',
    })
    expect(r).toContain('Mesure précise (souris capturée) : 8 kHz')
    expect(r).toContain('Clic gauche : 12 appuis, 1 double-clic parasite, écart min 6 ms')
    expect(r).toContain('DPI réel : 790, 810 → moyenne 800 (0,0 % du réglage)')
  })
  it('mesure précise : rapports comptés par tranches, pauses ignorées', () => {
    const stamps = [...Array.from({ length: 4000 }, (_, i) => i * 0.125), ...Array.from({ length: 4000 }, (_, i) => 2000 + i * 0.125)]
    const s = statsFromStamps(stamps)!
    expect(s.hz).toBeCloseTo(8000, -1)
    expect(s.regular).toBeCloseTo(1)
    expect(statsFromStamps([0, 1, 2])).toBeNull()
  })
  it('rapports reçus par paquets : pas de fréquence gonflée (9-11 kHz)', () => {
    // Même 8 kHz, mais reçus par paires collées (10 µs puis 240 µs).
    const stamps: number[] = [0]
    for (let i = 0; i < 8000; i++) stamps.push(stamps.at(-1)! + (i % 2 ? 0.24 : 0.01))
    expect(statsFromStamps(stamps)!.hz).toBeGreaterThan(7800)
    expect(statsFromStamps(stamps)!.hz).toBeLessThan(8200)
  })
  it('passages lents : la fréquence reste celle des mouvements rapides', () => {
    const stamps: number[] = [0]
    for (let k = 0; k < 20; k++) {
      const fast = k % 2 === 0
      for (let i = 0; i < 800; i++) stamps.push(stamps.at(-1)! + (fast ? 0.125 : 0.25)) // 100 ms à 8K, 200 ms à 4K
    }
    expect(statsFromStamps(stamps)!.hz).toBeCloseTo(8000, -2)
    expect(minSpeedCm(8000, 800)).toBeCloseTo(25.4)
  })
})
