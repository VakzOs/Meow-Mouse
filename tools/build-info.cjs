// Écrit electron/build-info.json : dossier du dépôt, commit et version de la
// construction (utilisés par la mise à jour depuis la zone de notification).
const { execSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
let commit = null
try {
  commit = execSync('git rev-parse HEAD', { cwd: root }).toString().trim()
} catch {
  console.warn('build-info : pas de dépôt git, mise à jour automatique désactivée')
}
const info = { repo: root, commit, version: require('../package.json').version, date: new Date().toISOString() }
fs.writeFileSync(path.join(root, 'electron', 'build-info.json'), JSON.stringify(info, null, 2))
console.log(`build-info : ${info.version} ${commit?.slice(0, 7) ?? '(sans commit)'}`)
