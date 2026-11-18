// Gomme magique de MEOW/CROSS : rend transparente la zone de couleur proche du
// pixel cliqué (fond d'une image de réticule). Travaille sur des pixels RGBA.

/**
 * Efface (alpha 0) les pixels de couleur proche de celui en (x, y).
 * `tolerance` de 0 à 100 : écart maximal par canal, en % de 255.
 * Contigu par défaut : seulement la zone qui touche le clic, sans passer par les
 * parties déjà effacées (sinon un 2e clic « fuit » dans tous les contours qui
 * touchent le fond). `everywhere` efface cette couleur dans toute l'image.
 * Renvoie le nombre de pixels effacés.
 */
export function eraseFill(data: Uint8ClampedArray, w: number, h: number, x: number, y: number, tolerance: number, everywhere = false): number {
  if (x < 0 || y < 0 || x >= w || y >= h) return 0
  const s = (y * w + x) * 4
  if (data[s + 3] === 0) return 0
  const r = data[s]
  const g = data[s + 1]
  const b = data[s + 2]
  const thr = (Math.min(100, Math.max(0, tolerance)) / 100) * 255
  const near = (i: number) => Math.max(Math.abs(data[i] - r), Math.abs(data[i + 1] - g), Math.abs(data[i + 2] - b)) <= thr
  let n = 0
  if (everywhere) {
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] !== 0 && near(i)) {
        data[i + 3] = 0
        n++
      }
    }
    return n
  }
  const seen = new Uint8Array(w * h)
  const stack = new Int32Array(w * h)
  let top = 0
  stack[top++] = y * w + x
  seen[y * w + x] = 1
  while (top > 0) {
    const p = stack[--top]
    const i = p * 4
    if (data[i + 3] === 0 || !near(i)) continue
    data[i + 3] = 0
    n++
    const px = p % w
    const push = (q: number) => {
      if (!seen[q]) {
        seen[q] = 1
        stack[top++] = q
      }
    }
    if (px > 0) push(p - 1)
    if (px < w - 1) push(p + 1)
    if (p >= w) push(p - w)
    if (p < w * (h - 1)) push(p + w)
  }
  return n
}
