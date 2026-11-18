// Écrit electron/build-info.json : dossier du dépôt, commit et version de la
// construction (utilisés par la mise à jour depuis la zone de notification).
const { execSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')

// ponytail: transition du renommage. Un construire-windows.bat d'avant la 0.35 (copié
// avant le git pull, PV_COPY=1) installe release\Pulsar-Vak-Setup-x.y.z.exe : on lui en
// laisse une copie. À retirer quand plus aucune installation n'est antérieure à la 0.35.
if (process.argv.includes('--ancien-nom')) {
  const v = require('../package.json').version
  if (process.env.PV_COPY) fs.copyFileSync(path.join(root, 'release', `Meow-Mouse-Setup-${v}.exe`), path.join(root, 'release', `Pulsar-Vak-Setup-${v}.exe`))
  process.exit(0)
}
let commit = null
try {
  commit = execSync('git rev-parse HEAD', { cwd: root }).toString().trim()
} catch {
  console.warn('build-info : pas de dépôt git, mise à jour automatique désactivée')
}
const info = { repo: root, commit, version: require('../package.json').version, date: new Date().toISOString() }
fs.writeFileSync(path.join(root, 'electron', 'build-info.json'), JSON.stringify(info, null, 2))
console.log(`build-info : ${info.version} ${commit?.slice(0, 7) ?? '(sans commit)'}`)
