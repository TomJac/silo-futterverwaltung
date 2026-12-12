import { useEffect, useRef, useState } from 'react'
import type { Api } from '../data/api'

const LAST = 'silo-last-activity'
const USER = 'silo-current-user'

/** Aktiver Benutzer am Gerät; nach `lockMinutes` ohne Bedienung wird gesperrt. */
export function useUserLock(api: Api, lockMinutes: number | undefined) {
  const [user, setUser] = useState<string | null>(() => {
    const u = localStorage.getItem(USER)
    const last = Number(localStorage.getItem(LAST) ?? 0)
    const expired = lockMinutes ? Date.now() - last > lockMinutes * 60_000 : false
    return u && !expired ? u : null
  })
  const minutes = useRef(lockMinutes)
  minutes.current = lockMinutes
  if (user) api.userName = user

  useEffect(() => {
    if (!user) return
    let lastWrite = 0
    const touch = () => {
      const now = Date.now()
      if (now - lastWrite > 15_000) { localStorage.setItem(LAST, String(now)); lastWrite = now }
    }
    touch()
    const check = () => {
      const m = minutes.current
      if (m && Date.now() - Number(localStorage.getItem(LAST) ?? 0) > m * 60_000) setUser(null)
    }
    const evs = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const
    evs.forEach((e) => window.addEventListener(e, touch, { passive: true }))
    const onVisible = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', onVisible)
    const iv = setInterval(check, 20_000)
    return () => {
      evs.forEach((e) => window.removeEventListener(e, touch))
      document.removeEventListener('visibilitychange', onVisible)
      clearInterval(iv)
    }
  }, [user])

  const choose = (name: string) => {
    localStorage.setItem(USER, name)
    localStorage.setItem(LAST, String(Date.now()))
    api.userName = name
    setUser(name)
  }
  const lock = () => setUser(null)
  return { user, choose, lock }
}

export function LockScreen({ people, current, onChoose, onAddPerson }: {
  people: string[]; current: string | null; onChoose: (name: string) => void; onAddPerson: (name: string) => Promise<void>
}) {
  const [adding, setAdding] = useState(people.length === 0)
  const [name, setName] = useState('')
  const last = localStorage.getItem(USER)
  const add = async () => {
    const n = name.trim()
    if (!n) return
    if (!people.includes(n)) await onAddPerson(n)
    onChoose(n)
  }
  return (
    <div className="centered lock">
      <div className="centered-box">
        <h1>Wer bist du?</h1>
        <p className="muted">Einträge werden mit deinem Namen protokolliert.</p>
        <div className="people">
          {people.map((p) => (
            <button key={p} className={`person ${p === (current ?? last) ? 'last' : ''}`} onClick={() => onChoose(p)}>
              <span className="avatar" aria-hidden>{p.slice(0, 1).toUpperCase()}</span>{p}
            </button>
          ))}
        </div>
        {adding ? (
          <div className="add-person">
            <label>Neuer Benutzer<input value={name} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') add() }} placeholder="Name" /></label>
            <button className="primary" disabled={!name.trim()} onClick={add}>Weiter</button>
          </div>
        ) : <button className="link" onClick={() => setAdding(true)}>+ Neuer Benutzer</button>}
      </div>
    </div>
  )
}
