import { describe, expect, it } from 'vitest'
import { captureHotkey, formatHotkey, normalizeHotkeys } from './hotkeys'

const k = (code: string, mods: Partial<{ ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }> = {}) => ({
  code, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...mods,
})

describe('raccourcis des profils', () => {
  it('convertit une combinaison capturée', () => {
    expect(captureHotkey(k('Digit2', { ctrlKey: true, altKey: true }))).toEqual({ accelerator: 'CommandOrControl+Alt+2' })
    expect(captureHotkey(k('Numpad4', { ctrlKey: true }))).toEqual({ accelerator: 'CommandOrControl+num4' })
    expect(captureHotkey(k('KeyQ', { altKey: true, shiftKey: true }))).toEqual({ accelerator: 'Alt+Shift+Q' })
    expect(captureHotkey(k('F9'))).toEqual({ accelerator: 'F9' })
    expect(captureHotkey(k('Minus', { ctrlKey: true }))).toEqual({ accelerator: 'CommandOrControl+-' })
  })
  it('attend la touche principale, annule avec Échap', () => {
    expect(captureHotkey(k('ControlLeft', { ctrlKey: true }))).toBe('wait')
    expect(captureHotkey(k('Escape'))).toBe('cancel')
  })
  it('refuse ce qui bloquerait la frappe ou le reset d’urgence', () => {
    expect(captureHotkey(k('KeyA'))).toHaveProperty('error')
    expect(captureHotkey(k('Digit1', { shiftKey: true }))).toHaveProperty('error')
    expect(captureHotkey(k('KeyR', { ctrlKey: true, altKey: true, shiftKey: true }))).toHaveProperty('error')
  })
  it('affiche et normalise', () => {
    expect(formatHotkey('CommandOrControl+Alt+Shift+num3')).toBe('Ctrl + Alt + Maj + Pavé 3')
    expect(formatHotkey('CommandOrControl+-')).toBe('Ctrl + -')
    expect(formatHotkey('')).toBe('—')
    expect(normalizeHotkeys(undefined)[5]).toBe('CommandOrControl+Alt+6')
    expect(normalizeHotkeys(['F1', 42, '<script>'])).toEqual(['F1', '', '', '', '', ''])
  })
})
