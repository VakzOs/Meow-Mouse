// Fenêtre du réticule CROSS/VAK (voir electron/crosshair.cjs) : redessine le
// réticule à chaque changement de réglages.
import { crosshairSvg } from './crosshair'

const api = (globalThis as { crossApi?: { onConfig(cb: (c: unknown) => void): void; ready(): void } }).crossApi
const el = document.getElementById('c')!
api?.onConfig((cfg) => {
  el.innerHTML = crosshairSvg(cfg) // réglages validés par cleanCross : que des nombres et une couleur #rrggbb
})
api?.ready()
