import { FRAME_SIZE, MAX_PAYLOAD, REPORT_ID } from './constants'

/**
 * Trame de 16 octets (le report ID 8 est envoyé à part) :
 *
 *   [0] commande  [1] statut  [2..3] adresse (big-endian)  [4] longueur
 *   [5..14] données  [15] somme de contrôle
 *
 * La somme de contrôle est choisie pour que la somme des 16 octets
 * + le report ID vaille 0x55 (modulo 256).
 */
export function checksum(frame: Uint8Array): number {
  let sum = REPORT_ID
  for (let i = 0; i < FRAME_SIZE - 1; i++) sum += frame[i]
  return (0x55 - sum) & 0xff
}

export interface FrameFields {
  cmd: number
  addr?: number
  len?: number
  data?: ArrayLike<number>
  /** Octets bruts posés à partir de l'index 5, sans toucher à la longueur. */
  raw?: ArrayLike<number>
}

export function buildFrame({ cmd, addr = 0, len, data, raw }: FrameFields): Uint8Array<ArrayBuffer> {
  const f = new Uint8Array(FRAME_SIZE)
  f[0] = cmd
  f[2] = (addr >> 8) & 0xff
  f[3] = addr & 0xff
  const payload = data ?? raw ?? []
  if (payload.length > MAX_PAYLOAD) throw new Error(`Données trop longues (${payload.length} > ${MAX_PAYLOAD})`)
  for (let i = 0; i < payload.length; i++) f[5 + i] = payload[i]
  f[4] = len ?? (data ? data.length : 0)
  f[15] = checksum(f)
  return f
}

export function isValidFrame(frame: Uint8Array): boolean {
  return frame.length === FRAME_SIZE && checksum(frame) === frame[15]
}

export function toHex(bytes: ArrayLike<number>): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ')
}

/**
 * Checksum des blocs stockés en mémoire (DPI, couleurs…) : dernier octet tel que
 * la somme du bloc vaille 0x55.
 */
export function blockChecksum(block: ArrayLike<number>): number {
  let sum = 0
  for (let i = 0; i < block.length - 1; i++) sum += block[i]
  return (0x55 - sum) & 0xff
}
