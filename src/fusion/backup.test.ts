import { describe, expect, it } from 'vitest'
import { BackupError, diffBackup, parseBackup, toBackup } from './backup'
import { FeinmannF01 } from './device'
import { MockFeinmannDongle } from './mock'

function writableMouse(dev = new MockFeinmannDongle()) {
  const m = new FeinmannF01(dev)
  m.initialDelayMs = 0
  m.pollIntervalMs = 0
  m.writeSettleMs = 0
  m.verifyDelayMs = 0
  m.writesEnabled = true
  return { m, dev }
}

/** Configuration relevée sur la vraie F01 (2026-09-26). */
function realF01() {
  const dev = new MockFeinmannDongle()
  Object.assign(dev.state, {
    polling: 0x08, debounce: 3, motionSync: 1, angle: 1, ripple: 1, lod: 8,
    powerSaving: 900, lowPower: 10, dpis: [400, 800, 1200, 3200, 6400, 12800], activeStage: 3,
  })
  return dev
}

describe('sauvegarde JSON', () => {
  it('aller-retour : sauvegarder puis relire donne les mêmes réglages', async () => {
    const { m } = writableMouse(realF01())
    const b = toBackup(await m.readAll(), 'test', new Date('2026-09-26T15:30:00Z'))
    expect(b.settings).toEqual({
      pollingHz: 1000,
      dpi: { active: 3, stages: [400, 800, 1200, 3200, 6400, 12800] },
      lodMm: 0.8, debounceMs: 3, motionSync: true, angleSnap: true, ripple: true,
      powerSavingSeconds: 900, lowPowerThreshold: 10,
    })
    expect(parseBackup(JSON.stringify(b)).settings).toEqual(b.settings)
  })

  it('restaure une configuration sur une souris modifiée', async () => {
    const saved = toBackup(await writableMouse(realF01()).m.readAll(), 'test')
    const { m, dev } = writableMouse() // réglages par défaut du simulateur
    const before = await m.readAll()
    const changes = diffBackup(before, parseBackup(JSON.stringify(saved)))
    expect(changes.map((c) => c.label)).toEqual([
      'Paliers DPI', 'LOD', 'Debounce', 'Motion Sync', 'Angle snapping', 'Ripple control', 'Veille',
    ])
    let snap = before
    for (const c of changes) {
      await c.apply(m, snap.activeProfile)
      snap = c.update(snap)
    }
    const after = await m.readAll()
    expect(toBackup(after, 'test').settings).toEqual(saved.settings)
    expect(toBackup(snap, 'test').settings).toEqual(saved.settings)
    expect(diffBackup(after, saved)).toEqual([])
    expect(dev.state.lod).toBe(8)
  })

  it('palier actif seul : commande dédiée, pas de réécriture de la table', async () => {
    const { m, dev } = writableMouse(realF01())
    const cur = await m.readAll()
    const b = toBackup(cur, 'test')
    b.settings.dpi.active = 5
    const changes = diffBackup(cur, b)
    expect(changes).toHaveLength(1)
    await changes[0].apply(m, 1)
    expect(dev.writes.map((w) => w[3])).toEqual([0x02])
    expect(dev.state.activeStage).toBe(5)
  })

  it('aucune différence, aucune écriture', async () => {
    const { m } = writableMouse(realF01())
    const cur = await m.readAll()
    expect(diffBackup(cur, toBackup(cur, 'test'))).toEqual([])
  })

  it('refuse les fichiers invalides', () => {
    const base = () => JSON.parse(JSON.stringify(toBackupFixture()))
    const bad = (mutate: (b: ReturnType<typeof base>) => void) => {
      const b = base()
      mutate(b)
      return () => parseBackup(JSON.stringify(b))
    }
    expect(() => parseBackup('pas du json')).toThrow(BackupError)
    expect(() => parseBackup('{"format":"autre"}')).toThrow('pas une sauvegarde')
    expect(bad((b) => (b.version = 2))).toThrow('Version')
    expect(bad((b) => (b.settings.pollingHz = 3000))).toThrow('Polling')
    expect(bad((b) => (b.settings.dpi.stages = [40]))).toThrow('DPI du palier 1')
    expect(bad((b) => (b.settings.dpi.stages = [805]))).toThrow('multiple de 10')
    expect(bad((b) => (b.settings.dpi.stages = new Array(7).fill(800)))).toThrow('Nombre de paliers')
    expect(bad((b) => (b.settings.dpi.active = 7))).toThrow('Palier actif')
    expect(bad((b) => (b.settings.lodMm = 3))).toThrow('LOD')
    expect(bad((b) => (b.settings.debounceMs = 16))).toThrow('Debounce')
    expect(bad((b) => (b.settings.motionSync = 'oui'))).toThrow('Motion Sync')
    expect(bad((b) => (b.settings.powerSavingSeconds = 5))).toThrow('Veille')
  })
})

function toBackupFixture() {
  return {
    format: 'pulsar-vak/f01-profil',
    version: 1,
    app: 'test',
    date: '2026-09-26T15:30:00.000Z',
    device: 'Feinmann F01',
    profile: 1,
    settings: {
      pollingHz: 1000,
      dpi: { active: 3, stages: [400, 800, 1200, 3200, 6400, 12800] },
      lodMm: 0.8, debounceMs: 3, motionSync: true, angleSnap: true, ripple: true,
      powerSavingSeconds: 900, lowPowerThreshold: 10,
    },
  }
}
