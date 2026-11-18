// Moteur de scripts compatible Logitech (LGS / G HUB) : Lua (fengari, Lua 5.3
// avec des compléments 5.1) et les fonctions de l'API Logitech.
//
// Le moteur ne touche pas au système : tout passe par `host`, fourni par
// l'appelant (le worker en vrai, un faux hôte dans les tests) :
//   log(text), clearLog(), input(cmd), query(what, arg) → [a, b],
//   buttonDown(phys) → bool, sleep(ms), setPrimary(on), dpi(index), warn(text),
//   macro(action, name)   action = play | press | release | abort
//
// Commandes `input` (transmises à l'assistant Windows) :
//   k d|u <scancode> <ext>   touche appuyée / relâchée
//   m d|u L|M|R|X1|X2        bouton de souris
//   mm <dx> <dy>             déplacement relatif
//   ma <x> <y> <virtuel>     déplacement absolu (0..65535)
//   mw <crans>               molette
//   sp <1..20>               vitesse du pointeur Windows (rétablie à l'arrêt)

const { lua, lauxlib, lualib, to_luastring, to_jsstring } = require('fengari')
const { resolveKey, LOCK_VK, MODIFIER_VK } = require('./keys.cjs')

/** Numérotation Logitech de PressMouseButton / IsMouseButtonPressed. */
const PRESS_BUTTONS = { 1: 'L', 2: 'M', 3: 'R', 4: 'X1', 5: 'X2' }
/** Numérotation Logitech des événements MOUSE_BUTTON_PRESSED / RELEASED. */
const EVENT_BUTTONS = { L: 1, R: 2, M: 3, X1: 4, X2: 5 }

const PRELUDE = `
unpack = unpack or table.unpack
loadstring = loadstring or load
table.getn = table.getn or function(t) return #t end
math.pow = math.pow or function(a, b) return a ^ b end
math.mod = math.mod or math.fmod

function OutputLogMessage(fmt, ...) __log(string.format(fmt, ...)) end
function OutputDebugMessage(fmt, ...) __log(string.format(fmt, ...)) end
function ClearLog() __clear() end
function OutputLCDMessage() end
function ClearLCD() end

function PressKey(...) for _, k in ipairs({...}) do __key(true, k) end end
function ReleaseKey(...) for _, k in ipairs({...}) do __key(false, k) end end
function PressAndReleaseKey(...) PressKey(...) ReleaseKey(...) end

function PressMouseButton(b) __mbtn(true, b) end
function ReleaseMouseButton(b) __mbtn(false, b) end
function PressAndReleaseMouseButton(b) __mbtn(true, b) __mbtn(false, b) end
function IsMouseButtonPressed(b) return __btn(b) end
function EnablePrimaryMouseButtonEvents(on) __primary(on and true or false) end

function MoveMouseRelative(x, y) __move(x, y) end
function MoveMouseTo(x, y) __moveto(x, y, false) end
function MoveMouseToVirtual(x, y) __moveto(x, y, true) end
function MoveMouseWheel(n) __wheel(n) end
function GetMousePosition() return __pos(false) end
function GetMousePositionVirtual() return __pos(true) end

function IsModifierPressed(m) return __modifier(m) end
function IsKeyLockOn(k) return __lock(k) end

function Sleep(ms) __sleep(ms or 0) end
function GetRunningTime() return __time() end
function GetDate(fmt, t) return os.date(fmt, t) end

function SetMouseDPITableIndex(i) __dpi(i) end
function SetMouseDPITable() __unsupported("SetMouseDPITable") end
function SetMouseSpeed(s) __speedset(s) end
function GetMouseSpeed() return __speedget() end
function IncrementMouseSpeed(n) SetMouseSpeed(GetMouseSpeed() + (n or 1)) end
function DecrementMouseSpeed(n) SetMouseSpeed(GetMouseSpeed() - (n or 1)) end

-- Macros : celles enregistrées dans la souris, appelées par leur nom.
function PlayMacro(name) __macro("play", name) end
function PressMacro(name) __macro("press", name) end
function ReleaseMacro(name) __macro("release", name) end
function AbortMacro() __macro("abort", "") end

function GetMKeyState() return 1 end
function SetMKeyState() end
function SetBacklightColor() end
function SetSteeringWheelProperty() end
`

function createEngine(host) {
  const L = lauxlib.luaL_newstate()
  lualib.luaL_openlibs(L)
  const started = Date.now()
  const warned = new Set()

  const def = (name, fn) => {
    lua.lua_pushjsfunction(L, fn)
    lua.lua_setglobal(L, to_luastring(name))
  }
  const num = (i, name) => {
    if (!lua.lua_isnumber(L, i)) lauxlib.luaL_error(L, to_luastring(`${name} : nombre attendu`))
    return lua.lua_tonumber(L, i)
  }
  const bool = (i) => lua.lua_toboolean(L, i)
  const keyArg = (i) => (lua.lua_type(L, i) === lua.LUA_TNUMBER ? lua.lua_tonumber(L, i) : lua.lua_isstring(L, i) ? lua.lua_tojsstring(L, i) : null)

  def('__log', (L) => {
    host.log(lua.lua_tojsstring(L, 1) ?? '')
    return 0
  })
  def('__clear', () => {
    host.clearLog()
    return 0
  })
  def('__key', (L) => {
    const down = bool(1)
    const k = keyArg(2)
    const key = resolveKey(k)
    if (!key) lauxlib.luaL_error(L, to_luastring(`touche inconnue : ${k}`))
    host.input(`k ${down ? 'd' : 'u'} ${key.scan} ${key.ext ? 1 : 0}`)
    return 0
  })
  def('__mbtn', (L) => {
    const down = bool(1)
    const b = PRESS_BUTTONS[num(2, 'bouton')]
    if (!b) lauxlib.luaL_error(L, to_luastring('bouton de souris : 1 à 5'))
    host.input(`m ${down ? 'd' : 'u'} ${b}`)
    return 0
  })
  def('__btn', (L) => {
    const b = PRESS_BUTTONS[num(1, 'bouton')]
    lua.lua_pushboolean(L, !!b && host.buttonDown(b))
    return 1
  })
  def('__primary', (L) => {
    host.setPrimary(bool(1))
    return 0
  })
  def('__move', (L) => {
    host.input(`mm ${Math.round(num(1, 'x'))} ${Math.round(num(2, 'y'))}`)
    return 0
  })
  def('__moveto', (L) => {
    const clamp = (v) => Math.max(0, Math.min(65535, Math.round(v)))
    host.input(`ma ${clamp(num(1, 'x'))} ${clamp(num(2, 'y'))} ${bool(3) ? 1 : 0}`)
    return 0
  })
  def('__wheel', (L) => {
    host.input(`mw ${Math.round(num(1, 'crans'))}`)
    return 0
  })
  def('__pos', (L) => {
    const [x, y] = host.query(bool(1) ? 'vpos' : 'pos', 0)
    lua.lua_pushinteger(L, x)
    lua.lua_pushinteger(L, y)
    return 2
  })
  def('__modifier', (L) => {
    const vk = MODIFIER_VK[String(lua.lua_tojsstring(L, 1)).toLowerCase()]
    lua.lua_pushboolean(L, vk ? host.query('key', vk)[0] === 1 : false)
    return 1
  })
  def('__lock', (L) => {
    const vk = LOCK_VK[String(lua.lua_tojsstring(L, 1)).toLowerCase()]
    lua.lua_pushboolean(L, vk ? host.query('lock', vk)[0] === 1 : false)
    return 1
  })
  def('__sleep', (L) => {
    const ms = Math.max(0, Math.round(num(1, 'Sleep')))
    if (ms) host.sleep(ms)
    return 0
  })
  def('__time', (L) => {
    lua.lua_pushinteger(L, Date.now() - started)
    return 1
  })
  def('__dpi', (L) => {
    host.dpi(Math.round(num(1, 'SetMouseDPITableIndex')))
    return 0
  })
  def('__speedset', (L) => {
    host.input(`sp ${Math.max(1, Math.min(20, Math.round(num(1, 'SetMouseSpeed'))))}`)
    return 0
  })
  def('__speedget', (L) => {
    const v = host.query('speed', 0)[0]
    lua.lua_pushinteger(L, v >= 1 && v <= 20 ? v : 10)
    return 1
  })
  def('__macro', (L) => {
    host.macro(lua.lua_tojsstring(L, 1), lua.lua_isstring(L, 2) ? lua.lua_tojsstring(L, 2) : '')
    return 0
  })
  def('__unsupported', (L) => {
    const name = lua.lua_tojsstring(L, 1)
    if (!warned.has(name)) {
      warned.add(name)
      host.warn(`${name} n'est pas géré par Meow-Mouse (ignoré).`)
    }
    return 0
  })

  const run = (fn) => {
    try {
      const status = fn()
      if (status !== lua.LUA_OK) {
        const msg = lua.lua_tojsstring(L, -1) ?? 'erreur inconnue'
        lua.lua_pop(L, 1)
        return { ok: false, error: msg }
      }
      return { ok: true }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  }

  const prelude = run(() => lauxlib.luaL_dostring(L, to_luastring(PRELUDE)))
  if (!prelude.ok) throw new Error(`Prélude Lua : ${prelude.error}`)

  return {
    /** Charge et exécute le script (définit OnEvent). */
    load(code, name = 'script') {
      return run(() => {
        const st = lauxlib.luaL_loadbuffer(L, to_luastring(code), null, to_luastring(`=${name}`))
        return st !== lua.LUA_OK ? st : lua.lua_pcall(L, 0, 0, 0)
      })
    },
    /** Appelle OnEvent(event, arg, family) si le script le définit. */
    event(event, arg = 0, family = '') {
      lua.lua_getglobal(L, to_luastring('OnEvent'))
      if (lua.lua_type(L, -1) !== lua.LUA_TFUNCTION) {
        lua.lua_pop(L, 1)
        return { ok: true, skipped: true }
      }
      lua.lua_pushstring(L, to_luastring(event))
      lua.lua_pushinteger(L, arg)
      lua.lua_pushstring(L, to_luastring(family))
      return run(() => lua.lua_pcall(L, 3, 0, 0))
    },
  }
}

module.exports = { createEngine, EVENT_BUTTONS, PRESS_BUTTONS, to_jsstring }
