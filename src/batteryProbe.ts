// Repère, dans les réponses de la sonde batterie, des valeurs qui ressemblent
// à une tension de batterie lithium en millivolts (3000 à 4400).

export interface ProbeRow {
  reg: number
  sub: number
  bytes: number[] | null
}

export interface VoltageGuess {
  reg: number
  sub: number
  /** Position dans les octets renvoyés (octet 6 de la trame = 0). */
  at: number
  order: 'LE' | 'BE'
  mv: number
}

export function voltageGuesses(rows: ProbeRow[]): VoltageGuess[] {
  const out: VoltageGuess[] = []
  const seen = new Set<string>()
  for (const r of rows) {
    if (!r.bytes) continue
    for (let i = 0; i + 1 < r.bytes.length; i++) {
      const le = r.bytes[i] | (r.bytes[i + 1] << 8)
      const be = (r.bytes[i] << 8) | r.bytes[i + 1]
      for (const [order, mv] of [['LE', le], ['BE', be]] as const) {
        const key = `${r.reg}:${i}:${order}`
        if (mv >= 3000 && mv <= 4400 && !seen.has(key)) {
          seen.add(key)
          out.push({ reg: r.reg, sub: r.sub, at: i, order, mv })
        }
      }
    }
  }
  return out
}
