import { describe, expect, it } from 'vitest'
// Module du processus principal (CommonJS), testé tel quel.
import { cleanLibrary, migrate, nextScript } from '../electron/lua/library.cjs'

describe('bibliothèque MEOW/SCRIPT', () => {
  it('reprend l’ancien format : un script par profil devient « Script 1 »', () => {
    const { lib: l, codes } = migrate({ 1: { enabled: true, block: ['X2', 'L'] } }, (p) => (p === 1 ? 'print(1)' : ''))
    expect(l.profiles[1]).toEqual({ enabled: true, active: 's1', scripts: [{ id: 's1', name: 'Script 1', block: ['X2'], key: '' }] })
    expect(l.profiles[2]).toEqual({ enabled: false, active: null, scripts: [] })
    expect(codes).toEqual([{ p: 1, id: 's1', code: 'print(1)' }])
  })
  it('garde un seul script actif valide et des identifiants uniques', () => {
    const l = cleanLibrary({ profiles: { 1: { enabled: true, active: 'zz', scripts: [{ id: 'a', name: ' Tir ' }, { id: 'a' }, { name: '' }] } } })
    const p = l.profiles[1]
    expect(p.active).toBe('a')
    expect(new Set(p.scripts.map((s) => s.id)).size).toBe(3)
    expect(p.scripts.map((s) => s.name)).toEqual(['Tir', 'Script 2', 'Script 3'])
  })
  it('un raccourci ne sert qu’une fois', () => {
    const l = cleanLibrary({
      keys: { cycle: 'CommandOrControl+Alt+S', toggle: 'CommandOrControl+Alt+S' },
      profiles: { 1: { scripts: [{ id: 'a', key: 'F9' }, { id: 'b', key: 'F9' }, { id: 'c', key: '<x>' }] } },
    })
    expect(l.keys).toEqual({ cycle: 'CommandOrControl+Alt+S', toggle: '' })
    expect(l.profiles[1].scripts.map((s) => s.key)).toEqual(['F9', '', ''])
  })
  it('script suivant, en boucle', () => {
    const p = { active: 'b', scripts: [{ id: 'a' }, { id: 'b' }] }
    expect(nextScript(p)).toBe('a')
    expect(nextScript({ active: null, scripts: [] })).toBeNull()
  })
})
