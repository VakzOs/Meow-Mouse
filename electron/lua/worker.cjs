// Fil d'exécution d'un script Lua. Les scripts Logitech sont synchrones
// (Sleep bloque, IsMouseButtonPressed se lit dans une boucle) : le script
// tourne ici, séparé de l'application, et attend avec Atomics.wait.
//
// ctrl (Int32Array partagé) :
//   [0] compteur d'événements   [1] n° de la dernière réponse
//   [2] [3] valeurs de la réponse   [4..8] boutons L R M X1 X2 (1 = appuyé)
const { workerData, parentPort, receiveMessageOnPort } = require('node:worker_threads')
const { createEngine } = require('./engine.cjs')

const { ctrl, port, code, name } = workerData
const BTN = { L: 4, R: 5, M: 6, X1: 7, X2: 8 }
const sleeper = new Int32Array(new SharedArrayBuffer(4))
const post = (m) => parentPort.postMessage(m)
let queryId = 0

const host = {
  log: (text) => post({ type: 'log', text }),
  clearLog: () => post({ type: 'clear' }),
  warn: (text) => post({ type: 'warn', text }),
  input: (cmd) => post({ type: 'input', cmd }),
  query(what, arg) {
    const id = ++queryId
    post({ type: 'query', id, what, arg })
    const deadline = Date.now() + 500
    for (;;) {
      const done = Atomics.load(ctrl, 1)
      if (done === id) return [Atomics.load(ctrl, 2), Atomics.load(ctrl, 3)]
      const left = deadline - Date.now()
      if (left <= 0) return [0, 0]
      Atomics.wait(ctrl, 1, done, left)
    }
  },
  buttonDown: (b) => Atomics.load(ctrl, BTN[b]) === 1,
  sleep: (ms) => Atomics.wait(sleeper, 0, 0, ms),
  setPrimary: (on) => post({ type: 'primary', on }),
  dpi: (index) => post({ type: 'dpi', index }),
  macro: (action, name) => post({ type: 'macro', action, name }),
}

const engine = createEngine(host)
const report = (r, what) => r.ok || post({ type: 'error', text: `${what} : ${r.error}` })

report(engine.load(code, name), 'Chargement')
post({ type: 'loaded' })

for (;;) {
  const seq = Atomics.load(ctrl, 0)
  let m
  while ((m = receiveMessageOnPort(port))) {
    const { event, arg, family } = m.message
    report(engine.event(event, arg, family), event)
    if (event === 'PROFILE_DEACTIVATED') post({ type: 'deactivated' })
  }
  Atomics.wait(ctrl, 0, seq)
}
