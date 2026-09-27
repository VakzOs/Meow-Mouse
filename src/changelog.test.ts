import { describe, expect, it } from 'vitest'
import { CHANGELOG, compareVersions, releasesSince } from './changelog'

describe('nouveautés', () => {
  it('compare les versions numériquement', () => {
    expect(compareVersions('0.9.1', '0.10.0')).toBeLessThan(0)
    expect(compareVersions('0.24.1', '0.24.1')).toBe(0)
    expect(compareVersions('1.0.0', '0.99.9')).toBeGreaterThan(0)
  })
  it('liste ce qui est arrivé depuis la version vue', () => {
    const log = [{ version: '0.3.0', items: ['c'] }, { version: '0.2.0', items: ['b'] }, { version: '0.1.0', items: ['a'] }]
    expect(releasesSince('0.1.0', '0.3.0', log).map((r) => r.version)).toEqual(['0.3.0', '0.2.0'])
    expect(releasesSince('0.3.0', '0.3.0', log)).toEqual([])
  })
  it('le journal est trié du plus récent au plus ancien', () => {
    for (let i = 1; i < CHANGELOG.length; i++) expect(compareVersions(CHANGELOG[i - 1].version, CHANGELOG[i].version)).toBeGreaterThan(0)
  })
})
