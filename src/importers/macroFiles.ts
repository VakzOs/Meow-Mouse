// Conversion des macros d'autres logiciels de souris en script Lua Logitech,
// exécuté ensuite par le moteur de PULSAR/VAK (electron/lua).
//
//   Razer Synapse   .xml         vérifié sur des fichiers réels
//   Corsair iCUE    .cueprofile  touches et attentes vérifiées ; mouvements : au mieux
//   Bloody / A4Tech X7 / Sharkoon Fireglider   .amc   syntaxe Oscar documentée, à confirmer
//
// Tout ce qui n'est pas compris est signalé (warnings), jamais ignoré en silence.
import { child, children, descendants, numOf, parseXml, textOf, type XmlNode } from './xml'

export type Button = 'L' | 'R' | 'M' | 'X1' | 'X2'
/** Touche : nom Logitech (« a », « lshift »…) ou scancode (0x1xx = étendue). */
export type Key = string | number

export type Step =
  | { t: 'key'; down: boolean; key: Key }
  | { t: 'btn'; down: boolean; button: Button }
  | { t: 'move'; dx: number; dy: number }
  | { t: 'wait'; ms: number }
  | { t: 'wheel'; n: number }

export type PlayMode = 'once' | 'hold' | 'toggle'

export interface ImportedMacro {
  name: string
  steps: Step[]
  /** Mode suggéré par le fichier (sinon « tant qu'appuyé », usage le plus courant). */
  mode?: PlayMode
  /** Bouton déclencheur suggéré par le fichier (numérotation des événements Logitech). */
  trigger?: number
}

export interface ImportResult {
  format: 'razer' | 'corsair' | 'amc'
  macros: ImportedMacro[]
  warnings: string[]
}

export const FORMATS = [
  { id: 'logitech', label: 'Logitech', soft: 'G HUB / LGS', ext: '.lua' },
  { id: 'razer', label: 'Razer', soft: 'Synapse', ext: '.xml' },
  { id: 'corsair', label: 'Corsair', soft: 'iCUE', ext: '.cueprofile' },
  { id: 'bloody', label: 'Bloody', soft: 'Bloody 7', ext: '.amc' },
  { id: 'a4tech', label: 'A4Tech', soft: 'X7 (Oscar)', ext: '.amc' },
  { id: 'sharkoon', label: 'Sharkoon', soft: 'Fireglider', ext: '.amc' },
] as const
export type FormatId = (typeof FORMATS)[number]['id']

// ── Noms de touches ──

/** Codes virtuels Windows (VK_*) → noms Logitech. */
const VK: Record<number, string> = {
  8: 'backspace', 9: 'tab', 13: 'enter', 16: 'lshift', 17: 'lctrl', 18: 'lalt', 19: 'pause', 20: 'capslock', 27: 'escape',
  32: 'spacebar', 33: 'pageup', 34: 'pagedown', 35: 'end', 36: 'home', 37: 'left', 38: 'up', 39: 'right', 40: 'down',
  44: 'printscreen', 45: 'insert', 46: 'delete', 91: 'lgui', 92: 'rgui', 93: 'appkey', 106: 'numstar', 107: 'numplus',
  109: 'numminus', 110: 'numperiod', 111: 'numslash', 144: 'numlock', 145: 'scrolllock', 160: 'lshift', 161: 'rshift',
  162: 'lctrl', 163: 'rctrl', 164: 'lalt', 165: 'ralt', 186: 'semicolon', 187: 'equal', 188: 'comma', 189: 'minus',
  190: 'period', 191: 'slash', 192: 'tilde', 219: 'lbracket', 220: 'backslash', 221: 'rbracket', 222: 'quote',
}
for (let i = 0; i < 26; i++) VK[65 + i] = String.fromCharCode(97 + i)
for (let i = 0; i <= 9; i++) VK[48 + i] = String(i)
for (let i = 0; i <= 9; i++) VK[96 + i] = `num${i}`
for (let i = 1; i <= 24; i++) VK[111 + i] = `f${i}`

/** Noms écrits dans les fichiers (iCUE, Bloody) → noms Logitech. */
const NAMES: Record<string, string> = {
  space: 'spacebar', spacebar: 'spacebar', enter: 'enter', return: 'enter', esc: 'escape', escape: 'escape', tab: 'tab',
  backspace: 'backspace', back: 'backspace', capslock: 'capslock', caps: 'capslock', shift: 'lshift', lshift: 'lshift',
  leftshift: 'lshift', rshift: 'rshift', rightshift: 'rshift', ctrl: 'lctrl', control: 'lctrl', lctrl: 'lctrl',
  leftctrl: 'lctrl', leftcontrol: 'lctrl', rctrl: 'rctrl', rightctrl: 'rctrl', rightcontrol: 'rctrl', alt: 'lalt',
  lalt: 'lalt', leftalt: 'lalt', ralt: 'ralt', rightalt: 'ralt', altgr: 'ralt', win: 'lgui', lwin: 'lgui', leftwin: 'lgui',
  rwin: 'rgui', up: 'up', down: 'down', left: 'left', right: 'right', uparrow: 'up', downarrow: 'down', leftarrow: 'left',
  rightarrow: 'right', home: 'home', end: 'end', pageup: 'pageup', pgup: 'pageup', pagedown: 'pagedown', pgdn: 'pagedown',
  insert: 'insert', ins: 'insert', delete: 'delete', del: 'delete', minus: 'minus', equal: 'equal', equals: 'equal',
  comma: 'comma', period: 'period', dot: 'period', slash: 'slash', semicolon: 'semicolon', quote: 'quote',
  apostrophe: 'quote', tilde: 'tilde', grave: 'tilde', backslash: 'backslash', lbracket: 'lbracket', rbracket: 'rbracket',
}

function keyFromName(raw: string): string | null {
  const s = raw.trim().toLowerCase().replace(/[\s_-]/g, '').replace(/^key/, '')
  if (/^[a-z0-9]$/.test(s)) return s
  if (/^f([1-9]|1\d|2[0-4])$/.test(s)) return s
  if (/^(num|numpad|kp)([0-9])$/.test(s)) return `num${s.slice(-1)}`
  if (/^d[0-9]$/.test(s)) return s.slice(1) // « D1 » (.NET)
  return NAMES[s] ?? null
}

// ── Razer Synapse (.xml) ──

const RAZER_BUTTONS: Record<number, Button> = { 1: 'L', 2: 'R', 3: 'M', 4: 'X1', 5: 'X2' }

export function parseRazer(xml: string): ImportResult {
  const warnings: string[] = []
  const root = parseXml(xml)
  const macros = descendants(root, 'Macro').filter((m) => child(m, 'MacroEvents'))
  if (!macros.length) throw new Error('Pas de macro Razer dans ce fichier (balise <Macro> / <MacroEvents> absente).')
  return {
    format: 'razer',
    warnings,
    macros: macros.map((m) => {
      const steps: Step[] = []
      const wait = (ms: number | null) => ms && ms > 0 && steps.push({ t: 'wait', ms })
      for (const e of children(child(m, 'MacroEvents'), 'MacroEvent')) {
        const type = numOf(e, 'Type')
        wait(numOf(e, 'Delay'))
        if (type === 1) {
          const k = child(e, 'KeyEvent')
          const code = numOf(k, 'Makecode')
          if (code === null) warnings.push('Touche Razer sans Makecode : ignorée')
          else {
            const ext = /true|1/i.test(textOf(k, 'IsExtended'))
            steps.push({ t: 'key', down: numOf(k, 'State') !== 1, key: ext ? code | 0x100 : code })
          }
        } else if (type === 2) {
          const b = child(e, 'MouseEvent')
          const button = RAZER_BUTTONS[numOf(b, 'MouseButton') ?? 0]
          if (button) steps.push({ t: 'btn', down: numOf(b, 'State') !== 1, button })
          else warnings.push(`Bouton Razer ${textOf(b, 'MouseButton')} non géré : ignoré`)
        } else if (type === 3) {
          const moves = children(child(e, 'MouseMovement'), 'MouseMovementEvent').map((v) => ({ x: numOf(v, 'X') ?? 0, y: numOf(v, 'Y') ?? 0, delay: numOf(v, 'Delay') ?? 0 }))
          // Positions à l'écran (enregistrement) ou déplacements relatifs ?
          const absolute = moves.length > 1 && moves.every((v) => v.x >= 0 && v.y >= 0) && moves.some((v) => v.x > 150 || v.y > 150)
          if (absolute) warnings.push(`« ${textOf(m, 'Name')} » : positions à l'écran converties en déplacements relatifs`)
          moves.forEach((v, i) => {
            wait(v.delay)
            if (!absolute) steps.push({ t: 'move', dx: v.x, dy: v.y })
            else if (i > 0) steps.push({ t: 'move', dx: v.x - moves[i - 1].x, dy: v.y - moves[i - 1].y })
          })
        } else warnings.push(`Événement Razer de type ${type} non géré : ignoré`)
      }
      return { name: textOf(m, 'Name') || 'Macro Razer', steps }
    }),
  }
}

// ── Corsair iCUE (.cueprofile, XML « cereal ») ──

function cerealTypes(root: XmlNode): Map<number, string> {
  // Premier usage : polymorphic_id = 0x80000000 | n avec polymorphic_name ; ensuite n seul.
  const names = new Map<number, string>()
  for (const p of descendants(root, 'polymorphic_name')) {
    const parent = findParent(root, p)
    const id = Number(textOf(parent, 'polymorphic_id'))
    if (Number.isFinite(id)) names.set(id & 0x7fffffff, p.text.trim())
  }
  return names
}

function findParent(root: XmlNode, target: XmlNode): XmlNode | undefined {
  for (const c of root.children) {
    if (c === target) return root
    const r = findParent(c, target)
    if (r) return r
  }
  return undefined
}

const typeOf = (types: Map<number, string>, n: XmlNode) => {
  const id = Number(textOf(n, 'polymorphic_id'))
  return textOf(n, 'polymorphic_name') || (Number.isFinite(id) ? types.get(id & 0x7fffffff) ?? '' : '')
}

const CORSAIR_BUTTONS: Record<string, Button> = {
  mouse1: 'L', left: 'L', leftbutton: 'L', mouse2: 'R', right: 'R', rightbutton: 'R', mouse3: 'M', middle: 'M',
  middlebutton: 'M', mouse4: 'X1', back: 'X1', backward: 'X1', xbutton1: 'X1', mouse5: 'X2', forward: 'X2', xbutton2: 'X2',
}
const cbutton = (s: string) => CORSAIR_BUTTONS[s.toLowerCase().replace(/[\s_-]/g, '')]
const EVENT_OF: Record<Button, number> = { L: 1, R: 2, M: 3, X1: 4, X2: 5 }

export function parseCorsair(xml: string): ImportResult {
  const warnings: string[] = []
  const root = parseXml(xml)
  const types = cerealTypes(root)
  const actions = descendants(root, 'ptr_wrapper')
    .map((w) => ({ w, holder: findParent(root, w)! }))
    .filter(({ holder }) => typeOf(types, holder) === 'MacroAction')
  if (!actions.length) throw new Error('Pas de macro iCUE (MacroAction) dans ce profil.')
  const macros = actions.map(({ w, holder }) => {
    const data = child(w, 'data')
    const base = child(data, 'base')
    const steps: Step[] = []
    for (const ev of child(data, 'events')?.children ?? []) {
      const kind = typeOf(types, ev)
      const d = child(child(ev, 'ptr_wrapper'), 'data')
      const sub = textOf(d, 'sub').toLowerCase()
      const down = !/release|up/.test(sub)
      const both = /stroke|click/.test(sub) // appui + relâchement
      if (/delay/i.test(kind)) {
        const ms = numOf(d, 'delay')
        if (ms && ms > 0) steps.push({ t: 'wait', ms })
      } else if (/keyboard/i.test(kind)) {
        for (const k of child(d, 'keys')?.children ?? []) {
          const key = keyFromName(k.text)
          if (!key) warnings.push(`Touche iCUE « ${k.text.trim()} » non reconnue : ignorée`)
          else if (both) steps.push({ t: 'key', down: true, key }, { t: 'key', down: false, key })
          else steps.push({ t: 'key', down, key })
        }
      } else if (/mouse/i.test(kind)) {
        const x = numOf(d, 'x') ?? numOf(d, 'dx')
        const y = numOf(d, 'y') ?? numOf(d, 'dy')
        const btn = cbutton(textOf(d, 'button') || textOf(d, 'keyName') || textOf(child(d, 'keys')?.children[0]))
        if (x !== null && y !== null) {
          if (/abs/i.test(kind) || /false/i.test(textOf(d, 'relative'))) warnings.push(`Mouvement iCUE absolu (${kind}) traité comme relatif`)
          steps.push({ t: 'move', dx: x, dy: y })
        } else if (btn) {
          if (both) steps.push({ t: 'btn', down: true, button: btn }, { t: 'btn', down: false, button: btn })
          else steps.push({ t: 'btn', down, button: btn })
        } else warnings.push(`Événement iCUE « ${kind} » non reconnu : envoie-moi ce fichier`)
      } else warnings.push(`Événement iCUE « ${kind || 'inconnu'} » non géré : ignoré`)
    }
    const hint = textOf(child(base, 'executionHints'), 'execHint').toLowerCase()
    const repeat = textOf(child(base, 'repeatOptions'), 'repeatMode').toLowerCase()
    const mode: PlayMode = /toggle/.test(hint) ? 'toggle' : /while|hold/.test(hint + repeat) ? 'hold' : repeat === 'norepeat' ? 'once' : 'hold'
    // Bouton associé : <second><first>G5</first>… à côté de l'action.
    const pair = findParent(root, holder)
    const b = cbutton(textOf(child(pair, 'second'), 'first'))
    return { name: textOf(base, 'name') || 'Macro iCUE', steps, mode, trigger: b ? EVENT_OF[b] : undefined }
  })
  return { format: 'corsair', macros, warnings }
}

// ── Bloody / A4Tech X7 / Sharkoon (.amc, éditeur Oscar) ──

const AMC_BUTTONS: Record<string, Button> = { left: 'L', right: 'R', middle: 'M' }

function parseAmcLines(src: string, warnings: string[]): Step[] {
  const steps: Step[] = []
  for (const raw of src.split(/\r?\n/)) {
    const line = raw.replace(/\/\/.*$/, '').trim()
    if (!line) continue
    const [cmd, ...args] = line.split(/\s+/)
    const c = cmd.toLowerCase()
    const n = (i: number) => Number(args[i])
    let m: RegExpMatchArray | null
    if (c === 'delay') {
      const ms = n(0) * (/^s(ec)?$/i.test(args[1] ?? '') ? 1000 : 1)
      if (ms > 0) steps.push({ t: 'wait', ms })
    } else if (c === 'mover') steps.push({ t: 'move', dx: n(0), dy: n(1) })
    else if ((m = c.match(/^(left|right|middle)(down|up)$/))) {
      const count = Math.max(1, n(0) || 1)
      for (let i = 0; i < count; i++) steps.push({ t: 'btn', down: m[2] === 'down', button: AMC_BUTTONS[m[1]] })
    } else if ((m = c.match(/^(?:xbutton|side)([12])(down|up)$/))) steps.push({ t: 'btn', down: m[2] === 'down', button: m[1] === '1' ? 'X1' : 'X2' })
    else if (c === 'keydown' || c === 'keyup') {
      const a = args[0] ?? ''
      const key = /^\d+$/.test(a) ? VK[Number(a)] : keyFromName(a)
      if (!key) warnings.push(`Touche Bloody « ${a} » non reconnue : ignorée`)
      else steps.push({ t: 'key', down: c === 'keydown', key })
    } else if (c === 'wheelup' || c === 'wheeldown') steps.push({ t: 'wheel', n: (c === 'wheelup' ? 1 : -1) * Math.max(1, n(0) || 1) })
    else warnings.push(`Instruction Bloody « ${line} » non gérée : ignorée`)
  }
  return steps
}

/** GUIOption/RepeatType des .amc : 0 une fois, 1 en boucle tant qu'appuyé, 2 bascule (vu : 1 sur une macro de tir auto). */
const AMC_REPEAT: Record<string, PlayMode> = { '0': 'once', '1': 'hold', '2': 'toggle' }

export function parseAmc(src: string, fileName = ''): ImportResult {
  const warnings: string[] = []
  const trimmed = src.trim()
  if (!trimmed.startsWith('<')) return { format: 'amc', warnings, macros: [{ name: 'Macro Bloody', steps: parseAmcLines(src, warnings), mode: 'hold' }] }
  const root = parseXml(src)
  const macros = descendants(root, 'DefaultMacro')
  const blocks = macros.length ? macros : [root]
  return {
    format: 'amc',
    warnings,
    macros: blocks.map((m, i) => {
      const onPress = descendants(child(m, 'KeyDown') ?? m, 'Syntax').map((s) => s.text).join('\n')
      const onRelease = descendants(child(m, 'KeyUp') ?? { name: '', attrs: {}, children: [], text: '' }, 'Syntax').map((s) => s.text).join('\n')
      if (onRelease.trim()) warnings.push('Partie « au relâchement » (KeyUp) de la macro Bloody ignorée : seule la partie « à l\'appui » est convertie')
      const base = fileName.replace(/^.*[\\/]/, '').replace(/\.amc$/i, '')
      const name = textOf(m, 'Major') || textOf(m, 'Description') || textOf(m, 'Software') || base || `Macro Bloody ${i + 1}`
      const repeat = textOf(child(m, 'GUIOption'), 'RepeatType')
      return { name, steps: parseAmcLines(onPress, warnings), mode: AMC_REPEAT[repeat] ?? 'hold' }
    }),
  }
}

export function importMacroFile(fileName: string, text: string): ImportResult {
  const ext = fileName.toLowerCase().split('.').pop()
  if (ext === 'xml') return parseRazer(text)
  if (ext === 'cueprofile') return parseCorsair(text)
  if (ext === 'amc') return parseAmc(text, fileName)
  throw new Error(`Extension .${ext} non gérée (attendu : .xml, .cueprofile ou .amc)`)
}

// ── Génération du script Lua ──

/** Numérotation IsMouseButtonPressed / PressMouseButton de Logitech (1 G, 2 milieu, 3 D). */
const PRESS_NUM: Record<number, number> = { 1: 1, 2: 3, 3: 2, 4: 4, 5: 5 }
const BTN_PRESS: Record<Button, number> = { L: 1, M: 2, R: 3, X1: 4, X2: 5 }
const BTN_EVENT: Record<Button, number> = { L: 1, R: 2, M: 3, X1: 4, X2: 5 }

export function durationMs(steps: Step[]) {
  return steps.reduce((t, s) => t + (s.t === 'wait' ? s.ms : 0), 0)
}

/**
 * Script Lua : `trigger` = bouton déclencheur (événements Logitech : 1 gauche,
 * 2 droit, 3 molette, 4 arrière, 5 avant).
 */
export function toLua(macro: ImportedMacro, trigger: number, mode: PlayMode, source: string): string {
  const triggerBtn = (Object.keys(BTN_EVENT) as Button[]).find((b) => BTN_EVENT[b] === trigger)
  // Macro qui ne fait que maintenir le bouton déclencheur (un appui au début,
  // un relâchement à la fin) : le doigt le fait déjà, on retire ces deux étapes.
  // Macro qui le tape plusieurs fois (tir automatique) : on garde tout.
  const isOwn = (s: Step) => s.t === 'btn' && s.button === triggerBtn
  const own = macro.steps.filter(isOwn)
  const downAt = macro.steps.findIndex((s) => isOwn(s) && s.t === 'btn' && s.down)
  const upAt = macro.steps.findIndex((s) => isOwn(s) && s.t === 'btn' && !s.down)
  const actions = macro.steps.map((s, i) => (s.t === 'move' || s.t === 'key' || s.t === 'wheel' ? i : -1)).filter((i) => i >= 0)
  const holdOnly = own.length <= 2 && (downAt < 0 || actions.every((i) => i > downAt && (upAt < 0 || i < upAt)))
  const steps = holdOnly ? macro.steps.filter((s) => !isOwn(s)) : macro.steps
  const lua = (k: Key) => (typeof k === 'number' ? `0x${k.toString(16)}` : JSON.stringify(k))
  const rows = steps.map((s) => {
    switch (s.t) {
      case 'wait': return `{"w", ${Math.round(s.ms)}}`
      case 'move': return `{"m", ${Math.round(s.dx)}, ${Math.round(s.dy)}}`
      case 'wheel': return `{"s", ${s.n}}`
      case 'key': return `{"k", ${s.down ? 1 : 0}, ${lua(s.key)}}`
      case 'btn': return `{"b", ${s.down ? 1 : 0}, ${BTN_PRESS[s.button]}}`
    }
  })
  const modeLabel = { once: 'une fois à chaque appui', hold: 'en boucle tant que le bouton est appuyé', toggle: 'en boucle, démarrée / arrêtée par un appui' }[mode]
  return `-- « ${macro.name.replace(/\n/g, ' ')} », converti depuis ${source} par PULSAR/VAK.
-- Bouton ${trigger}, ${modeLabel}. ${steps.length} étapes, ${durationMs(steps)} ms par passage.
${trigger === 1 ? 'EnablePrimaryMouseButtonEvents(true)\n' : ''}
local TRIGGER = ${trigger}      -- 1 gauche, 2 droit, 3 molette, 4 arrière, 5 avant
local HELD = ${PRESS_NUM[trigger]}         -- même bouton, numérotation IsMouseButtonPressed
local MODE = "${mode}"      -- "once", "hold" ou "toggle"

local STEPS = {
${rows.map((r) => `  ${r},`).join('\n')}
}

-- Joue la macro une fois ; « stop » dit quand s'arrêter en cours de route.
local function play(stop)
  for _, s in ipairs(STEPS) do
    if stop and stop() then return false end
    local t = s[1]
    if t == "w" then Sleep(s[2])
    elseif t == "m" then MoveMouseRelative(s[2], s[3])
    elseif t == "s" then MoveMouseWheel(s[2])
    elseif t == "k" then if s[2] == 1 then PressKey(s[3]) else ReleaseKey(s[3]) end
    elseif t == "b" then if s[2] == 1 then PressMouseButton(s[3]) else ReleaseMouseButton(s[3]) end
    end
  end
  return true
end

local skipNext = false -- l'appui qui arrête la bascule arrive aussi ensuite en événement

function OnEvent(event, arg)
  if event ~= "MOUSE_BUTTON_PRESSED" or arg ~= TRIGGER then return end
  if skipNext then skipNext = false return end
  if MODE == "once" then
    play()
  elseif MODE == "hold" then
    local released = function() return not IsMouseButtonPressed(HELD) end
    repeat until not play(released) or released()
  else
    -- Bascule : tourne jusqu'au prochain appui du même bouton.
    local wasUp = false
    local pressedAgain = function()
      local down = IsMouseButtonPressed(HELD)
      if not down then wasUp = true end
      return wasUp and down
    end
    repeat until not play(pressedAgain)
    skipNext = true
  end
end
`
}
