import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { importMacroFile, parseAmc, parseCorsair, parseRazer, toLua } from './macroFiles'

const require = createRequire(import.meta.url)
const { createEngine } = require('../../electron/lua/engine.cjs')

// Structures reprises de fichiers réels (Synapse 3), valeurs réduites.
const RAZER_REL = `﻿<?xml version="1.0" encoding="utf-8"?>
<Macro xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <Name>Recul</Name><Guid>x</Guid>
  <MacroEvents>
    <MacroEvent><Type>1</Type><KeyEvent><Makecode>30</Makecode><State>0</State></KeyEvent></MacroEvent>
    <MacroEvent><Type>1</Type><Delay>15</Delay><KeyEvent><Makecode>30</Makecode><State>1</State></KeyEvent></MacroEvent>
    <MacroEvent><Type>3</Type><MouseMovement>
      <MouseMovementEvent><Type>3</Type><X>-3</X><Y>3</Y><Delay>10</Delay></MouseMovementEvent>
      <MouseMovementEvent><Type>3</Type><X>3</X><Y>-3</Y><Delay>10</Delay></MouseMovementEvent>
    </MouseMovement></MacroEvent>
  </MacroEvents>
</Macro>`

const RAZER_ABS = `<Macro><Name>AK</Name><MacroEvents>
  <MacroEvent><Type>2</Type><MouseEvent><MouseButton>1</MouseButton><State>0</State></MouseEvent></MacroEvent>
  <MacroEvent><Type>3</Type><Delay>0</Delay><MouseMovement>
    <MouseMovementEvent><Type>3</Type><X>976</X><Y>717</Y><Delay>0</Delay></MouseMovementEvent>
    <MouseMovementEvent><Type>3</Type><X>968</X><Y>729</Y><Delay>29</Delay></MouseMovementEvent>
    <MouseMovementEvent><Type>3</Type><X>960</X><Y>741</Y><Delay>26</Delay></MouseMovementEvent>
  </MouseMovement></MacroEvent>
  <MacroEvent><Type>2</Type><Delay>2</Delay><MouseEvent><MouseButton>1</MouseButton><State>1</State></MouseEvent></MacroEvent>
</MacroEvents></Macro>`

// Structure « cereal » d'iCUE (reprise d'un profil réel) ; 2ᵉ événement clavier par identifiant seul.
const ICUE = `<?xml version="1.0" encoding="utf-8"?>
<cereal><value0><profile><actions size="dynamic">
<value1>
  <first>
    <polymorphic_id>2147483680</polymorphic_id>
    <polymorphic_name>MacroAction</polymorphic_name>
    <ptr_wrapper><id>2147483696</id><data>
      <base>
        <name>Rapid E</name>
        <repeatOptions><repeatMode>RepeatConstantly</repeatMode></repeatOptions>
        <executionHints><execHint>Toggle</execHint></executionHints>
        <attachedActions size="dynamic"/>
      </base>
      <events size="dynamic">
        <value0><polymorphic_id>2147483681</polymorphic_id><polymorphic_name>KeyboardMacroActionEvent</polymorphic_name>
          <ptr_wrapper><id>1</id><data><base/><keys size="dynamic"><value0>E</value0></keys><sub>KeyPress</sub></data></ptr_wrapper></value0>
        <value1><polymorphic_id>2147483682</polymorphic_id><polymorphic_name>DelayMacroActionEvent</polymorphic_name>
          <ptr_wrapper><id>2</id><data><base/><useRandom>false</useRandom><delay>20</delay></data></ptr_wrapper></value1>
        <value2><polymorphic_id>33</polymorphic_id>
          <ptr_wrapper><id>3</id><data><base/><keys size="dynamic"><value0>E</value0></keys><sub>KeyRelease</sub></data></ptr_wrapper></value2>
      </events>
    </data></ptr_wrapper>
  </first>
  <second><first>Mouse5</first><second>Click</second></second>
</value1>
</actions></profile></value0></cereal>`

const AMC = `<?xml version="1.0" encoding="UTF-8"?>
<Root>
  <DefaultMacro>
    <Major>AK-47</Major>
    <Description>test</Description>
    <KeyDown><Syntax>LeftDown 1
Delay 50 ms
MoveR -1 8
KeyDown 20 1
KeyUp 20 1
KeyDown A 1
KeyUp A 1
Tourne 3
MoveR 0 8</Syntax></KeyDown>
    <KeyUp><Syntax>LeftUp 1</Syntax></KeyUp>
  </DefaultMacro>
</Root>`

describe('import Razer Synapse', () => {
  it('touches, attentes et mouvements relatifs', () => {
    const r = parseRazer(RAZER_REL)
    expect(r.macros[0].name).toBe('Recul')
    expect(r.macros[0].steps).toEqual([
      { t: 'key', down: true, key: 30 },
      { t: 'wait', ms: 15 },
      { t: 'key', down: false, key: 30 },
      { t: 'wait', ms: 10 },
      { t: 'move', dx: -3, dy: 3 },
      { t: 'wait', ms: 10 },
      { t: 'move', dx: 3, dy: -3 },
    ])
    expect(r.warnings).toEqual([])
  })

  it('positions à l’écran converties en déplacements, clics conservés', () => {
    const r = parseRazer(RAZER_ABS)
    expect(r.macros[0].steps).toEqual([
      { t: 'btn', down: true, button: 'L' },
      { t: 'wait', ms: 29 },
      { t: 'move', dx: -8, dy: 12 },
      { t: 'wait', ms: 26 },
      { t: 'move', dx: -8, dy: 12 },
      { t: 'wait', ms: 2 },
      { t: 'btn', down: false, button: 'L' },
    ])
    expect(r.warnings[0]).toContain('positions')
  })
})

describe('import Corsair iCUE', () => {
  it('macro clavier, identifiants « cereal » réutilisés, mode et bouton', () => {
    const r = parseCorsair(ICUE)
    expect(r.macros).toEqual([
      {
        name: 'Rapid E',
        mode: 'toggle',
        trigger: 5,
        steps: [
          { t: 'key', down: true, key: 'e' },
          { t: 'wait', ms: 20 },
          { t: 'key', down: false, key: 'e' },
        ],
      },
    ])
    expect(r.warnings).toEqual([])
  })
})

describe('import Bloody / A4Tech X7 / Sharkoon (.amc)', () => {
  it('syntaxe Oscar, touches par nom et par code, lignes inconnues signalées', () => {
    const r = parseAmc(AMC)
    expect(r.macros[0].name).toBe('AK-47')
    expect(r.macros[0].steps).toEqual([
      { t: 'btn', down: true, button: 'L' },
      { t: 'wait', ms: 50 },
      { t: 'move', dx: -1, dy: 8 },
      { t: 'key', down: true, key: 'capslock' },
      { t: 'key', down: false, key: 'capslock' },
      { t: 'key', down: true, key: 'a' },
      { t: 'key', down: false, key: 'a' },
      { t: 'move', dx: 0, dy: 8 },
    ])
    expect(r.warnings.join(' ')).toContain('Tourne 3')
    expect(r.warnings.join(' ')).toContain('KeyUp')
  })

  it('choisit le lecteur selon l’extension', () => {
    expect(importMacroFile('a.XML', RAZER_REL).format).toBe('razer')
    expect(importMacroFile('b.cueprofile', ICUE).format).toBe('corsair')
    expect(importMacroFile('c.amc', AMC).format).toBe('amc')
    expect(() => importMacroFile('d.mgn', '')).toThrow('.mgn')
  })
})

describe('vrai fichier .amc (Bloody)', () => {
  it('M1916 Marksman : tir auto, mode repris de RepeatType', () => {
    const { readFileSync } = require('node:fs')
    const path = require('node:path')
    const src = readFileSync(path.join(__dirname, 'M1916_AUTO_Marksman_4x.amc'), 'utf8')
    const r = importMacroFile('M1916_AUTO_Marksman_4x.amc', src)
    expect(r.warnings).toEqual([])
    expect(r.macros[0]).toMatchObject({ name: 'Celi-Rigotti (FR) 1.25x', mode: 'hold' })
    expect(r.macros[0].steps).toEqual([
      { t: 'btn', down: true, button: 'L' },
      { t: 'wait', ms: 28 },
      { t: 'btn', down: false, button: 'L' },
      { t: 'move', dx: 0, dy: 10 },
      { t: 'move', dx: -1, dy: 0 },
      { t: 'move', dx: 1, dy: 0 },
      { t: 'wait', ms: 64 },
    ])
  })
})

describe('script Lua généré', () => {
  function run(code: string, pressFor: number) {
    let slept = 0
    const inputs: string[] = []
    const errors: string[] = []
    const host = {
      log: () => {}, clearLog: () => {}, warn: () => {}, setPrimary: () => {}, dpi: () => {}, macro: () => {},
      input: (c: string) => inputs.push(c),
      query: () => [0, 0],
      buttonDown: () => slept < pressFor,
      sleep: (ms: number) => (slept += ms),
    }
    const e = createEngine(host)
    const l = e.load(code)
    if (!l.ok) errors.push(l.error)
    const r = e.event('MOUSE_BUTTON_PRESSED', 1, 'mouse')
    if (!r.ok) errors.push(r.error)
    return { inputs, errors, slept }
  }

  it('« tant qu’appuyé » : boucle jusqu’au relâchement, sans rejouer le clic gauche', () => {
    const m = parseRazer(RAZER_ABS).macros[0]
    const { inputs, errors } = run(toLua(m, 1, 'hold', 'AK.xml'), 100)
    expect(errors).toEqual([])
    expect(inputs.every((i) => i === 'mm -8 12')).toBe(true)
    expect(inputs.length).toBeGreaterThanOrEqual(3)
  })

  it('« une fois » : un seul passage, touches par scancode', () => {
    const m = parseRazer(RAZER_REL).macros[0]
    const { inputs, errors } = run(toLua(m, 1, 'once', 'r.xml'), 1000)
    expect(errors).toEqual([])
    expect(inputs).toEqual(['k d 30 0', 'k u 30 0', 'mm -3 3', 'mm 3 -3'])
  })

  it('tir auto (.amc) : les clics gauches de la macro sont gardés', () => {
    const { readFileSync } = require('node:fs')
    const path = require('node:path')
    const m = importMacroFile('m.amc', readFileSync(path.join(__dirname, 'M1916_AUTO_Marksman_4x.amc'), 'utf8')).macros[0]
    const { inputs, errors } = run(toLua(m, 1, 'hold', 'm.amc'), 150)
    expect(errors).toEqual([])
    expect(inputs.slice(0, 5)).toEqual(['m d L', 'm u L', 'mm 0 10', 'mm -1 0', 'mm 1 0'])
    expect(inputs.filter((i) => i === 'm d L').length).toBe(2) // 2 tirs en 150 ms (92 ms par tir)
  })

  it('les macros .amc et iCUE donnent un script valide', () => {
    for (const code of [toLua(parseAmc(AMC).macros[0], 4, 'hold', 'a.amc'), toLua(parseCorsair(ICUE).macros[0], 5, 'toggle', 'p.cueprofile')]) {
      const e = createEngine({ log() {}, clearLog() {}, warn() {}, setPrimary() {}, dpi() {}, macro() {}, input() {}, query: () => [0, 0], buttonDown: () => false, sleep() {} })
      expect(e.load(code)).toEqual({ ok: true })
    }
  })
})
