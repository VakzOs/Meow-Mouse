import { describe, expect, it } from 'vitest'
import { addWheel, axisMax, buildReport, emptyWheel, minSpeedCm, statsFromStamps } from './testerReport'

describe('TEST/VAK', () => {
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
  it('mesure précise : fréquence et gigue d’après les horodatages, pauses ignorées', () => {
    const stamps = [...Array.from({ length: 400 }, (_, i) => i * 0.125), ...Array.from({ length: 400 }, (_, i) => 1000 + i * 0.125)]
    const s = statsFromStamps(stamps)!
    expect(s.hz).toBeCloseTo(8000, 0)
    expect(s.sd).toBeCloseTo(0, 3)
    expect(s.regular).toBeCloseTo(1)
    expect(statsFromStamps([0, 1, 2])).toBeNull()
  })
  it('passages lents : la médiane garde la vraie fréquence', () => {
    // 70 % des rapports à 125 µs, 30 % espacés (mouvement lent) : moyenne ~5 kHz, médiane 8 kHz.
    const stamps: number[] = [0]
    for (let i = 0; i < 1000; i++) stamps.push(stamps.at(-1)! + (i % 10 < 7 ? 0.125 : 0.5))
    expect(statsFromStamps(stamps)!.hz).toBeCloseTo(8000, 0)
    expect(minSpeedCm(8000, 800)).toBeCloseTo(25.4)
  })
})
