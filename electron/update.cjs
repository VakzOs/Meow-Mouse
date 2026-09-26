// Mise à jour depuis le dépôt local (l'appli est construite sur le PC par
// construire-windows.bat) : build-info.json retient le dossier du dépôt et
// le commit de la construction ; on compare avec origin/main.
const { execFile, spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

function readBuildInfo(dir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'build-info.json'), 'utf8'))
  } catch {
    return null
  }
}

function git(repo, args, timeout = 60_000) {
  return new Promise((resolve, reject) => {
    execFile('git', ['-C', repo, ...args], {
      timeout,
      windowsHide: true,
      // Jamais de fenêtre de connexion en arrière-plan.
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
    }, (err, out, errOut) => (err ? reject(new Error((errOut || err.message).trim().split('\n')[0])) : resolve(out.trim())))
  })
}

/**
 * { available, behind, version, remote } ou { error }.
 * `behind` = nombre de commits de origin/main absents de cette construction.
 */
async function checkUpdate(info) {
  if (!info?.repo || !info.commit) return { error: "Cette version n'a pas été construite avec construire-windows.bat : mise à jour automatique impossible." }
  if (!fs.existsSync(path.join(info.repo, '.git'))) return { error: `Dépôt introuvable : ${info.repo}` }
  try {
    await git(info.repo, ['fetch', '--quiet', 'origin', 'main'])
    const remote = await git(info.repo, ['rev-parse', 'origin/main'])
    const behind = Number(await git(info.repo, ['rev-list', '--count', `${info.commit}..origin/main`]))
    let version = null
    try {
      version = JSON.parse(await git(info.repo, ['show', 'origin/main:package.json'])).version
    } catch {
      // version inconnue : pas grave
    }
    return { available: behind > 0, behind, version, remote }
  } catch (e) {
    return { error: `Vérification impossible : ${e.message}` }
  }
}

/** Lance la reconstruction et l'installation dans une console visible. */
function startUpdate(info, appExe) {
  const bat = path.join(info.repo, 'construire-windows.bat')
  if (!fs.existsSync(bat)) throw new Error(`Script introuvable : ${bat}`)
  // cmd /s /c ""script" --installer "exe"" : seuls les guillemets extérieurs sont retirés.
  const env = { ...process.env }
  delete env.PV_COPY // héritées si l'appli a été relancée par le script
  delete env.PV_REPO
  const child = spawn('cmd.exe', ['/d', '/s', '/c', `""${bat}" --installer "${appExe}""`], {
    cwd: info.repo,
    env,
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
    windowsVerbatimArguments: true,
  })
  child.unref()
}

module.exports = { readBuildInfo, checkUpdate, startUpdate }
