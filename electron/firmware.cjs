// Firmware : version du dongle (descripteur USB bcdDevice, visible sous Windows
// dans l'identifiant matériel « REV_xxxx ») et ouverture de Pulsar Fusion2,
// l'outil officiel qui fait les mises à jour. PULSAR/VAK ne flashe jamais rien.
const { execFile } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const ps = (script) =>
  new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve('')
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 15000 }, (err, out) => resolve(err ? '' : String(out)))
  })

/** « REV_0110 » → « V1.10 » (même lecture que pulsar-mouse-linux). */
function formatBcd(rev) {
  const bcd = parseInt(rev, 16)
  if (!Number.isFinite(bcd)) return null
  const major = (bcd >> 12) & 0xf
  const minor = (bcd >> 8) & 0xf
  const patch = (bcd >> 4) & 0xf
  const build = bcd & 0xf
  return patch || build ? `V${major}.${minor}.${patch}${build}` : `V${major}.${minor}`
}

async function dongleVersion() {
  const out = await ps(
    "Get-CimInstance Win32_PnPEntity | Where-Object { $_.DeviceID -match 'VID_3710&PID_5404' } | ForEach-Object { $_.HardwareID } | Select-String 'REV_' | ForEach-Object { $_.Line }",
  )
  const m = out.match(/REV_([0-9A-F]{4})/i)
  return m ? { rev: m[1].toUpperCase(), version: formatBcd(m[1]) } : null
}

/** Chemin de Fusion2 d'après les programmes installés (null si absent). */
async function findFusion2() {
  const out = await ps(
    "Get-ItemProperty 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' -ErrorAction SilentlyContinue | Where-Object { $_.DisplayName -match 'Fusion' -and ($_.Publisher -match 'Pulsar' -or $_.DisplayName -match 'Pulsar') } | ForEach-Object { \"$($_.DisplayName)|$($_.DisplayVersion)|$($_.DisplayIcon)|$($_.InstallLocation)\" }",
  )
  for (const line of out.split(/\r?\n/).filter(Boolean)) {
    const [name, version, icon, location] = line.split('|')
    const candidates = [icon?.replace(/,\d+$/, '').replace(/"/g, ''), location && fs.existsSync(location) ? fs.readdirSync(location).filter((f) => /fusion.*\.exe$/i.test(f)).map((f) => path.join(location, f))[0] : null]
    const exe = candidates.find((c) => c && /\.exe$/i.test(c) && fs.existsSync(c))
    if (exe) return { name, version: version || null, exe }
  }
  return null
}

module.exports = { dongleVersion, findFusion2, formatBcd }
