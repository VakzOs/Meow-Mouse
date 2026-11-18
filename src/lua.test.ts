import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { createEngine } = require('../electron/lua/engine.cjs')

function fakeHost(pressed: string[] = []) {
  const h = {
    logs: [] as string[],
    inputs: [] as string[],
    warns: [] as string[],
    slept: 0,
    primary: false,
    dpiCalls: [] as number[],
    pressed: new Set(pressed),
    log: (t: string) => h.logs.push(t),
    clearLog: () => (h.logs = []),
    input: (c: string) => h.inputs.push(c),
    query: (what: string, arg: number) => (what === 'pos' ? [32768, 16384] : what === 'key' ? [arg === 0xa0 ? 1 : 0] : [0]),
    buttonDown: (b: string) => h.pressed.has(b),
    sleep: (ms: number) => {
      h.slept += ms
      // Le bouton est relâché au bout de 30 ms (boucle « tant qu'appuyé »).
      if (h.slept >= 30) h.pressed.clear()
    },
    setPrimary: (on: boolean) => (h.primary = on),
    dpi: (i: number) => h.dpiCalls.push(i),
    warn: (t: string) => h.warns.push(t),
    macros: [] as string[],
    macro: (a: string, n: string) => h.macros.push(`${a}:${n}`),
  }
  return h
}

describe('scripts Lua compatibles Logitech', () => {
  it('journal, touches par nom et par scancode', () => {
    const h = fakeHost()
    const e = createEngine(h)
    expect(
      e.load(`
        function OnEvent(event, arg, family)
          OutputLogMessage("%s %d %s\\n", event, arg, family)
          if event == "MOUSE_BUTTON_PRESSED" and arg == 5 then
            PressAndReleaseKey("lshift", "a")
            PressKey(0x1E) ReleaseKey(0x1E)
            PressKey("up") ReleaseKey("up")
          end
        end`),
    ).toEqual({ ok: true })
    expect(e.event('MOUSE_BUTTON_PRESSED', 5, 'mouse')).toEqual({ ok: true })
    expect(h.logs).toEqual(['MOUSE_BUTTON_PRESSED 5 mouse\n'])
    expect(h.inputs).toEqual(['k d 42 0', 'k d 30 0', 'k u 42 0', 'k u 30 0', 'k d 30 0', 'k u 30 0', 'k d 72 1', 'k u 72 1'])
  })

  it('script anti-recul typique : boucle tant que le bouton est appuyé', () => {
    const h = fakeHost(['L'])
    const e = createEngine(h)
    e.load(`
      EnablePrimaryMouseButtonEvents(true)
      function OnEvent(event, arg)
        if event == "MOUSE_BUTTON_PRESSED" and arg == 1 then
          repeat
            MoveMouseRelative(0, 3)
            Sleep(10)
          until not IsMouseButtonPressed(1)
        end
      end`)
    expect(h.primary).toBe(true)
    expect(e.event('MOUSE_BUTTON_PRESSED', 1, 'mouse').ok).toBe(true)
    expect(h.inputs).toEqual(['mm 0 3', 'mm 0 3', 'mm 0 3'])
    expect(h.slept).toBe(30)
  })

  it('numérotation Logitech des boutons (1 gauche, 2 milieu, 3 droit)', () => {
    const h = fakeHost(['R'])
    const e = createEngine(h)
    e.load(`
      PressAndReleaseMouseButton(2)
      MoveMouseTo(65535, 0) MoveMouseWheel(-2)
      right = IsMouseButtonPressed(3)
      x, y = GetMousePosition()
      shift = IsModifierPressed("lshift")
      OutputLogMessage("%s %d %d %s", tostring(right), x, y, tostring(shift))`)
    expect(h.inputs).toEqual(['m d M', 'm u M', 'ma 65535 0 0', 'mw -2'])
    expect(h.logs).toEqual(['true 32768 16384 true'])
  })

  it('compatibilité Lua 5.1, fonctions non gérées et DPI', () => {
    const h = fakeHost()
    const e = createEngine(h)
    expect(e.load(`local a, b = unpack({1, 2}) SetMouseDPITableIndex(a + b) OutputLogMessage("%d", table.getn({1,2,3}))`)).toEqual({ ok: true })
    expect(h.dpiCalls).toEqual([3])
    expect(h.logs).toEqual(['3'])
  })

  it('macros par nom et vitesse du pointeur', () => {
    const h = fakeHost()
    h.query = (what: string) => (what === 'speed' ? [12] : [0])
    const e = createEngine(h)
    expect(e.load(`PlayMacro("TEST") PressMacro("Tir") ReleaseMacro("Tir") AbortMacro()
      SetMouseSpeed(25) IncrementMouseSpeed(2) DecrementMouseSpeed()
      OutputLogMessage("%d", GetMouseSpeed())`)).toEqual({ ok: true })
    expect(h.macros).toEqual(['play:TEST', 'press:Tir', 'release:Tir', 'abort:'])
    expect(h.inputs).toEqual(['sp 20', 'sp 14', 'sp 11'])
    expect(h.logs).toEqual(['12'])
  })

  it('erreurs lisibles, sans planter le moteur', () => {
    const e = createEngine(fakeHost())
    expect(e.load('function OnEvent( end').ok).toBe(false)
    const r = e.load('PressKey("touche_inexistante")')
    expect(r.ok).toBe(false)
    expect(r.error).toContain('touche inconnue')
    expect(e.event('PROFILE_ACTIVATED', 0, '')).toEqual({ ok: true, skipped: true })
  })
})

describe('gestion des scripts par profil', () => {
  it('lance le script du profil actif et lui transmet les boutons', async () => {
    const fs = require('node:fs')
    const os = require('node:os')
    const path = require('node:path')
    const { ScriptHost } = require('../electron/lua/scripts.cjs')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-lua-'))
    const sent: { channel: string; payload: { kind?: string; text?: string } }[] = []
    const dpi: number[] = []
    const host = new ScriptHost({ dir, send: (channel: string, payload: never) => sent.push({ channel, payload }), onDpi: (i: number) => dpi.push(i) })
    host.saveProfile(2, {
      enabled: true,
      active: 'a',
      scripts: [{ id: 'a', name: 'Test', key: '', block: ['X1', 'L'], code: `function OnEvent(e, a) OutputLogMessage("%s %d", e, a) if e == "MOUSE_BUTTON_PRESSED" then SetMouseDPITableIndex(a) end end` }],
    })
    expect(host.profileConfig(2).block).toEqual(['X1'])
    await host.setProfile(1) // pas de script
    expect(host.status.running).toBe(false)
    await host.setProfile(2)
    expect(host.status.running).toBe(true)
    host.onHelperLine('D L') // clic gauche : ignoré sans EnablePrimaryMouseButtonEvents
    host.onHelperLine('D X1')
    await new Promise((r) => setTimeout(r, 300))
    await host.setProfile(3)
    const outs = sent.filter((s) => s.channel === 'script-log' && s.payload.kind === 'out').map((s) => s.payload.text)
    expect(outs).toEqual(['PROFILE_ACTIVATED 0', 'MOUSE_BUTTON_PRESSED 4', 'PROFILE_DEACTIVATED 0'])
    expect(dpi).toEqual([4])
    expect(host.status.running).toBe(false)
    await host.dispose()
  })
})

describe('alerte batterie', () => {
  it('à 20 %, puis à 10 %, une seule fois chacune, réarmée par la charge', () => {
    const { batteryAlert } = require('../electron/battery.cjs')
    const seen = new Set<number>()
    const run = (levels: [number, boolean][]) => levels.map(([l, c]) => batteryAlert(seen, l, c))
    expect(run([[25, false], [21, false], [20, false], [19, false], [12, false], [10, false], [9, false]])).toEqual([null, null, 20, null, null, 10, null])
    expect(run([[9, true], [30, false], [8, false], [15, false]])).toEqual([null, null, 10, null])
  })
})

describe('gestion des scripts : robustesse', () => {
  it('changements de profil rapprochés : un seul script, touches relâchées à l’arrêt', async () => {
    const fs = require('node:fs')
    const os = require('node:os')
    const path = require('node:path')
    const { ScriptHost } = require('../electron/lua/scripts.cjs')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-lua-'))
    const host = new ScriptHost({ dir, send: () => {}, onDpi: () => {} })
    const sent: string[] = []
    host.helperSend = (l: string) => sent.push(l)
    const code = `function OnEvent(e) if e == "PROFILE_ACTIVATED" then PressKey("lshift") PressMouseButton(1) end end`
    for (const p of [1, 2]) host.saveProfile(p, { enabled: true, active: 'a', scripts: [{ id: 'a', name: 'Test', key: '', block: [], code }] })
    await Promise.all([host.setProfile(1), host.setProfile(2), host.setProfile(2)])
    await new Promise((r) => setTimeout(r, 300))
    let workers = 0
    const count = () => (workers = host.worker ? 1 : 0)
    count()
    expect(workers).toBe(1)
    expect(host.profile).toBe(2)
    await host.dispose()
    expect(sent.slice(-4)).toEqual(['k u 42 0', 'm u L', 'b -', 'sr'])
  })
})

describe('MEOW/SCRIPT coupé dans Réglages', () => {
  it('arrête le script en cours, puis le relance quand l’outil est réactivé', async () => {
    const fs = require('node:fs')
    const os = require('node:os')
    const path = require('node:path')
    const { ScriptHost } = require('../electron/lua/scripts.cjs')
    const host = new ScriptHost({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'pv-lua-')), send: () => {}, onDpi: () => {} })
    host.helperSend = () => {}
    host.saveProfile(1, { enabled: true, active: 'a', scripts: [{ id: 'a', name: 'Test', key: '', block: [], code: 'function OnEvent(e) end' }] })
    await host.setProfile(1)
    expect(host.worker).toBeTruthy()
    await host.setDisabled(true)
    expect(host.worker).toBeFalsy()
    await host.setDisabled(false)
    expect(host.worker).toBeTruthy()
    await host.dispose()
  })
})

describe('mise à jour depuis le dépôt', () => {
  it('compte les nouveautés de origin/main et lit leur version', async () => {
    const { execSync } = require('node:child_process')
    const fs = require('node:fs')
    const os = require('node:os')
    const path = require('node:path')
    const { checkUpdate } = require('../electron/update.cjs')
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-maj-'))
    const sh = (cmd: string, cwd = tmp) => execSync(cmd, { cwd, stdio: 'pipe', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } }).toString().trim()
    sh('git init -q --bare -b main origin.git')
    sh('git clone -q origin.git dev 2>/dev/null')
    const dev = path.join(tmp, 'dev')
    const commit = (version: string) => {
      fs.writeFileSync(path.join(dev, 'package.json'), JSON.stringify({ version }))
      sh(`git add -A && git commit -qm v${version} && git push -q origin HEAD:main`, dev)
      return sh('git rev-parse HEAD', dev)
    }
    const built = commit('0.11.0')
    sh('git clone -q origin.git pc')
    const repo = path.join(tmp, 'pc')
    expect(await checkUpdate({ repo, commit: built })).toMatchObject({ available: false, behind: 0, version: '0.11.0' })
    commit('0.11.1')
    commit('0.12.0')
    expect(await checkUpdate({ repo, commit: built })).toMatchObject({ available: true, behind: 2, version: '0.12.0' })
    expect((await checkUpdate(null)).error).toContain('construire-windows.bat')
    expect((await checkUpdate({ repo: path.join(tmp, 'absent'), commit: built })).error).toContain('introuvable')
  })
})

describe('macros de la souris jouées par un script', () => {
  it('PlayMacro par nom, PressMacro en boucle jusqu’à ReleaseMacro, arrêt propre', async () => {
    const fs = require('node:fs')
    const os = require('node:os')
    const path = require('node:path')
    const { ScriptHost } = require('../electron/lua/scripts.cjs')
    const host = new ScriptHost({ dir: fs.mkdtempSync(path.join(os.tmpdir(), 'pv-lua-')), send: () => {}, onDpi: () => {} })
    const sent: string[] = []
    const warns: string[] = []
    host.helperSend = (l: string) => sent.push(l)
    host.log = (kind: string, text: string) => kind === 'warn' && warns.push(text)
    // a (0x04) avec 5 ms d'appui ; Maj gauche (0xE1) + flèche haut (0x52)
    host.setMacros([
      { name: 'TEST', events: [{ kind: 'down', key: 0x04 }, { kind: 'delay', ms: 5 }, { kind: 'up', key: 0x04 }] },
      { name: 'Tir', events: [{ kind: 'down', key: 0xe1 }, { kind: 'down', key: 0x52 }, { kind: 'delay', ms: 20 }, { kind: 'up', key: 0x52 }, { kind: 'up', key: 0xe1 }] },
    ])
    host.onMacro('play', 'test')
    await new Promise((r) => setTimeout(r, 30))
    expect(sent).toEqual(['k d 30 0', 'k u 30 0'])
    sent.length = 0
    host.onMacro('press', 'Tir')
    await new Promise((r) => setTimeout(r, 50))
    host.onMacro('release', 'Tir')
    await new Promise((r) => setTimeout(r, 60))
    expect(sent.length).toBeGreaterThanOrEqual(8) // au moins 2 tours
    expect(sent.slice(0, 4)).toEqual(['k d 42 0', 'k d 72 1', 'k u 72 1', 'k u 42 0'])
    expect(host.playing.size).toBe(0)
    sent.length = 0
    host.onMacro('press', 'Tir')
    await new Promise((r) => setTimeout(r, 5))
    host.onMacro('abort', '')
    await new Promise((r) => setTimeout(r, 30))
    expect(sent).toEqual(['k d 42 0', 'k d 72 1', 'k u 42 0', 'k u 72 1']) // tout est relâché
    host.onMacro('play', 'inconnue')
    expect(warns[0]).toContain('« TEST »')
  })
})

describe('MEOW/SCRIPT : plusieurs scripts par profil', () => {
  it('reprend l’ancien script, change de script à chaud (suivant, activer/désactiver)', async () => {
    const fs = require('node:fs')
    const os = require('node:os')
    const path = require('node:path')
    const { ScriptHost } = require('../electron/lua/scripts.cjs')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pv-lua-'))
    // Ancien format : un script par profil.
    fs.writeFileSync(path.join(dir, 'scripts.json'), JSON.stringify({ 1: { enabled: true, block: ['X2'] } }))
    fs.writeFileSync(path.join(dir, 'profil-1.lua'), 'function OnEvent(e) OutputLogMessage("A %s", e) end')
    const sent: { channel: string; payload: { kind?: string; text?: string } }[] = []
    const switches: { name: string; on: boolean }[] = []
    const host = new ScriptHost({ dir, send: (channel: string, payload: never) => sent.push({ channel, payload }), onDpi: () => {}, onSwitch: (i: never) => switches.push(i) })
    host.helperSend = () => {}
    const prof = host.getAll().profiles[1]
    expect(prof.scripts).toHaveLength(1)
    expect(prof.scripts[0]).toMatchObject({ name: 'Script 1', block: ['X2'], code: 'function OnEvent(e) OutputLogMessage("A %s", e) end' })
    host.saveProfile(1, { ...prof, scripts: [...prof.scripts, { id: 'b', name: 'Tir', key: '', block: [], code: 'function OnEvent(e) OutputLogMessage("B %s", e) end' }] })
    await host.setProfile(1)
    await new Promise((r) => setTimeout(r, 200))
    host.cycle() // → « Tir »
    await new Promise((r) => setTimeout(r, 400))
    expect(host.status.scriptName).toBe('Tir')
    host.toggle() // scripts désactivés
    await new Promise((r) => setTimeout(r, 400))
    expect(host.status.running).toBe(false)
    expect(switches.map((s) => `${s.name}:${s.on}`)).toEqual(['Tir:true', 'Tir:false'])
    const outs = sent.filter((s) => s.channel === 'script-log' && s.payload.kind === 'out').map((s) => s.payload.text)
    expect(outs).toEqual(['A PROFILE_ACTIVATED', 'A PROFILE_DEACTIVATED', 'B PROFILE_ACTIVATED', 'B PROFILE_DEACTIVATED'])
    await host.dispose()
  })
})
