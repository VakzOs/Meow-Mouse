// Bulle affichée en bas de l'écran quand le DPI ou le profil change
// (fenêtre transparente, jamais active, les clics passent au travers).
// Tout le texte passe par textContent : un nom de profil n'est jamais du HTML.

const OSD_SIZE = { width: 360, height: 76 }

const OSD_HTML = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><style>
  html, body { margin: 0; height: 100%; background: transparent; overflow: hidden; user-select: none; }
  body { display: flex; align-items: center; justify-content: center;
    font-family: 'Segoe UI Variable Display', 'Segoe UI', system-ui, sans-serif; }
  .pill { display: flex; align-items: center; gap: 14px; height: 56px; padding: 0 22px 0 18px; border-radius: 14px;
    background: rgba(18, 18, 17, 0.92); color: #f4f4f1; box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.08); opacity: 0; }
  .pill.on { animation: osd 1.8s ease forwards; }
  @keyframes osd { 0% { opacity: 0; transform: translateY(6px); } 8% { opacity: 1; transform: none; } 78% { opacity: 1; } 100% { opacity: 0; } }
  svg { width: 14px; height: 18px; fill: #8fa9ff; flex: none; }
  .dot { width: 10px; height: 10px; border-radius: 50%; flex: none; box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.2); }
  .dot[hidden] { display: none; }
  .main { font-size: 26px; font-weight: 700; letter-spacing: -0.01em; white-space: nowrap; max-width: 220px; overflow: hidden; text-overflow: ellipsis; }
  .unit { font-size: 14px; font-weight: 600; color: #a8a8a2; margin-left: -8px; }
  .sub { font-size: 13px; color: #a8a8a2; white-space: nowrap; }
  .sub:empty { display: none; }
  .batt { display: none; width: 26px; height: 14px; flex: none; }
  .batt.on { display: block; }
  .low .main { color: #f5b041; }
  .critical .main { color: #ff6b5e; }
</style></head><body>
<div class="pill" id="p">
  <svg id="logo" viewBox="0 0 240 260"><path d="M168 0h52L72 260H20z"/></svg>
  <span class="dot" id="dot" hidden></span>
  <svg class="batt" id="batt" viewBox="0 0 26 14" style="fill:none;stroke:#a8a8a2;stroke-width:1.5"><rect x="1" y="1" width="21" height="12" rx="2.5"/><path d="M24.5 5v4"/><rect id="lvl" x="3.5" y="3.5" width="4" height="7" rx="1" style="stroke:none"/></svg>
  <span class="main" id="main"></span><span class="unit" id="unit"></span>
  <span class="sub" id="sub"></span>
</div>
<script>
  const $ = (id) => document.getElementById(id)
  window.show = (p) => {
    const dpi = p.kind === 'dpi'
    const bat = p.kind === 'battery'
    const script = p.kind === 'script'
    const el = $('p')
    $('logo').style.fill = script ? '#3ecf6e' : '#8fa9ff' // MEOW/SCRIPT : slash vert
    $('dot').hidden = !(dpi && p.color)
    if (dpi && p.color) $('dot').style.background = p.color
    $('batt').classList.toggle('on', bat)
    if (bat) {
      $('lvl').setAttribute('width', String(Math.max(1.5, (16 * p.level) / 100)))
      $('lvl').style.fill = p.critical ? '#ff6b5e' : '#f5b041'
    }
    $('main').textContent = dpi ? String(p.dpi) : bat ? p.level + ' %' : script && !p.on ? 'Scripts' : String(p.name)
    $('unit').textContent = dpi ? 'DPI' : ''
    $('sub').textContent = dpi ? '' : bat ? (p.critical ? 'batterie très faible' : 'batterie faible') : script ? (p.on ? 'script' : 'désactivés') : 'profil ' + p.profile
    el.classList.toggle('low', bat && !p.critical)
    el.classList.toggle('critical', bat && !!p.critical)
    el.style.animationDuration = (p.ms || 1800) + 'ms'
    el.classList.remove('on')
    void el.offsetWidth // relance l'animation
    el.classList.add('on')
  }
</script>
</body></html>`

module.exports = { OSD_HTML, OSD_SIZE }
