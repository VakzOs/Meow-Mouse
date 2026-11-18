// Fenêtre du réticule MEOW/CROSS (voir electron/crosshair.cjs) : redessine le
// réticule à chaque changement de réglages, et l'image éventuelle dessous.
import { CROSS_BOX, cleanCross, crossImageUrl, crosshairSvg, imageLayout } from './crosshair'

interface CrossApi {
  onConfig(cb: (c: unknown) => void): void
  ready(): void
  resize(w: number, h: number): void
}

const api = (globalThis as { crossApi?: CrossApi }).crossApi
const el = document.getElementById('c')!
const img = document.getElementById('i') as HTMLImageElement
let cfg = cleanCross({})

/** Place l'image (point de visée au centre) et demande la taille de fenêtre qu'il faut. */
function place() {
  if (!cfg.image || !img.naturalWidth) {
    img.hidden = true
    api?.resize(CROSS_BOX, CROSS_BOX)
    return
  }
  const l = imageLayout(cfg, img.naturalWidth, img.naturalHeight, screen.width, screen.height)
  Object.assign(img.style, { width: `${l.w}px`, height: `${l.h}px`, marginLeft: `${l.dx}px`, marginTop: `${l.dy}px`, opacity: String(cfg.opacity / 100) })
  img.hidden = false
  api?.resize(l.boxW, l.boxH)
}

img.onload = place
img.onerror = () => {
  img.removeAttribute('src')
  place()
}

api?.onConfig((raw) => {
  cfg = cleanCross(raw)
  el.innerHTML = crosshairSvg(cfg) // réglages validés par cleanCross : que des nombres et une couleur #rrggbb
  const src = cfg.image ? crossImageUrl(cfg.image) : ''
  if (src && img.getAttribute('src') !== src) img.src = src // place() à la fin du chargement
  else {
    if (!src) img.removeAttribute('src')
    place()
  }
})
api?.ready()
