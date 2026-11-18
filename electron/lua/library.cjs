// Bibliothèque de scripts MEOW/SCRIPT : plusieurs scripts par profil de la
// souris, un seul actif à la fois. Fichier scripts.json (version 2) ; le code
// de chaque script est dans profil-<p>-<id>.lua.
//
// {
//   version: 2,
//   profiles: { "1": { enabled, active: "<id>", scripts: [{ id, name, block, key }] } },
//   keys: { cycle: "<raccourci>", toggle: "<raccourci>" }
// }

const BLOCKABLE = ['R', 'M', 'X1', 'X2']
const PROFILES = [1, 2, 3, 4, 5, 6]
const MAX_SCRIPTS = 20
const KEY_RE = /^[\w+\-=[\]\;',./`]{1,60}$/
const ID_RE = /^[a-z0-9]{1,12}$/

const newId = () => Math.random().toString(36).slice(2, 10)
const cleanKey = (k) => (typeof k === 'string' && KEY_RE.test(k) ? k : '')

function cleanItem(it, i, used) {
  const o = it && typeof it === 'object' ? it : {}
  let id = typeof o.id === 'string' && ID_RE.test(o.id) ? o.id : newId()
  while (used.has(id)) id = newId()
  used.add(id)
  return {
    id,
    name: (typeof o.name === 'string' ? o.name.trim().slice(0, 40) : '') || `Script ${i + 1}`,
    block: Array.isArray(o.block) ? [...new Set(o.block.filter((b) => BLOCKABLE.includes(b)))] : [],
    key: cleanKey(o.key),
  }
}

function cleanProfile(v) {
  const o = v && typeof v === 'object' ? v : {}
  const used = new Set()
  const scripts = (Array.isArray(o.scripts) ? o.scripts : []).slice(0, MAX_SCRIPTS).map((s, i) => cleanItem(s, i, used))
  const active = scripts.some((s) => s.id === o.active) ? o.active : (scripts[0]?.id ?? null)
  return { enabled: !!o.enabled, active, scripts }
}

/** Un même raccourci ne sert qu'une fois (le premier rencontré le garde). */
function dedupeKeys(lib) {
  const seen = new Set()
  const take = (k) => (k && !seen.has(k) ? (seen.add(k), k) : '')
  lib.keys = { cycle: take(lib.keys.cycle), toggle: take(lib.keys.toggle) }
  for (const p of PROFILES) for (const s of lib.profiles[p].scripts) s.key = take(s.key)
  return lib
}

function cleanLibrary(v) {
  const o = v && typeof v === 'object' ? v : {}
  const profiles = {}
  for (const p of PROFILES) profiles[p] = cleanProfile(o.profiles?.[p])
  const k = o.keys && typeof o.keys === 'object' ? o.keys : {}
  return dedupeKeys({ version: 2, profiles, keys: { cycle: cleanKey(k.cycle), toggle: cleanKey(k.toggle) } })
}

/**
 * Ancien format (un script par profil : { "1": { enabled, block } } + profil-1.lua)
 * vers la version 2. `oldCode(p)` lit l'ancien fichier ; renvoie aussi le code à écrire.
 */
function migrate(raw, oldCode) {
  if (raw && raw.version === 2) return { lib: cleanLibrary(raw), codes: [] }
  const codes = []
  const profiles = {}
  for (const p of PROFILES) {
    const old = raw?.[p] ?? {}
    const code = oldCode(p)
    if (!code.trim() && !old.enabled) {
      profiles[p] = { enabled: false, active: null, scripts: [] }
      continue
    }
    const id = 's1'
    profiles[p] = { enabled: !!old.enabled, active: id, scripts: [{ id, name: 'Script 1', block: old.block ?? [], key: '' }] }
    codes.push({ p, id, code })
  }
  return { lib: cleanLibrary({ version: 2, profiles, keys: {} }), codes }
}

/** Script suivant du profil (boucle), ou null s'il n'y en a pas. */
function nextScript(profile) {
  const list = profile.scripts
  if (!list.length) return null
  const i = list.findIndex((s) => s.id === profile.active)
  return list[(i + 1) % list.length].id
}

module.exports = { BLOCKABLE, PROFILES, MAX_SCRIPTS, cleanLibrary, cleanProfile, migrate, nextScript, newId }
