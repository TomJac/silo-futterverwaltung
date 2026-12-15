import { useEffect, useMemo, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import App from './App'
import { cloudConfigured, createCloudApi, myFarm, supabase } from './data/cloud'
import { createDemoApi } from './data/demo'
import { createLocalApi, localServerAvailable } from './data/local'
import type { Api } from './data/api'

/** Entscheidet zwischen Demo-Modus und Cloud (Anmeldung → Betrieb wählen → App). */
export default function Root() {
  // Läuft die App auf dem eigenen Server im Betrieb (Docker / Home Assistant)? Dann ohne Konten und Cloud.
  const [local, setLocal] = useState<boolean | undefined>(undefined)
  useEffect(() => { localServerAvailable().then(setLocal) }, [])
  if (local === undefined) return <Centered title="Stallbuch"><p className="muted">Lädt …</p></Centered>
  if (local) return <LocalRoot />
  return <HostedRoot />
}

function LocalRoot() {
  const api = useMemo(() => createLocalApi(localStorage.getItem('silo-current-user') ?? ''), [])
  return <App api={api} />
}

function HostedRoot() {
  const [demo, setDemo] = useState(!cloudConfigured || localStorage.getItem('silo-force-demo') === '1')
  if (demo) return <DemoRoot onExit={cloudConfigured ? () => { localStorage.removeItem('silo-force-demo'); setDemo(false) } : undefined} />
  return <CloudRoot onDemo={() => { localStorage.setItem('silo-force-demo', '1'); setDemo(true) }} />
}

function DemoRoot({ onExit }: { onExit?: () => void }) {
  // Der Benutzer wird in der App auf dem Sperrbildschirm gewählt
  const api = useMemo(() => createDemoApi(localStorage.getItem('silo-current-user') ?? localStorage.getItem('silo-demo-user') ?? ''), [])
  return <App api={api} onLeaveDemo={onExit} />
}

function CloudRoot({ onDemo }: { onDemo: () => void }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [farm, setFarm] = useState<{ farmId: string; displayName: string } | null | undefined>(undefined)

  useEffect(() => {
    supabase!.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase!.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])
  useEffect(() => {
    if (session) myFarm().then(setFarm)
    else setFarm(undefined)
  }, [session])

  if (session === undefined) return <Centered title="Stallbuch"><p className="muted">Lädt …</p></Centered>
  if (!session) return <Login onDemo={onDemo} />
  if (farm === undefined) return <Centered title="Stallbuch"><p className="muted">Lädt …</p></Centered>
  if (!farm) return <FarmSetup onDone={() => myFarm().then(setFarm)} />
  return <CloudApp farmId={farm.farmId} name={farm.displayName} />
}

function Login({ onDemo }: { onDemo: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [register, setRegister] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    setBusy(true); setMsg(null)
    const fn = register ? supabase!.auth.signUp({ email, password }) : supabase!.auth.signInWithPassword({ email, password })
    const { data, error } = await fn
    setBusy(false)
    if (error) setMsg(error.message === 'Invalid login credentials' ? 'E-Mail oder Passwort falsch.' : error.message)
    else if (register && !data.session) setMsg('Fast geschafft: Bitte den Link in der Bestätigungs-E-Mail öffnen.')
  }
  return (
    <Centered title={register ? 'Konto erstellen' : 'Anmelden'}>
      <label>E-Mail<input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label>Passwort<input type="password" autoComplete={register ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      {msg && <p className="notice">{msg}</p>}
      <button className="primary" disabled={busy || !email || password.length < 6} onClick={submit}>{register ? 'Registrieren' : 'Anmelden'}</button>
      <button className="link" onClick={() => setRegister(!register)}>{register ? 'Ich habe schon ein Konto' : 'Neues Konto erstellen'}</button>
      <button className="link muted" onClick={onDemo}>Demo ohne Anmeldung ansehen</button>
    </Centered>
  )
}

function FarmSetup({ onDone }: { onDone: () => void }) {
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [farmName, setFarmName] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const run = async (fn: 'create_farm' | 'join_farm') => {
    setErr(null)
    const args = fn === 'create_farm' ? { farm_name: farmName, member_name: name } : { code, member_name: name }
    const { error } = await supabase!.rpc(fn, args)
    if (error) setErr(error.message); else onDone()
  }
  return (
    <Centered title="Betrieb">
      <label>Dein Name (wird bei Einträgen protokolliert)<input value={name} onChange={(e) => setName(e.target.value)} /></label>
      <div className="card">
        <h3>Ich bin Mitarbeiter</h3>
        <label>Einladungscode<input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="z. B. 3FA9C21B" /></label>
        <button className="primary" disabled={!name.trim() || code.length < 6} onClick={() => run('join_farm')}>Beitreten</button>
      </div>
      <div className="card">
        <h3>Neuen Betrieb einrichten</h3>
        <label>Name des Betriebs<input value={farmName} onChange={(e) => setFarmName(e.target.value)} /></label>
        <button disabled={!name.trim() || !farmName.trim()} onClick={() => run('create_farm')}>Betrieb anlegen</button>
      </div>
      {err && <p className="notice">{err}</p>}
      <button className="link muted" onClick={() => supabase!.auth.signOut()}>Abmelden</button>
    </Centered>
  )
}

export function Centered({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="centered"><div className="centered-box"><h1>{title}</h1>{children}</div></div>
}

function CloudApp({ farmId, name }: { farmId: string; name: string }) {
  const api = useMemo(() => createCloudApi(farmId, name), [farmId, name])
  return <App api={api} />
}
