import { describe, expect, it } from 'vitest'
import { BackupError, copyProfile, diffBackup, parseAnyBackup, parseBackup, readAllProfiles, restoreProfiles, toBackup, toFullBackup } from './backup'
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

describe('restauration LED et couleurs', () => {
  it('restaure couleurs, luminosité et effet', async () => {
    const src = realF01()
    Object.assign(src.state, { colors: [[10, 10, 220], [0, 0, 220], [10, 200, 10], [200, 200, 0], [200, 96, 0], [200, 80, 128]], brightness: 255, effect: 0, speedRaw: 0 })
    const saved = toBackup(await writableMouse(src).m.readAll(), 'test')
    const { m } = writableMouse(realF01())
    const cur = await m.readAll()
    const changes = diffBackup(cur, parseBackup(JSON.stringify(saved)))
    expect(changes.map((c) => c.label)).toEqual([
      'Couleur du palier 1', 'Couleur du palier 2', 'Couleur du palier 3', 'Couleur du palier 4',
      'Couleur du palier 5', 'Couleur du palier 6', 'Luminosité LED', 'Effet LED',
    ])
    for (const c of changes) await c.apply(m, 1)
    expect(diffBackup(await m.readAll(), saved)).toEqual([])
  })

  it('accepte les sauvegardes v0.4 (effet LED par son nom)', () => {
    const b = { ...toBackupFixture(), extra: { colors: ['#0a0adc'], led: { effect: 'Respiration', breatheSpeed: 100, brightness: 255 }, buttons: [] } }
    expect(parseBackup(JSON.stringify(b)).extra?.led.effectCode).toBe(2)
  })

  it('refuse une couleur mal formée', () => {
    const b = { ...toBackupFixture(), extra: { colors: ['bleu'], buttons: [] } }
    expect(() => parseBackup(JSON.stringify(b))).toThrow('Couleur du palier 1')
  })
})

describe('restauration des boutons', () => {
  it('restaure les boutons, jamais le clic gauche', async () => {
    const src = realF01()
    src.state.buttons[4] = [9, 1, 0]
    src.state.buttons[1] = [1, 2, 0] // sauvegarde (hypothétique) avec un clic gauche modifié
    const saved = toBackup(await writableMouse(src).m.readAll(), 'test')
    const { m, dev } = writableMouse(realF01())
    const changes = diffBackup(await m.readAll(), parseBackup(JSON.stringify(saved)))
    expect(changes.map((c) => c.label)).toEqual(['Bouton Latéral avant'])
    await changes[0].apply(m, 1)
    expect(dev.state.buttons[4]).toEqual([9, 1, 0])
    expect(dev.state.buttons[1]).toEqual([1, 1, 0])
  })

  it('refuse une affectation inconnue dans le fichier', () => {
    const b = { ...toBackupFixture(), extra: { colors: [], buttons: [{ id: 2, label: 'x', raw: [7, 7, 7] }] } }
    expect(() => parseBackup(JSON.stringify(b))).toThrow('Affectation non reconnue')
  })
})

describe('profils', () => {
  it('change de profil sans mode Modifier, trame 02/06/01 avec le profil en octet 6', async () => {
    const dev = new MockFeinmannDongle()
    const m = new FeinmannF01(dev)
    Object.assign(m, { initialDelayMs: 0, pollIntervalMs: 0, writeSettleMs: 0, verifyDelayMs: 0, profileSettleMs: 0 })
    expect(m.writesEnabled).toBe(false)
    expect(await m.switchProfile(3)).toBe(3)
    expect(Array.from(dev.writes[0].subarray(0, 8))).toEqual([0, 2, 6, 1, 0, 0, 3, 0])
    expect(dev.profile).toBe(3)
    await expect(m.switchProfile(7)).rejects.toThrow(RangeError)
    await expect(m.setPolling(4000)).rejects.toThrow('Écritures désactivées')
  })

  it('les profils sont indépendants', async () => {
    const { m, dev } = writableMouse()
    m.profileSettleMs = 0
    await m.setPolling(4000)
    await m.switchProfile(2)
    expect((await m.readAll()).pollingHz).toBe(1000)
    await m.switchProfile(1)
    expect((await m.readAll()).pollingHz).toBe(4000)
    expect(dev.profiles[2].polling).toBe(0x08)
  })

  it('copie un profil vers un autre et reste sur la cible', async () => {
    const dev = realF01() // profil 1 = config d'Eric
    const { m } = writableMouse(dev)
    m.profileSettleMs = 0
    dev.profiles[1].buttons[4] = [9, 1, 0]
    const source = await m.readAll()
    const steps: string[] = []
    const { snapshot, applied } = await copyProfile(m, source, 4, (label) => steps.push(label))
    expect(applied).toBeGreaterThan(3)
    expect(snapshot.activeProfile).toBe(4)
    expect(dev.profile).toBe(4)
    expect(toBackup(snapshot, 't').settings).toEqual(toBackup(source, 't').settings)
    expect(dev.profiles[4].buttons[4]).toEqual([9, 1, 0])
    expect(dev.profiles[4].lod).toBe(8)
    expect(steps[0]).toBe('Passage au profil 4')
    await expect(copyProfile(m, snapshot, 4)).rejects.toThrow('identiques')
  })

  it('sauvegarde les 6 profils, revient au profil de départ et les restaure', async () => {
    const { m, dev } = writableMouse()
    m.profileSettleMs = 0
    await m.switchProfile(3)
    await m.setPolling(4000)
    const steps: number[] = []
    const snaps = await readAllProfiles(m, 3, (p) => steps.push(p))
    expect(steps).toEqual([1, 2, 3, 4, 5, 6])
    expect(snaps.map((s) => s.activeProfile)).toEqual([1, 2, 3, 4, 5, 6])
    expect(snaps[2].pollingHz).toBe(4000)
    expect(dev.profile).toBe(3)

    const text = JSON.stringify(toFullBackup(snaps, 3, { 2: 'Wardogs' }, 't'))
    const parsed = parseAnyBackup(text)
    if (parsed.kind !== 'all') throw new Error('attendu : 6 profils')
    expect(parsed.full.names).toEqual({ 2: 'Wardogs' })
    expect(parsed.full.profiles).toHaveLength(6)

    // On dérègle deux profils, puis on restaure tout.
    await m.setPolling(500)
    await m.switchProfile(5)
    await m.setPolling(125)
    const { snapshot, applied } = await restoreProfiles(m, parsed.full.profiles, 5)
    expect(applied).toBe(2)
    expect(snapshot.activeProfile).toBe(5)
    expect(dev.profiles[3].polling).toBe(0x20) // 4000 Hz
    expect(dev.profiles[5].polling).toBe(0x08) // 1000 Hz
    expect(snapshot.pollingHz).toBe(1000)
  })

  it('lit aussi un fichier d’un seul profil, refuse un fichier abîmé', async () => {
    const { m } = writableMouse()
    const one = toBackup(await m.readAll(), 't')
    expect(parseAnyBackup(JSON.stringify(one)).kind).toBe('one')
    const full = toFullBackup([await m.readAll()], 1, {}, 't')
    full.profiles[0].settings.pollingHz = 1234
    expect(() => parseAnyBackup(JSON.stringify(full))).toThrow('Profil n° 1')
  })
})

describe('relecture après changement de profil', () => {
  it('attend que la souris annonce le nouveau profil avant de lire ses réglages', async () => {
    const { m, dev } = writableMouse()
    m.profileSettleMs = 0
    await m.switchProfile(2)
    // La souris annonce encore l'ancien profil deux fois.
    const real = m.activeProfile.bind(m)
    let stale = 2
    m.activeProfile = async () => (stale-- > 0 ? 1 : real())
    const snap = await m.readAll(2)
    expect(snap.activeProfile).toBe(2)
    expect(dev.profile).toBe(2)
  })
})
