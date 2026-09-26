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

function hidKeyName(code: number): string {
  if (code >= 0x04 && code <= 0x1d) return String.fromCharCode(65 + code - 0x04)
  if (code >= 0x1e && code <= 0x26) return String(code - 0x1d)
  if (code === 0x27) return '0'
  if (code >= 0x3a && code <= 0x45) return `F${code - 0x39}`
  const special: Record<number, string> = {
    0x28: 'Entrée', 0x29: 'Échap', 0x2a: 'Retour arrière', 0x2b: 'Tab', 0x2c: 'Espace',
  }
  return special[code] ?? `touche 0x${code.toString(16).padStart(2, '0')}`
}

/** Décrit une affectation de bouton (type, a1, a2). */
export function describeBinding(type: number, a1: number, a2: number): string {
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
