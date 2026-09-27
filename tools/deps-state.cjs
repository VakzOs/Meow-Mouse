// Empreinte des dépendances de package-lock.json, sans le numéro de version de
// l'appli (qui change à chaque version sans rien changer aux dépendances).
//   node tools/deps-state.cjs check  → code 0 si node_modules correspond déjà
//   node tools/deps-state.cjs save   → mémorise l'empreinte après npm ci
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const marker = path.join(root, 'node_modules', '.pulsar-vak-deps')

function fingerprint() {
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'))
  delete lock.version
  if (lock.packages?.['']) delete lock.packages[''].version
  return crypto.createHash('sha256').update(JSON.stringify(lock)).digest('hex')
}

const cmd = process.argv[2]
if (cmd === 'save') {
  fs.writeFileSync(marker, fingerprint())
} else if (cmd === 'check') {
  let saved = ''
  try {
    saved = fs.readFileSync(marker, 'utf8').trim()
  } catch {
    process.exit(1)
  }
  process.exit(saved === fingerprint() ? 0 : 1)
} else {
  console.error('usage : deps-state.cjs check|save')
  process.exit(2)
}
