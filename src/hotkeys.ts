// Raccourcis des profils : conversion d'une touche capturée au clavier en
// raccourci Electron (« accelerator »), et affichage lisible.
// On part de `code` (position physique de la touche), pas du caractère tapé.

export const DEFAULT_HOTKEYS = [1, 2, 3, 4, 5, 6].map((p) => `CommandOrControl+Alt+${p}`)
/** Pris par le reset d'urgence des boutons. */
export const RESERVED = 'CommandOrControl+Alt+Shift+R'

const NAMED: Record<string, string> = {
  Space: 'Space', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert', Enter: 'Enter',
  Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'",
  Comma: ',', Period: '.', Slash: '/', Backquote: '`',
  NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummult', NumpadDivide: 'numdiv', NumpadDecimal: 'numdec',
  PrintScreen: 'PrintScreen', ScrollLock: 'Scrolllock', Pause: 'MediaPlayPause',
}

function keyOf(code: string): string | null {
  let m = /^Key([A-Z])$/.exec(code)
  if (m) return m[1]
  m = /^Digit(\d)$/.exec(code)
  if (m) return m[1]
  m = /^Numpad(\d)$/.exec(code)
  if (m) return `num${m[1]}`
  m = /^F(\d{1,2})$/.exec(code)
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 24) return `F${m[1]}`
  return NAMED[code] ?? null
}

export type Capture = { accelerator: string } | { error: string } | 'wait' | 'cancel'

export interface KeyLike {
  code: string
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  metaKey: boolean
}

/** Touche appuyée pendant la capture : raccourci, attente (modificateur seul), annulation (Échap) ou refus. */
export function captureHotkey(e: KeyLike): Capture {
  if (/^(Control|Alt|Shift|Meta|OS)(Left|Right)?$/.test(e.code)) return 'wait'
  if (e.code === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) return 'cancel'
  const key = keyOf(e.code)
  if (!key) return { error: 'Cette touche ne peut pas servir de raccourci' }
  const mods = [e.ctrlKey && 'CommandOrControl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean) as string[]
  // Sans modificateur, seules les touches F et les touches spéciales du pavé sont sûres (sinon on bloque la frappe).
  if (!mods.length && !/^F\d+$/.test(key) && !['PrintScreen', 'Scrolllock', 'MediaPlayPause'].includes(key))
    return { error: 'Ajoute Ctrl, Alt ou Maj (une touche seule bloquerait la frappe partout)' }
  if (mods.length === 1 && mods[0] === 'Shift' && !/^F\d+$/.test(key)) return { error: 'Maj seule ne suffit pas : ajoute Ctrl ou Alt' }
  const accelerator = [...mods, key].join('+')
  if (accelerator === RESERVED) return { error: 'Déjà pris par le reset d’urgence des boutons' }
  return { accelerator }
}

const LABELS: Record<string, string> = { CommandOrControl: 'Ctrl', Shift: 'Maj', Super: 'Win', Up: '↑', Down: '↓', Left: '←', Right: '→', Space: 'Espace' }

/** « CommandOrControl+Alt+1 » → « Ctrl + Alt + 1 ». */
export function formatHotkey(accelerator: string): string {
  if (!accelerator) return '—'
  return accelerator
    .split(/\+(?!$)/)
    .map((k) => LABELS[k] ?? (k.startsWith('num') && k.length > 3 ? `Pavé ${k.slice(3)}` : k))
    .join(' + ')
}

/** Normalise la liste enregistrée : 6 chaînes, raccourcis par défaut si absente. */
export function normalizeHotkeys(v: unknown): string[] {
  if (!Array.isArray(v)) return [...DEFAULT_HOTKEYS]
  return DEFAULT_HOTKEYS.map((_, i) => (typeof v[i] === 'string' && /^[\w+\-=[\]\;',./`]{0,60}$/.test(v[i]) ? v[i] : ''))
}
