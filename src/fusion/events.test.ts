import { describe, expect, it } from 'vitest'
import { hasEventChannel, parseDongleEvent } from './events'

describe('événements du dongle', () => {
  it('décode un changement de palier (palier 1 à 6, DPI en petit-boutiste)', () => {
    expect(parseDongleEvent(5, Uint8Array.from([0x05, 3, 0x40, 0x06]))).toEqual({ kind: 'dpi', stage: 3, dpi: 1600 })
  })
  it('décode la qualité du signal', () => {
    expect(parseDongleEvent(5, Uint8Array.from([0x0d, 92]))).toEqual({ kind: 'signal', percent: 92 })
  })
  it('ignore les autres rapports', () => {
    expect(parseDongleEvent(4, Uint8Array.from([0x05, 3, 0x40, 0x06]))).toBeNull()
    expect(parseDongleEvent(5, Uint8Array.from([0x01, 0]))).toBeNull()
  })
  it('reconnaît l’interface des événements (diagnostic réel du dongle)', () => {
    const souris = [
      { usagePage: 0x01, usage: 128, inputReports: [] },
      { usagePage: 0x0c, usage: 1, inputReports: [{ reportId: 2 }] },
      { usagePage: 0x01, usage: 0, inputReports: [{ reportId: 4 }] },
      { usagePage: 0x01, usage: 6, inputReports: [] },
      { usagePage: 0x01, usage: 0, inputReports: [{ reportId: 5 }] },
    ] as unknown as HIDCollectionInfo[]
    const commande = [{ usagePage: 0xffff, usage: 1, inputReports: [{ reportId: 0 }] }] as unknown as HIDCollectionInfo[]
    expect(hasEventChannel({ collections: souris })).toBe(true)
    expect(hasEventChannel({ collections: commande })).toBe(false)
  })
})
