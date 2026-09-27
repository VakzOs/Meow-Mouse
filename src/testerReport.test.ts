import { describe, expect, it } from 'vitest'
import { addWheel, axisMax, buildReport, emptyWheel, pollPoint, regularityOf } from './testerReport'

describe('TEST/VAK', () => {
  it('repère un cran à contresens au milieu d’un défilement, pas un vrai changement de sens', () => {
    let w = emptyWheel()
    for (const t of [0, 20, 40, 60]) w = addWheel(w, t, 1) // 4 crans vers le bas
    w = addWheel(w, 75, -1) // parasite
    w = addWheel(w, 95, 1)
    expect(w.reversals).toBe(1)
    w = addWheel(w, 600, -1) // l'utilisateur remonte, bien plus tard
    expect(w.reversals).toBe(1)
    expect([w.up, w.down]).toEqual([2, 5])
  })
  it('convertit les statistiques Windows en Hz et régularité', () => {
    expect(pollPoint({ n: 2000, mean: 125, min: 100, max: 160, sd: 10 }, 0).hz).toBe(8000)
    expect(regularityOf({ mean: 125, sd: 10 })).toBeCloseTo(0.92)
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
    expect(r).toContain('Windows (Raw Input) : 8 kHz')
    expect(r).toContain('Clic gauche : 12 appuis, 1 double-clic parasite, écart min 6 ms')
    expect(r).toContain('DPI réel : 790, 810 → moyenne 800 (0,0 % du réglage)')
  })
})
