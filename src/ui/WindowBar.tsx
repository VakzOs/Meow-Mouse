import { useEffect, useState } from 'react'
import { desktop } from '../desktop'

/**
 * Barre de fenêtre de l'application de bureau (fenêtre sans cadre) : bande
 * du haut pour déplacer (double-clic : agrandir) et boutons Réduire /
 * Agrandir / Fermer.
 */
export default function WindowBar() {
  const [max, setMax] = useState(false)
  useEffect(() => {
    if (!desktop) return
    desktop.window.isMaximized().then(setMax)
    return desktop.window.onMaximized(setMax)
  }, [])
  if (!desktop) return null
  const w = desktop.window
  return (
    <div className="winbar" onDoubleClick={(e) => e.target === e.currentTarget && w.toggleMaximize()}>
      <div className="winbar-buttons">
        <button aria-label="Réduire" title="Réduire" onClick={w.minimize}>
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M0 5.5h10" stroke="currentColor" /></svg>
        </button>
        <button aria-label={max ? 'Restaurer' : 'Agrandir'} title={max ? 'Restaurer' : 'Agrandir'} onClick={w.toggleMaximize}>
          {max ? (
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" aria-hidden="true"><path d="M2.5 2.5V.5h7v7h-2M.5 2.5h7v7h-7z" /></svg>
          ) : (
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" aria-hidden="true"><path d="M.5.5h9v9h-9z" /></svg>
          )}
        </button>
        <button className="close" aria-label="Fermer" title="Fermer (reste près de l'horloge)" onClick={w.close}>
          <svg width="10" height="10" viewBox="0 0 10 10" stroke="currentColor" aria-hidden="true"><path d="M.5.5l9 9M9.5.5l-9 9" /></svg>
        </button>
      </div>
    </div>
  )
}
