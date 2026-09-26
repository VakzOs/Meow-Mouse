// Protocole « Fusion » du dongle Feinmann 8K (VID 0x3710, PID 0x5404).
//
// Repris du pilote feinmann8k.py de pulsar-mouse-linux (licence MIT,
// https://github.com/packerlschupfer/pulsar-mouse-linux), lui-même
// reconstitué à partir de captures USB de Pulsar Fusion et vérifié sur du
// vrai matériel. Voir docs/PROTOCOLE-FUSION.md.

export const FUSION_VENDOR_ID = 0x3710
export const FUSION_PRODUCT_IDS = [0x5404] as const
export const FUSION_REPORT_ID = 0
export const FUSION_REPORT_SIZE = 64
export const FUSION_USAGE_PAGE = 0xffff

/** Octet 0 d'une réponse : 0x01 = réponse réelle, 0x02 = pas encore prête. */
export const REPLY_READY = 0x01

export interface FusionQuery {
  cat: number
  reg: number
  sub: number
  /** 1..6, ou 0 = « profil actif ». */
  profile?: number
  payload?: ArrayLike<number>
  /** Valeur attendue en écho à l'octet 7 (boucles sur étages/boutons). */
  expectEcho?: number
  /** Ne pas écrire l'échange dans le journal (lectures périodiques). */
  quiet?: boolean
  /** Délai d'attente propre à cette lecture (ms). */
  timeoutMs?: number
}

/** Somme des octets 0..61, en uint16 little-endian dans les octets 62..63. */
export function fusionChecksum(buf: Uint8Array): number {
  let sum = 0
  for (let i = 0; i < 62; i++) sum += buf[i]
  return sum & 0xffff
}

/**
 * Construit une requête de lecture. Le bit 7 du registre marque une lecture :
 * c'est la seule forme exposée tant que l'appli est en lecture seule.
 */
export function buildReadFrame({ cat, reg, sub, profile = 1, payload = [] }: FusionQuery): Uint8Array<ArrayBuffer> {
  if (payload.length > 55) throw new Error('Charge utile trop longue')
  const buf = new Uint8Array(FUSION_REPORT_SIZE)
  buf[1] = cat
  buf[2] = (reg | 0x80) & 0xff
  buf[3] = sub
  buf[6] = profile
  for (let i = 0; i < payload.length; i++) buf[7 + i] = payload[i]
  const sum = fusionChecksum(buf)
  buf[62] = sum & 0xff
  buf[63] = sum >> 8
  return buf
}

export interface FusionCommand {
  cat: number
  /** Registre d'écriture (bit 7 à 0). */
  reg: number
  sub: number
  profile: number
  payload: ArrayLike<number>
}

/** Construit une commande d'écriture (bit 7 du registre à 0). */
export function buildWriteFrame({ cat, reg, sub, profile, payload }: FusionCommand): Uint8Array<ArrayBuffer> {
  if (reg & 0x80) throw new Error('Registre de lecture passé à une écriture')
  if (payload.length > 55) throw new Error('Charge utile trop longue')
  const buf = new Uint8Array(FUSION_REPORT_SIZE)
  buf[1] = cat
  buf[2] = reg
  buf[3] = sub
  buf[6] = profile
  for (let i = 0; i < payload.length; i++) buf[7 + i] = payload[i]
  const sum = fusionChecksum(buf)
  buf[62] = sum & 0xff
  buf[63] = sum >> 8
  return buf
}

/** La réponse correspond-elle exactement à cette requête ? */
export function replyMatches(resp: Uint8Array, q: FusionQuery): boolean {
  if (resp.length < FUSION_REPORT_SIZE) return false
  if (resp[0] !== REPLY_READY) return false
  if (resp[1] !== q.cat || resp[2] !== ((q.reg | 0x80) & 0xff)) return false
  const profile = q.profile ?? 1
  // Avec le profil 0 (« actif »), l'octet 6 porte une donnée, pas un écho.
  if (profile && resp[6] !== profile) return false
  if (q.expectEcho !== undefined && resp[7] !== q.expectEcho) return false
  return true
}

/** Chrome peut renvoyer le report ID 0 en tête : on normalise à 64 octets. */
export function normalizeFeatureReply(view: DataView): Uint8Array {
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength).slice()
  return bytes.length === FUSION_REPORT_SIZE + 1 && bytes[0] === 0 ? bytes.subarray(1) : bytes
}

export const le16 = (b: Uint8Array, off: number) => b[off] | (b[off + 1] << 8)

export const POLLING_FROM_BYTE: Record<number, number> = {
  0x01: 125, 0x02: 250, 0x04: 500, 0x08: 1000, 0x10: 2000, 0x20: 4000, 0x40: 8000,
}

export const POLLING_TO_BYTE: Record<number, number> = Object.fromEntries(
  Object.entries(POLLING_FROM_BYTE).map(([b, hz]) => [hz, Number(b)]),
)

export const LIMITS = {
  dpi: { min: 50, max: 32000, step: 10 },
  stages: { min: 1, max: 6 },
  debounce: { min: 0, max: 15 },
  lod: { min: 0.7, max: 2.0, step: 0.1 },
  powerSaving: { min: 30, max: 900 },
  lowPower: { min: 0, max: 100 },
  brightness: { min: 0, max: 255 },
  breatheSpeed: { min: 0, max: 100 },
} as const

export const LED_EFFECTS: Record<number, string> = { 0: 'Éteint', 1: 'Fixe', 2: 'Respiration' }

/** Identifiants des boutons de la F01. */
export const BUTTONS = [
  { id: 0x01, label: 'Clic gauche' },
  { id: 0x02, label: 'Clic droit' },
  { id: 0x03, label: 'Clic molette' },
  { id: 0x04, label: 'Latéral avant' },
  { id: 0x05, label: 'Latéral arrière' },
  { id: 0x0b, label: 'Bouton DPI' },
] as const

const MOUSE_ACTIONS: Record<number, string> = {
  1: 'Clic gauche', 2: 'Clic droit', 3: 'Clic molette', 4: 'Suivant', 5: 'Précédent',
}
const DPI_ACTIONS: Record<number, string> = { 1: 'DPI +', 2: 'DPI −', 3: 'DPI en boucle' }
const PROFILE_ACTIONS: Record<number, string> = { 3: 'Profil suivant', 4: 'Profil précédent' }
const MEDIA: Record<number, string> = {
  0x00cd: 'Lecture/pause', 0x00b5: 'Piste suivante', 0x00b6: 'Piste précédente',
  0x00b7: 'Stop', 0x00e2: 'Muet', 0x00e9: 'Volume +', 0x00ea: 'Volume −', 0x0183: 'Lecteur multimédia',
}
const MODIFIERS: [number, string][] = [
  [0x01, 'Ctrl'], [0x02, 'Maj'], [0x04, 'Alt'], [0x08, 'Win'],
  [0x10, 'Ctrl D'], [0x20, 'Maj D'], [0x40, 'AltGr'], [0x80, 'Win D'],
]

/** [type, a1, a2] ; les macros (types 4 à 6) ont un 4ᵉ octet : le nombre de répétitions. */
export type Binding = [type: number, a1: number, a2: number] | [type: number, a1: number, a2: number, a3: number]

/** Types de fonction « macro » : 4 = N fois, 5 = tant qu'appuyé, 6 = jusqu'au prochain appui. */
export const MACRO_TYPES = [4, 5, 6] as const
export const isMacroType = (type: number) => type === 4 || type === 5 || type === 6

/** Noms des macros (lus sur la souris) pour les libellés. */
let macroNames: Record<number, string> = {}
export function setMacroNames(names: Record<number, string>) {
  macroNames = names
}

/** Affectations d'usine de la F01 (relevées sur une vraie souris). */
export const DEFAULT_BINDINGS: Record<number, Binding> = {
  0x01: [1, 1, 0], 0x02: [1, 2, 0], 0x03: [1, 3, 0], 0x04: [1, 4, 0], 0x05: [1, 5, 0], 0x0b: [9, 3, 0],
}

/** « Bouton Clic droit », mais « Bouton DPI » (pas « Bouton Bouton DPI »). */
export function buttonTitle(label: string): string {
  return label.startsWith('Bouton') ? label : `Bouton ${label}`
}

/** Le clic gauche ne peut pas être réaffecté (garde-fou). */
export const LOCKED_BUTTON = 0x01

/** Fonctions proposées (hors raccourci clavier), groupées pour l'interface. */
export const BINDING_CHOICES: { group: string; items: { label: string; binding: Binding }[] }[] = [
  { group: 'Souris', items: Object.entries(MOUSE_ACTIONS).map(([a1, label]) => ({ label, binding: [1, Number(a1), 0] as Binding })) },
  { group: 'DPI', items: Object.entries(DPI_ACTIONS).map(([a1, label]) => ({ label, binding: [9, Number(a1), 0] as Binding })) },
  { group: 'Molette', items: [{ label: 'Molette haut', binding: [3, 0x01, 0] }, { label: 'Molette bas', binding: [3, 0xff, 0] }] },
  { group: 'Profil', items: Object.entries(PROFILE_ACTIONS).map(([a1, label]) => ({ label, binding: [8, Number(a1), 0] as Binding })) },
  { group: 'Multimédia', items: Object.entries(MEDIA).map(([code, label]) => ({ label, binding: [0x0d, Number(code) & 0xff, Number(code) >> 8] as Binding })) },
  { group: 'Autre', items: [{ label: 'Double-clic', binding: [0x0e, 0x01, 0] }, { label: 'Désactivé', binding: [0, 0, 0] }] },
]

/** Affectation reconnue et sans risque d'être mal interprétée par le firmware ? */
export function isValidBinding(binding: Binding): boolean {
  const [type, a1, a2] = binding
  const a3 = binding[3] ?? 0
  const byte = (v: number) => Number.isInteger(v) && v >= 0 && v <= 255
  if (![type, a1, a2, a3].every(byte)) return false
  if (isMacroType(type)) {
    // a1 = numéro de macro, a2 = 0, a3 = répétitions (type 4) ou 0.
    if (binding.length !== 4 || a1 < 1 || a1 > 8 || a2 !== 0) return false
    return type === 4 ? a3 >= 1 : a3 === 0
  }
  if (binding.length !== 3) return false
  if (type === 2) return a2 in HID_TO_CODE && (a1 & 0xff) === a1
  return BINDING_CHOICES.some((g) => g.items.some((i) => i.binding[0] === type && i.binding[1] === a1 && i.binding[2] === a2))
}

/** Code physique (KeyboardEvent.code) → usage HID clavier. */
export const CODE_TO_HID: Record<string, number> = {
  ...Object.fromEntries(Array.from({ length: 26 }, (_, i) => [`Key${String.fromCharCode(65 + i)}`, 0x04 + i])),
  ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`Digit${i + 1}`, 0x1e + i])),
  Digit0: 0x27,
  Enter: 0x28, Escape: 0x29, Backspace: 0x2a, Tab: 0x2b, Space: 0x2c,
  Minus: 0x2d, Equal: 0x2e, BracketLeft: 0x2f, BracketRight: 0x30, Backslash: 0x31,
  Semicolon: 0x33, Quote: 0x34, Backquote: 0x35, Comma: 0x36, Period: 0x37, Slash: 0x38,
  CapsLock: 0x39,
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`F${i + 1}`, 0x3a + i])),
  PrintScreen: 0x46, ScrollLock: 0x47, Pause: 0x48,
  Insert: 0x49, Home: 0x4a, PageUp: 0x4b, Delete: 0x4c, End: 0x4d, PageDown: 0x4e,
  ArrowRight: 0x4f, ArrowLeft: 0x50, ArrowDown: 0x51, ArrowUp: 0x52,
  IntlBackslash: 0x64,
}
export const HID_TO_CODE: Record<number, string> = Object.fromEntries(Object.entries(CODE_TO_HID).map(([c, h]) => [h, c]))

/** Modificateurs HID à partir d'un événement clavier. */
export const MOD_BITS = { ctrl: 0x01, shift: 0x02, alt: 0x04, meta: 0x08, altGr: 0x40 } as const

const SPECIAL_NAMES: Record<string, string> = {
  Enter: 'Entrée', Escape: 'Échap', Backspace: 'Retour arrière', Tab: 'Tab', Space: 'Espace',
  CapsLock: 'Verr. Maj', PrintScreen: 'Impr. écran', ScrollLock: 'Arrêt défil', Pause: 'Pause',
  Insert: 'Inser', Home: 'Début', PageUp: 'Page préc.', Delete: 'Suppr', End: 'Fin', PageDown: 'Page suiv.',
  ArrowRight: '→', ArrowLeft: '←', ArrowDown: '↓', ArrowUp: '↑',
}

/**
 * Libellé d'une touche physique selon la disposition du clavier (AZERTY…),
 * fourni par le navigateur quand il le peut (navigator.keyboard.getLayoutMap).
 */
let layoutLabel: (code: string) => string | undefined = () => undefined
export function setKeyboardLayout(resolve: (code: string) => string | undefined) {
  layoutLabel = resolve
}

export function hidKeyName(usage: number): string {
  const code = HID_TO_CODE[usage]
  if (!code) return `touche 0x${usage.toString(16).padStart(2, '0')}`
  if (SPECIAL_NAMES[code]) return SPECIAL_NAMES[code]
  if (/^F\d+$/.test(code)) return code
  const local = layoutLabel(code)
  if (local) return local.toUpperCase()
  if (code.startsWith('Key')) return code.slice(3)
  if (code.startsWith('Digit')) return code.slice(5)
  return code
}

/** Décrit une affectation (forme tableau). */
export function describe(b: Binding): string {
  return describeBinding(b[0], b[1], b[2], b[3] ?? 0)
}

/** Décrit une affectation de bouton (type, a1, a2[, a3]). */
export function describeBinding(type: number, a1: number, a2: number, a3 = 0): string {
  if (isMacroType(type)) {
    const name = macroNames[a1] ? `« ${macroNames[a1]} »` : `n° ${a1}`
    return type === 4 ? `Macro ${name} ×${a3}` : type === 5 ? `Macro ${name} tant qu'appuyé` : `Macro ${name} jusqu'au prochain appui`
  }
  switch (type) {
    case 0x00:
      return 'Désactivé'
    case 0x01:
      return MOUSE_ACTIONS[a1] ?? `Souris 0x${a1.toString(16)}`
    case 0x02: {
      const mods = MODIFIERS.filter(([bit]) => a1 & bit).map(([, n]) => n)
      return [...mods, hidKeyName(a2)].join(' + ')
    }
    case 0x03:
      return a1 === 0x01 ? 'Molette haut' : a1 === 0xff ? 'Molette bas' : `Molette 0x${a1.toString(16)}`
    case 0x08:
      return PROFILE_ACTIONS[a1] ?? `Profil 0x${a1.toString(16)}`
    case 0x09:
      return DPI_ACTIONS[a1] ?? `DPI 0x${a1.toString(16)}`
    case 0x0d: {
      const code = a1 | (a2 << 8)
      return MEDIA[code] ?? `Multimédia 0x${code.toString(16).padStart(4, '0')}`
    }
    case 0x0e:
      return 'Double-clic'
    default:
      return `Type 0x${type.toString(16)} (${a1}, ${a2})`
  }
}
