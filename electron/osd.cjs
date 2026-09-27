// Bulle affichée en bas de l'écran quand le palier DPI ou le profil change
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
</style></head><body>
<div class="pill" id="p">
  <svg viewBox="0 0 240 260"><path d="M168 0h52L72 260H20z"/></svg>
  <span class="dot" id="dot" hidden></span>
  <span class="main" id="main"></span><span class="unit" id="unit"></span>
  <span class="sub" id="sub"></span>
</div>
<script>
  const $ = (id) => document.getElementById(id)
  window.show = (p) => {
    const dpi = p.kind === 'dpi'
    $('dot').hidden = !(dpi && p.color)
    if (dpi && p.color) $('dot').style.background = p.color
    $('main').textContent = dpi ? String(p.dpi) : String(p.name)
    $('unit').textContent = dpi ? 'DPI' : ''
    $('sub').textContent = dpi ? 'palier ' + p.stage + (p.count ? '/' + p.count : '') : 'profil ' + p.profile
    const el = $('p')
    el.classList.remove('on')
    void el.offsetWidth // relance l'animation
    el.classList.add('on')
  }
</script>
</body></html>`

module.exports = { OSD_HTML, OSD_SIZE }
