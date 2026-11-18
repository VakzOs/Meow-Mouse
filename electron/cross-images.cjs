// MEOW/CROSS : bibliothèque d'images de réticule (dossier « crosshairs » des
// données de l'appli). Import d'un fichier, ou d'un objet du Workshop Steam de
// Crosshair X : on récupère son image d'aperçu (API publique de Steam, sans clé),
// qui est le réticule lui-même pour les réticules image.

const fs = require('node:fs')
const path = require('node:path')
const { app, dialog, net } = require('electron')

const NAME_RE = /^[a-z0-9-]{1,60}\.(png|gif|webp|jpg)$/ // même règle que CROSS_IMAGE_RE (src/crosshair.ts)
const MAX_BYTES = 10 * 1024 * 1024
const CROSSHAIR_X_APP = 1366800
const WORKSHOP_DETAILS = 'https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/'

const dir = () => path.join(app.getPath('userData'), 'crosshairs')
const indexFile = () => path.join(dir(), 'index.json')

/** Type d'image d'après ses premiers octets (jamais d'après l'extension). */
function sniff(buf) {
  if (buf.length < 12) return null
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') return 'png'
  if (buf.toString('latin1', 0, 4) === 'GIF8') return 'gif'
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp'
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg'
  return null
}

/** Id d'un objet du Workshop : lien Steam (…?id=123) ou numéro seul. */
function workshopId(input) {
  const s = String(input || '').trim()
  const m = s.match(/[?&]id=(\d{4,20})\b/) || s.match(/^(\d{4,20})$/)
  return m ? m[1] : null
}

const cleanName = (n) => String(n || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 60) || 'Image'

function readIndex() {
  try {
    const v = JSON.parse(fs.readFileSync(indexFile(), 'utf8'))
    return Array.isArray(v) ? v.filter((x) => x && NAME_RE.test(x.file)) : []
  } catch {
    return []
  }
}

function list() {
  return readIndex()
    .filter((x) => fs.existsSync(path.join(dir(), x.file)))
    .map((x) => ({ file: x.file, name: cleanName(x.name), source: typeof x.source === 'string' ? x.source : '' }))
}

function add(buf, base, name, source) {
  if (buf.length > MAX_BYTES) throw new Error('Image trop lourde (10 Mo au plus).')
  const ext = sniff(buf)
  if (!ext) throw new Error('Ce fichier n’est pas une image PNG, GIF, WebP ou JPEG.')
  const file = `${base}.${ext}`
  fs.mkdirSync(dir(), { recursive: true })
  fs.writeFileSync(path.join(dir(), file), buf)
  const entry = { file, name: cleanName(name), source }
  const others = readIndex().filter((x) => x.file !== file && !(source && x.source === source))
  fs.writeFileSync(indexFile(), JSON.stringify([entry, ...others], null, 2))
  return entry
}

async function importFile(win) {
  const r = await dialog.showOpenDialog(win, {
    title: 'Image de réticule',
    filters: [{ name: 'Images', extensions: ['png', 'gif', 'webp', 'jpg', 'jpeg'] }],
    properties: ['openFile'],
  })
  if (r.canceled || !r.filePaths[0]) return null
  const f = r.filePaths[0]
  if (fs.statSync(f).size > MAX_BYTES) throw new Error('Image trop lourde (10 Mo au plus).')
  return add(fs.readFileSync(f), `img-${Date.now().toString(36)}`, path.parse(f).name, '')
}

async function fromWorkshop(input) {
  const id = workshopId(input)
  if (!id) throw new Error('Colle le lien d’un objet du Workshop (…/filedetails/?id=…).')
  const res = await net.fetch(WORKSHOP_DETAILS, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `itemcount=1&publishedfileids%5B0%5D=${id}`,
  })
  if (!res.ok) throw new Error(`Steam ne répond pas (${res.status}).`)
  const d = (await res.json())?.response?.publishedfiledetails?.[0]
  if (!d || d.result !== 1) throw new Error('Objet introuvable ou privé sur le Workshop.')
  if (Number(d.consumer_app_id) !== CROSSHAIR_X_APP) throw new Error('Cet objet n’est pas un réticule Crosshair X.')
  const url = String(d.preview_url || '')
  if (!/^https:\/\/[a-z0-9.-]+\.(steamusercontent|steamstatic)\.com\//.test(url)) throw new Error('Cet objet n’a pas d’image.')
  const img = await net.fetch(url)
  if (!img.ok) throw new Error(`Image indisponible (${img.status}).`)
  const buf = Buffer.from(await img.arrayBuffer())
  return add(buf, `ws-${id}`, d.title, `workshop:${id}`)
}

/** Remplace une image par sa version retouchée (PNG) : nouveau nom de fichier, même entrée. */
function replace(file, buf) {
  if (!NAME_RE.test(file)) throw new Error('Image inconnue.')
  if (buf.length > MAX_BYTES) throw new Error('Image trop lourde (10 Mo au plus).')
  if (sniff(buf) !== 'png') throw new Error('L’image retouchée doit être un PNG.')
  const entries = readIndex()
  const old = entries.find((x) => x.file === file)
  if (!old) throw new Error('Image introuvable dans la bibliothèque.')
  const stem = file.replace(/\.[a-z]+$/, '').replace(/-e[a-z0-9]+$/, '').slice(0, 48)
  const next = `${stem}-e${Date.now().toString(36)}.png`
  fs.writeFileSync(path.join(dir(), next), buf)
  if (next !== file) fs.rmSync(path.join(dir(), file), { force: true })
  const entry = { ...old, file: next }
  fs.writeFileSync(indexFile(), JSON.stringify(entries.map((x) => (x.file === file ? entry : x)), null, 2))
  return { file: entry.file, name: cleanName(entry.name), source: typeof entry.source === 'string' ? entry.source : '' }
}

function remove(file) {
  if (!NAME_RE.test(file)) return
  fs.rmSync(path.join(dir(), file), { force: true })
  fs.writeFileSync(indexFile(), JSON.stringify(readIndex().filter((x) => x.file !== file), null, 2))
}

/** Chemin d'une image de la bibliothèque, ou null (nom invalide). */
function filePath(file) {
  return NAME_RE.test(file) ? path.join(dir(), file) : null
}

module.exports = { list, importFile, fromWorkshop, replace, remove, filePath, workshopId, sniff }
