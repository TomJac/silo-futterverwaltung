import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Api } from './data/api'
import type { FarmData } from './types'
import { feedSiloLevel, feedSiloParts, growthForecast, learnCurve, type FeedSiloPart, type FeedSiloLevel, type GrowthForecast, type LearnedCurve } from './domain'
import { checkLocalReminder } from './reminders'
import Dashboard from './views/Dashboard'
import Feed from './views/Feed'
import Statistics from './views/Statistics'
import Animals from './views/Animals'
import Settings from './views/Settings'
import Tasks, { openTasks } from './views/Tasks'
import { LockScreen, useUserLock } from './views/Lock'

export type Tab = 'overview' | 'feed' | 'alt' | 'neu' | 'tenne' | 'tasks' | 'stats' | 'settings'
const TABS: { id: Tab; title: string; icon: string; short?: string }[] = [
  { id: 'overview', title: 'Übersicht', icon: '◉', short: 'Start' },
  { id: 'feed', title: 'Futter', icon: '⇄' },
  { id: 'neu', title: 'Neuer Stall', icon: '⌂', short: 'Neu' },
  { id: 'alt', title: 'Alter Stall', icon: '⌂', short: 'Alt' },
  { id: 'tenne', title: 'Tenne', icon: '◍' },
  { id: 'tasks', title: 'Aufgaben', icon: '☑' },
  { id: 'stats', title: 'Statistik', icon: '▥' },
  { id: 'settings', title: 'Einstellungen', icon: '⚙', short: 'Optionen' },
]

export type Action = 'new-mix' | 'new-delivery' | `new-delivery:${string}`
export const isDeliveryAction = (a: Action | null): a is Action => !!a && a.startsWith('new-delivery')

export interface Ctx {
  api: Api
  data: FarmData
  reload: () => Promise<void>
  windowDays: number
  forecasts: Record<string, GrowthForecast>
  learned: LearnedCurve
  /** Füllstand der Fütterungssilos (berechnet) */
  /** parts: Inhalt je Durchgang, wenn zwei Durchgänge im Stall stehen (Silo wird zweigeteilt dargestellt) */
  feedLevels: { alt: FeedSiloLevel & { parts: FeedSiloPart[] | null }; neu: FeedSiloLevel & { parts: FeedSiloPart[] | null } }
  setWindowDays: (n: number) => void
  go: (t: Tab, action?: Action) => void
  action: Action | null
  clearAction: () => void
  onLeaveDemo?: () => void
  /** Benutzer wechseln (zeigt den Sperrbildschirm) */
  switchUser: () => void
}

export default function App({ api, onLeaveDemo }: { api: Api; onLeaveDemo?: () => void }) {
  const [data, setData] = useState<FarmData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('overview')
  const [action, setAction] = useState<Action | null>(null)
  const [windowDays, setWindowDaysState] = useState(Number(localStorage.getItem('silo-window-days') ?? 14))
  const setWindowDays = (n: number) => { localStorage.setItem('silo-window-days', String(n)); setWindowDaysState(n) }

  const reload = useCallback(async () => {
    try { setData(await api.load()); setError(null) } catch (e) { setError(String((e as Error).message ?? e)) }
  }, [api])

  useEffect(() => { reload(); return api.subscribe(reload) }, [api, reload])
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') reload() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [reload])

  const forecasts = useMemo(() => {
    if (!data) return {} as Record<string, GrowthForecast>
    const ids = data.silos.map((s) => s.id)
    return Object.fromEntries(data.silos.map((s) => [s.id, growthForecast(s, ids, data, data.batches, data.growth, windowDays)]))
  }, [data, windowDays])
  const learned = useMemo(() => (data ? learnCurve(data, data.batches, data.growth) : { factors: [], days: 0 }), [data])
  const feedLevels = useMemo(() => {
    const mk = (st: 'alt' | 'neu') => {
      if (!data) return { kg: 0, capacityKg: 0, ratio: 0, perDayKg: 0, emptyAt: null, lastFill: null, parts: null }
      const cap = data.feedSilos?.[st] ?? 4000
      const whole = feedSiloLevel(st, cap, data, data.batches, data.growth, learned.factors)
      const parts = feedSiloParts(st, cap, data, data.batches, data.growth, learned.factors)
      if (!parts) return { ...whole, parts }
      // Zwei Durchgänge: Gesamtinhalt = Summe der Teile, leer = sobald der erste Teil leer ist
      const kg = parts.reduce((s, p) => s + p.level.kg, 0)
      const empties = parts.map((p) => p.level.emptyAt).filter((x): x is number => x != null)
      return { ...whole, kg, ratio: cap ? Math.min(1, kg / cap) : 0, perDayKg: parts.reduce((s, p) => s + p.level.perDayKg, 0),
        emptyAt: empties.length ? Math.min(...empties) : null, parts }
    }
    return { alt: mk('alt'), neu: mk('neu') }
  }, [data, learned])
  const orderAlerts = useMemo(() => (data
    ? data.silos.map((s) => ({ silo: s, f: forecasts[s.id] })).filter((x) => x.f?.needsOrderNow)
    : []), [data, forecasts])

  useEffect(() => { if (data) checkLocalReminder(orderAlerts) }, [data, orderAlerts])
  const { user, choose, lock } = useUserLock(api, data?.lockMinutes ?? 30)

  if (!data) return <div className="centered"><p className="muted">{error ? `Fehler beim Laden: ${error}` : 'Lädt …'}</p></div>

  if (!user) return <LockScreen people={data.people} current={null} onChoose={choose}
    onAddPerson={async (n) => { await api.updatePeople([...data.people, n], data.lockMinutes); await reload() }} />

  const ctx: Ctx = { switchUser: lock, api, data, reload, windowDays, forecasts, learned, feedLevels, setWindowDays, action, clearAction: () => setAction(null), onLeaveDemo,
    go: (t, a) => { setTab(t); setAction(a ?? null) } }

  const todayIso = new Date().toLocaleDateString('sv-SE')
  const urgent = data ? openTasks(data.tasks).filter((t) => t.priority === 'hoch' || (t.due_date != null && t.due_date <= todayIso)).length : 0
  return (
    <div className="app">
      <nav className="tabs">
        <div className="brand">Stallbuch</div>
        {TABS.map((t) => (
          <button key={t.id} title={t.title} className={tab === t.id ? 'active' : ''} onClick={() => { setTab(t.id); setAction(null) }}>
            <span className="icon" aria-hidden>{t.icon}</span><span>{t.short ? <><span className="t-long">{t.title}</span><span className="t-short">{t.short}</span></> : t.title}{t.id === 'tasks' && urgent > 0 && <span className="count">{urgent}</span>}</span>
          </button>
        ))}
      </nav>
      <main>
        <div className="userbar">{api.mode === 'demo' && <span className="demo-tag" title="Daten nur in diesem Browser">Demo</span>}<span className="who"><strong>{user}</strong></span><button onClick={lock}>Benutzer wechseln</button></div>
        {error && <div className="notice">Verbindungsproblem: {error}</div>}
        {(() => { const o = api.offlineInfo?.(); return o && (o.offline || o.pending > 0) ? <div className="notice offline">{o.offline ? 'Server nicht erreichbar, Arbeit läuft auf diesem Gerät weiter.' : 'Übertrage …'}{o.pending ? ` ${o.pending} ${o.pending === 1 ? 'Eintrag wartet' : 'Einträge warten'} auf Übertragung.` : ''}</div> : null })()}
        {orderAlerts.length > 0 && tab !== 'settings' && (
          <div className="alert">
            <strong>Futter bestellen:</strong> {orderAlerts.map((a) => a.silo.name).join(', ')}
          </div>
        )}
        {tab === 'overview' && <Dashboard ctx={ctx} />}
        {tab === 'feed' && <Feed ctx={ctx} />}
        {(tab === 'alt' || tab === 'neu' || tab === 'tenne') && <Animals key={tab} ctx={ctx} stable={tab} />}
        {tab === 'tasks' && <Tasks ctx={ctx} />}
        {tab === 'stats' && <Statistics ctx={ctx} />}
        {tab === 'settings' && <Settings ctx={ctx} />}
      </main>
    </div>
  )
}
