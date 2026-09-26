import { useState } from 'react'
import { copyProfile } from './fusion/backup'
import type { FeinmannF01, FusionSnapshot } from './fusion/device'

const NAMES_KEY = 'pulsar-vak:noms-profils'
const PROFILES = [1, 2, 3, 4, 5, 6]

/** Noms des profils, gardés dans le navigateur (la souris ne stocke pas de nom). */
function loadNames(): Record<number, string> {
  try {
    return JSON.parse(localStorage.getItem(NAMES_KEY) ?? '{}')
  } catch {
    return {}
  }
}

function saveNames(names: Record<number, string>) {
  try {
    localStorage.setItem(NAMES_KEY, JSON.stringify(names))
  } catch {
    // stockage indisponible : les noms restent pour cette session
  }
}

interface Props {
  mouse: FeinmannF01
  snap: FusionSnapshot
  editing: boolean
  onSnap: (s: FusionSnapshot) => void
}

type Status = { kind: 'idle' } | { kind: 'busy'; text: string } | { kind: 'ok'; text: string } | { kind: 'error'; text: string }

export default function ProfileBar({ mouse, snap, editing, onSnap }: Props) {
  const [names, setNames] = useState(loadNames)
  const [renaming, setRenaming] = useState<number | null>(null)
  const [draft, setDraft] = useState('')
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [copyTarget, setCopyTarget] = useState<number>(() => (snap.activeProfile === 1 ? 2 : 1))
  const busy = status.kind === 'busy'
  const active = snap.activeProfile
  const nameOf = (p: number) => names[p]?.trim() || `Profil ${p}`
  // Après un changement de profil, la cible ne peut pas être le profil actif.
  const target = copyTarget === active ? PROFILES.find((p) => p !== active)! : copyTarget

  const run = async (text: string, task: () => Promise<FusionSnapshot>, done: (s: FusionSnapshot) => string) => {
    setStatus({ kind: 'busy', text })
    try {
      const s = await task()
      onSnap(s)
      setStatus({ kind: 'ok', text: done(s) })
    } catch (e) {
      setStatus({ kind: 'error', text: e instanceof Error ? e.message : String(e) })
    }
  }

  const switchTo = (p: number) =>
    run(`Passage à « ${nameOf(p)} »…`, async () => {
      await mouse.switchProfile(p)
      return mouse.readAll()
    }, () => `« ${nameOf(p)} » actif, réglages relus`)

  const copy = () => {
    const ok = window.confirm(
      `Copier « ${nameOf(active)} » vers « ${nameOf(target)} » ?\n\n` +
        `Tous les réglages du profil ${target} (DPI, polling, LED, boutons…) seront remplacés. ` +
        `La souris passera sur le profil ${target}.`,
    )
    if (!ok) return
    run(`Copie vers le profil ${target}…`, async () => {
      const { snapshot, applied } = await copyProfile(mouse, snap, target, (label, i, total) =>
        setStatus({ kind: 'busy', text: total > 1 ? `Copie ${i}/${total} : ${label}` : label }),
      )
      setStatus({ kind: 'busy', text: `${applied} réglage(s) copiés` })
      if (names[active] && !names[target]) rename(target, `${nameOf(active)} (copie)`)
      return snapshot
    }, (s) => `Copie terminée : « ${nameOf(s.activeProfile)} » actif`)
  }

  const rename = (p: number, name: string) => {
    const next = { ...names, [p]: name.trim().slice(0, 24) }
    if (!next[p]) delete next[p]
    setNames(next)
    saveNames(next)
  }

  return (
    <section className="card profiles">
      <div className="profiles-head">
        <h2>Profils</h2>
        <span className="muted small">
          Chaque profil garde ses propres réglages (DPI, polling, LED, boutons…). Les noms sont gardés dans ce navigateur.
        </span>
      </div>

      <div className="profile-chips">
        {PROFILES.map((p) =>
          renaming === p ? (
            <input
              key={p}
              className="profile-name-input"
              autoFocus
              value={draft}
              maxLength={24}
              placeholder={`Profil ${p}`}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={() => { rename(p, draft); setRenaming(null) }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { rename(p, draft); setRenaming(null) }
                if (e.key === 'Escape') setRenaming(null)
              }}
            />
          ) : (
            <div key={p} className={`profile-chip ${p === active ? 'on' : ''}`}>
              <button disabled={busy || p === active} onClick={() => switchTo(p)} title={p === active ? 'Profil actif' : 'Activer ce profil'}>
                <span className="num">{p}</span> {nameOf(p)}
              </button>
              <button
                className="icon"
                title="Renommer"
                disabled={busy}
                onClick={() => { setDraft(names[p] ?? ''); setRenaming(p) }}
              >
                ✎
              </button>
            </div>
          ),
        )}
      </div>

      {editing && (
        <div className="profile-copy">
          <span className="muted small">Copier « {nameOf(active)} » vers</span>
          <select value={target} disabled={busy} onChange={(e) => setCopyTarget(Number(e.target.value))}>
            {PROFILES.filter((p) => p !== active).map((p) => (
              <option key={p} value={p}>
                {p} · {nameOf(p)}
              </option>
            ))}
          </select>
          <button className="secondary" disabled={busy} onClick={copy}>
            Copier
          </button>
        </div>
      )}

      <div className="status small">
        {status.kind === 'busy' && <span className="muted">{status.text}</span>}
        {status.kind === 'ok' && <span className="ok">✓ {status.text}</span>}
        {status.kind === 'error' && <span className="err">✗ {status.text}</span>}
      </div>
    </section>
  )
}
