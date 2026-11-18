import { describe, expect, it } from 'vitest'
import { profileFor, type AutoConfig } from './desktop'

const cfg: AutoConfig = {
  enabled: true,
  defaultProfile: 1,
  rules: [
    { exe: 'League of Legends', profile: 2 },
    { exe: 'cs2.exe', profile: 3 },
  ],
}

describe('profils automatiques selon le jeu', () => {
  it('choisit le profil du jeu, sans tenir compte de la casse ni de .exe', () => {
    expect(profileFor(cfg, 'League of Legends')).toBe(2)
    expect(profileFor(cfg, 'CS2')).toBe(3)
    expect(profileFor(cfg, 'cs2.exe')).toBe(3)
  })

  it('revient au profil par défaut hors jeu', () => {
    expect(profileFor(cfg, 'chrome')).toBe(1)
  })

  it('ne change rien sur le bureau, dans l’appli ou sans profil par défaut', () => {
    expect(profileFor(cfg, 'explorer')).toBeNull()
    expect(profileFor(cfg, 'Pulsar-Vak')).toBeNull()
    expect(profileFor(cfg, 'Meow-Mouse')).toBeNull()
    expect(profileFor(cfg, '')).toBeNull()
    expect(profileFor({ ...cfg, defaultProfile: 0 }, 'chrome')).toBeNull()
  })

  it('ne fait rien quand le mode est désactivé', () => {
    expect(profileFor({ ...cfg, enabled: false }, 'League of Legends')).toBeNull()
  })
})
