import { HID_TO_CODE } from './protocol'

// Macros du protocole Fusion (catégorie 0x06), reconstituées à partir de
// captures USB de Pulsar Fusion2. Voir docs/PROTOCOLE-FUSION.md.
//
// Flux : suite d'opérations de 2 octets
//   03 kk  touche kk appuyée   04 kk  touche kk relâchée   0c tt  attente tt ms

export type MacroEvent = { kind: 'down' | 'up'; key: number } | { kind: 'delay'; ms: number }

export const MACRO_OP = { down: 0x03, up: 0x04, delay: 0x0c } as const

export const MACRO_LIMITS = {
  /** Numéros de macro gérés (le maximum réel du firmware n'est pas connu). */
  maxId: 8,
  /** Taille maximale du flux écrit par l'appli (Fusion2 a écrit jusqu'à 142 octets). */
  maxBytes: 400,
  /** Octets de données par bloc d'écriture. */
  chunk: 50,
  maxDelayMs: 60_000,
  maxNameChars: 20,
  maxRepeat: 255,
} as const

/** Modes de lecture d'une macro affectée à un bouton (type de fonction). */
export const MACRO_MODES = {
  4: 'N fois',
  5: 'tant que le bouton est appuyé',
  6: "jusqu'au prochain appui",
} as const
export type MacroMode = 4 | 5 | 6

export class MacroError extends Error {}

/** Encode les événements. Les attentes > 255 ms sont découpées (attentes enchaînées). */
export function encodeMacro(events: MacroEvent[]): Uint8Array {
  const held = new Set<number>()
  const out: number[] = []
  for (const [i, e] of events.entries()) {
    if (e.kind === 'delay') {
      if (!Number.isInteger(e.ms) || e.ms < 1 || e.ms > MACRO_LIMITS.maxDelayMs)
        throw new MacroError(`Étape ${i + 1} : attente invalide (${e.ms} ms, de 1 à ${MACRO_LIMITS.maxDelayMs})`)
      let left = e.ms
      while (left > 0) {
        const part = Math.min(255, left)
        out.push(MACRO_OP.delay, part)
        left -= part
      }
      continue
    }
    if (!(e.key in HID_TO_CODE)) throw new MacroError(`Étape ${i + 1} : touche non gérée (0x${e.key.toString(16)})`)
    if (e.kind === 'down') {
      if (held.has(e.key)) throw new MacroError(`Étape ${i + 1} : touche déjà appuyée`)
      held.add(e.key)
      out.push(MACRO_OP.down, e.key)
    } else {
      if (!held.has(e.key)) throw new MacroError(`Étape ${i + 1} : relâchement d'une touche non appuyée`)
      held.delete(e.key)
      out.push(MACRO_OP.up, e.key)
    }
  }
  // Une touche jamais relâchée resterait « bloquée » sur le PC : refusé.
  if (held.size) throw new MacroError('Une ou plusieurs touches ne sont jamais relâchées')
  if (!out.length) throw new MacroError('Macro vide')
  if (!events.some((e) => e.kind === 'down')) throw new MacroError('Macro sans touche : ajoute au moins une touche')
  if (out.length > MACRO_LIMITS.maxBytes) throw new MacroError(`Macro trop longue (${out.length} octets, max ${MACRO_LIMITS.maxBytes})`)
  return Uint8Array.from(out)
}

/** Décode un flux ; les attentes consécutives sont additionnées. */
export function decodeMacro(bytes: ArrayLike<number>): MacroEvent[] {
  if (bytes.length % 2) throw new MacroError('Flux de macro de longueur impaire')
  const events: MacroEvent[] = []
  for (let i = 0; i < bytes.length; i += 2) {
    const [op, v] = [bytes[i], bytes[i + 1]]
    if (op === MACRO_OP.delay) {
      const last = events.at(-1)
      if (last?.kind === 'delay') last.ms += v
      else events.push({ kind: 'delay', ms: v })
    } else if (op === MACRO_OP.down) events.push({ kind: 'down', key: v })
    else if (op === MACRO_OP.up) events.push({ kind: 'up', key: v })
    else throw new MacroError(`Opération inconnue 0x${op.toString(16)} à l'octet ${i}`)
  }
  return events
}

export function encodeName(name: string): Uint8Array {
  const trimmed = name.trim()
  if (!trimmed) throw new MacroError('Nom vide')
  if (trimmed.length > MACRO_LIMITS.maxNameChars) throw new MacroError(`Nom trop long (max ${MACRO_LIMITS.maxNameChars} caractères)`)
  const out = new Uint8Array(trimmed.length * 2)
  for (let i = 0; i < trimmed.length; i++) {
    const c = trimmed.charCodeAt(i)
    out[2 * i] = c & 0xff
    out[2 * i + 1] = c >> 8
  }
  return out
}

export function decodeName(bytes: ArrayLike<number>): string {
  let s = ''
  for (let i = 0; i + 1 < bytes.length; i += 2) s += String.fromCharCode(bytes[i] | (bytes[i + 1] << 8))
  return s
}

/** Ajoute une frappe (appui, durée d'appui, relâchement, intervalle), comme Fusion2. */
export function keyStroke(key: number, holdMs: number, intervalMs: number): MacroEvent[] {
  const ev: MacroEvent[] = [{ kind: 'down', key }]
  if (holdMs > 0) ev.push({ kind: 'delay', ms: holdMs })
  ev.push({ kind: 'up', key })
  if (intervalMs > 0) ev.push({ kind: 'delay', ms: intervalMs })
  return ev
}
