import { describe, expect, it } from 'vitest'
import { FeinmannF01 } from './device'
import { MacroError, decodeMacro, decodeName, encodeMacro, encodeName, keyStroke, type MacroEvent } from './macro'
import { MockFeinmannDongle } from './mock'
import { describe as describeB, isValidBinding } from './protocol'

const hex = (s: string) => Uint8Array.from(s.trim().split(/\s+/).map((h) => parseInt(h, 16)))

/** Trames envoyées par Fusion2 pour la macro « TEST » (capture USB du 26/09). */
const FUSION = {
  length: '00 06 03 06 00 00 01 00 46',
  chunk1:
    '00 06 06 38 00 00 01 00 00 00 00 00 03 07 0c 32 04 07 0c 32 03 07 0c 32 04 07 0c 32 03 07 0c 32 04 07 0c 32 03 07 0c 32 04 07 0c 32 03 16 0c 32 03 04 0c 32 04 16 0c 32 04 04 0c 32 03 16 dc 03',
  chunk2:
    '00 06 06 1a 00 00 01 00 32 00 00 00 0c 32 03 07 0c 32 04 16 0c 32 04 07 0c 32 03 04 0c 32 04 04',
  name: '00 06 05 3a 00 00 01 00 00 00 08 00 54 00 45 00 53 00 54 00',
}
const STREAM = new Uint8Array([...hex(FUSION.chunk1).subarray(12, 62), ...hex(FUSION.chunk2).subarray(12, 32)])

function mouse() {
  const dev = new MockFeinmannDongle()
  const m = new FeinmannF01(dev)
  Object.assign(m, { initialDelayMs: 0, pollIntervalMs: 0, writeSettleMs: 0, verifyDelayMs: 0, writesEnabled: true })
  return { m, dev }
}

describe('encodage des macros', () => {
  it('décode la macro réelle et la réencode à l’identique', () => {
    const ev = decodeMacro(STREAM)
    expect(ev.slice(0, 3)).toEqual([{ kind: 'down', key: 0x07 }, { kind: 'delay', ms: 50 }, { kind: 'up', key: 0x07 }])
    expect(Array.from(encodeMacro(ev))).toEqual(Array.from(STREAM))
  })

  it('découpe les attentes longues en attentes enchaînées', () => {
    const b = encodeMacro([{ kind: 'down', key: 4 }, { kind: 'delay', ms: 600 }, { kind: 'up', key: 4 }])
    expect(Array.from(b)).toEqual([3, 4, 0x0c, 255, 0x0c, 255, 0x0c, 90, 4, 4])
    expect(decodeMacro(b)[1]).toEqual({ kind: 'delay', ms: 600 })
  })

  it('refuse une touche jamais relâchée, une macro vide, une attente invalide', () => {
    expect(() => encodeMacro([{ kind: 'down', key: 4 }])).toThrow('jamais relâchées')
    expect(() => encodeMacro([])).toThrow('vide')
    expect(() => encodeMacro([{ kind: 'delay', ms: 100 }])).toThrow('sans touche')
    expect(() => encodeMacro([{ kind: 'up', key: 4 }])).toThrow(MacroError)
    expect(() => encodeMacro([...keyStroke(4, 10, 10), { kind: 'delay', ms: 0 }])).toThrow('attente')
    expect(() => encodeMacro([{ kind: 'down', key: 0xee }, { kind: 'up', key: 0xee }])).toThrow('non gérée')
  })

  it('refuse une macro trop longue', () => {
    const ev: MacroEvent[] = []
    for (let i = 0; i < 70; i++) ev.push(...keyStroke(4, 10, 10))
    expect(() => encodeMacro(ev)).toThrow('trop longue')
  })

  it('nom en UTF-16LE', () => {
    expect(Array.from(encodeName('TEST'))).toEqual([0x54, 0, 0x45, 0, 0x53, 0, 0x54, 0])
    expect(decodeName(encodeName('Été'))).toBe('Été')
    expect(() => encodeName('  ')).toThrow('vide')
    expect(() => encodeName('x'.repeat(21))).toThrow('trop long')
  })
})

describe('écriture et lecture des macros', () => {
  it('produit exactement les trames de Fusion2', async () => {
    const { m, dev } = mouse()
    await m.writeMacro(1, 'TEST', decodeMacro(STREAM))
    const w = dev.writes.map((f) => f)
    expect(Array.from(w[0].subarray(0, 8))).toEqual([0, 6, 4, 2, 0, 0, 1, 0]) // réinitialisation
    expect(Array.from(w[1].subarray(0, 9))).toEqual(Array.from(hex(FUSION.length)))
    expect(Array.from(w[2].subarray(0, 64))).toEqual(Array.from(hex(FUSION.chunk1))) // checksum compris
    expect(Array.from(w[3].subarray(0, 32))).toEqual(Array.from(hex(FUSION.chunk2)))
    expect(Array.from(w[4].subarray(0, 20))).toEqual(Array.from(hex(FUSION.name)))
  })

  it('relit la macro écrite et la liste', async () => {
    const { m } = mouse()
    const ev = [...keyStroke(0x04, 30, 20), ...keyStroke(0x05, 30, 0)]
    const written = await m.writeMacro(2, 'Combo', ev)
    expect(written.name).toBe('Combo')
    expect(await m.listMacros()).toEqual([2])
    const back = await m.readMacro(2)
    expect(back.events).toEqual(ev)
    expect(back.name).toBe('Combo')
  })

  it('supprime une macro et vérifie la liste', async () => {
    const { m, dev } = mouse()
    await m.writeMacro(1, 'A', keyStroke(4, 10, 10))
    await m.writeMacro(2, 'B', keyStroke(5, 10, 10))
    const before = dev.writes.length
    await m.deleteMacro(1)
    expect(await m.listMacros()).toEqual([2])
    expect(Array.from(dev.writes[before].subarray(1, 4))).toEqual([0x06, 0x04, 0x02])
  })

  it('refuse d’écrire hors mode Modifier', async () => {
    const { m, dev } = mouse()
    m.writesEnabled = false
    await expect(m.writeMacro(1, 'X', keyStroke(4, 10, 10))).rejects.toThrow('Écritures désactivées')
    expect(dev.writes).toHaveLength(0)
  })
})

describe('affectation d’une macro à un bouton', () => {
  it('valide les 3 modes', () => {
    expect(isValidBinding([4, 1, 0, 3])).toBe(true)
    expect(isValidBinding([5, 1, 0, 0])).toBe(true)
    expect(isValidBinding([6, 2, 0, 0])).toBe(true)
    expect(isValidBinding([4, 1, 0, 0])).toBe(false) // 0 répétition
    expect(isValidBinding([5, 1, 0, 2])).toBe(false)
    expect(isValidBinding([4, 0, 0, 1])).toBe(false)
    expect(isValidBinding([4, 1, 0])).toBe(false)
  })

  it('trame capturée [0b 04 01 00 01] et relecture sur 4 octets', async () => {
    const { m, dev } = mouse()
    expect(await m.setButton(0x0b, [4, 1, 0, 1], 1)).toEqual([4, 1, 0, 1])
    expect(Array.from(dev.writes[0].subarray(7, 12))).toEqual([0x0b, 4, 1, 0, 1])
    expect(await m.setButton(0x05, [6, 1, 0, 0], 1)).toEqual([6, 1, 0, 0])
    expect(describeB([6, 1, 0, 0])).toBe("Macro n° 1 jusqu'au prochain appui")
    expect(describeB([4, 1, 0, 3])).toBe('Macro n° 1 ×3')
  })
})
