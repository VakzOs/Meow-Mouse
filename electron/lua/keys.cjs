// Noms de touches des scripts Logitech (LGS / G HUB) → scancodes (jeu 1).
// `ext` = touche étendue (préfixe E0). Les scripts peuvent aussi passer un
// scancode numérique (ex. 0x1E), comme chez Logitech.

const K = {}
const add = (names, scan, ext = false) => names.split(' ').forEach((n) => (K[n] = { scan, ext }))

'1234567890'.split('').forEach((c, i) => add(c, 0x02 + i))
;[
  ['q', 0x10], ['w', 0x11], ['e', 0x12], ['r', 0x13], ['t', 0x14], ['y', 0x15], ['u', 0x16], ['i', 0x17], ['o', 0x18], ['p', 0x19],
  ['a', 0x1e], ['s', 0x1f], ['d', 0x20], ['f', 0x21], ['g', 0x22], ['h', 0x23], ['j', 0x24], ['k', 0x25], ['l', 0x26],
  ['z', 0x2c], ['x', 0x2d], ['c', 0x2e], ['v', 0x2f], ['b', 0x30], ['n', 0x31], ['m', 0x32],
].forEach(([n, s]) => add(n, s))
for (let i = 1; i <= 10; i++) add(`f${i}`, 0x3a + i)
add('f11', 0x57)
add('f12', 0x58)
for (let i = 13; i <= 24; i++) add(`f${i}`, 0x64 + (i - 13))

add('escape', 0x01)
add('minus', 0x0c)
add('equal', 0x0d)
add('backspace', 0x0e)
add('tab', 0x0f)
add('lbracket', 0x1a)
add('rbracket', 0x1b)
add('enter', 0x1c)
add('lctrl', 0x1d)
add('semicolon', 0x27)
add('quote', 0x28)
add('tilde', 0x29)
add('lshift', 0x2a)
add('backslash', 0x2b)
add('comma', 0x33)
add('period', 0x34)
add('slash', 0x35)
add('rshift', 0x36)
add('numstar', 0x37)
add('lalt', 0x38)
add('spacebar space', 0x39)
add('capslock', 0x3a)
add('numlock', 0x45)
add('scrolllock', 0x46)
add('num7', 0x47)
add('num8', 0x48)
add('num9', 0x49)
add('numminus', 0x4a)
add('num4', 0x4b)
add('num5', 0x4c)
add('num6', 0x4d)
add('numplus', 0x4e)
add('num1', 0x4f)
add('num2', 0x50)
add('num3', 0x51)
add('num0', 0x52)
add('numperiod', 0x53)
add('non_us_slash', 0x56)

add('numenter', 0x1c, true)
add('rctrl', 0x1d, true)
add('numslash', 0x35, true)
add('printscreen', 0x37, true)
add('ralt', 0x38, true)
add('pause', 0x45, true)
add('home', 0x47, true)
add('up', 0x48, true)
add('pageup', 0x49, true)
add('left', 0x4b, true)
add('right', 0x4d, true)
add('end', 0x4f, true)
add('down', 0x50, true)
add('pagedown', 0x51, true)
add('insert', 0x52, true)
add('delete', 0x53, true)
add('lgui', 0x5b, true)
add('rgui', 0x5c, true)
add('appkey application', 0x5d, true)

/** Touches de verrouillage et modificateurs → codes virtuels Windows (VK_*). */
const LOCK_VK = { capslock: 0x14, numlock: 0x90, scrolllock: 0x91 }
const MODIFIER_VK = { lshift: 0xa0, rshift: 0xa1, lctrl: 0xa2, rctrl: 0xa3, lalt: 0xa4, ralt: 0xa5, shift: 0x10, ctrl: 0x11, alt: 0x12 }

/** Codes HID (usage clavier) des macros de la souris → noms ci-dessus. */
const HID_NAMES = {}
'abcdefghijklmnopqrstuvwxyz'.split('').forEach((c, i) => (HID_NAMES[0x04 + i] = c))
'1234567890'.split('').forEach((c, i) => (HID_NAMES[0x1e + i] = c))
for (let i = 1; i <= 12; i++) HID_NAMES[0x39 + i] = `f${i}`
for (let i = 13; i <= 24; i++) HID_NAMES[0x68 + i - 13] = `f${i}`
for (let i = 1; i <= 9; i++) HID_NAMES[0x58 + i] = `num${i}`
Object.assign(HID_NAMES, {
  0x28: 'enter', 0x29: 'escape', 0x2a: 'backspace', 0x2b: 'tab', 0x2c: 'spacebar', 0x2d: 'minus', 0x2e: 'equal',
  0x2f: 'lbracket', 0x30: 'rbracket', 0x31: 'backslash', 0x32: 'backslash', 0x33: 'semicolon', 0x34: 'quote',
  0x35: 'tilde', 0x36: 'comma', 0x37: 'period', 0x38: 'slash', 0x39: 'capslock', 0x46: 'printscreen',
  0x47: 'scrolllock', 0x48: 'pause', 0x49: 'insert', 0x4a: 'home', 0x4b: 'pageup', 0x4c: 'delete', 0x4d: 'end',
  0x4e: 'pagedown', 0x4f: 'right', 0x50: 'left', 0x51: 'down', 0x52: 'up', 0x53: 'numlock', 0x54: 'numslash',
  0x55: 'numstar', 0x56: 'numminus', 0x57: 'numplus', 0x58: 'numenter', 0x62: 'num0', 0x63: 'numperiod',
  0x64: 'non_us_slash', 0x65: 'appkey', 0xe0: 'lctrl', 0xe1: 'lshift', 0xe2: 'lalt', 0xe3: 'lgui',
  0xe4: 'rctrl', 0xe5: 'rshift', 0xe6: 'ralt', 0xe7: 'rgui',
})

/** Scancode d'un code HID de macro ; null si inconnu. */
function hidToKey(hid) {
  const name = HID_NAMES[hid]
  return name ? K[name] : null
}

/** Résout un nom Logitech ou un scancode ; null si inconnu. */
function resolveKey(k) {
  if (typeof k === 'number' && Number.isInteger(k) && k > 0 && k < 0x200) {
    // Convention Logitech : 0x1xx = touche étendue.
    return { scan: k & 0xff, ext: k > 0xff }
  }
  if (typeof k !== 'string') return null
  return K[k.toLowerCase()] ?? null
}

module.exports = { KEYS: K, LOCK_VK, MODIFIER_VK, resolveKey, hidToKey }
