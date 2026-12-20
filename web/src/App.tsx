import Batches from './views/Batches'
import { EnergyPage } from './views/Energy'
import { ManurePage } from './views/Manure'
import { JournalPage } from './views/Journal'
import { canSeePrices } from './prices'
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
import { Icon, type IconName } from './views/icons'

export type Tab = 'overview' | 'feed' | 'alt' | 'neu' | 'tenne' | 'tasks' | 'journal' | 'batches' | 'stats' | 'energy' | 'manure' | 'settings'
const TABS: { id: Tab; title: string; icon: IconName }[] = [
  { id: 'overview', title: 'Übersicht', icon: 'overview' },
  { id: 'feed', title: 'Futter', icon: 'feed' },
  { id: 'neu', title: 'Neuer Stall', icon: 'barn' },
  { id: 'alt', title: 'Alter Stall', icon: 'barn' },
  { id: 'tenne', title: 'Tenne', icon: 'tenne' },
  { id: 'batches', title: 'Durchgänge', icon: 'batches' },
  { id: 'tasks', title: 'Aufgaben', icon: 'tasks' },
  { id: 'journal', title: 'Stallbuch', icon: 'journal' },
  { id: 'stats', title: 'Statistik', icon: 'stats' },
  { id: 'energy', title: 'Energie', icon: 'energy' },
  { id: 'manure', title: 'Gülle', icon: 'manure' },
  { id: 'settings', title: 'Einstellungen', icon: 'settings' },
]
const tabTitle = (id: Tab) => TABS.find((t) => t.id === id)!.title

/** Navigation am Handy: fünf Reiter, verwandte Seiten liegen gemeinsam hinter einem Reiter und sind im Kopfband umschaltbar */
const PHONE_TABS: { title: string; icon: IconName; tabs: Tab[] }[] = [
  { title: 'Start', icon: 'overview', tabs: ['overview'] },
  { title: 'Futter', icon: 'feed', tabs: ['feed'] },
  { title: 'Ställe', icon: 'barn', tabs: ['neu', 'alt', 'tenne', 'batches'] },
  { title: 'Aufgaben', icon: 'tasks', tabs: ['tasks'] },
  { title: 'Mehr', icon: 'more', tabs: ['journal', 'stats', 'energy', 'manure', 'settings'] },
]

export type Action = 'new-mix' | 'new-delivery' | `new-delivery:${string}` | `batch:${string}`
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
  /** Angemeldete Person */
  user: string
  /** Darf die Person Preise sehen? */
  seePrices: boolean
  /** Benutzer wechseln (zeigt den Sperrbildschirm) */
  switchUser: () => void
}

export default function App({ api, onLeaveDemo }: { api: Api; onLeaveDemo?: () => void }) {
  const [data, setData] = useState<FarmData | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<Tab>('overview')
  const [action, setAction] = useState<Action | null>(null)
  // Zuletzt geöffnete Seite je Handy-Reiter, damit „Ställe“ und „Mehr“ dort weitermachen
  const [lastInGroup, setLastInGroup] = useState<Record<string, Tab>>({})
  const group = PHONE_TABS.find((g) => g.tabs.includes(tab))!
  useEffect(() => { setLastInGroup((l) => ({ ...l, [group.title]: tab })) }, [group.title, tab])
  const openTab = (t: Tab) => { setTab(t); setAction(null); window.scrollTo(0, 0) }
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

  const ctx: Ctx = { user, seePrices: canSeePrices(data, user), switchUser: lock, api, data, reload, windowDays, forecasts, learned, feedLevels, setWindowDays, action, clearAction: () => setAction(null), onLeaveDemo,
    go: (t, a) => { setTab(t); setAction(a ?? null) } }

  const todayIso = new Date().toLocaleDateString('sv-SE')
  const urgent = data ? openTasks(data.tasks).filter((t) => t.priority === 'hoch' || (t.due_date != null && t.due_date <= todayIso)).length : 0
  const subline = [
    tab === 'overview' && new Date().toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }),
    api.mode === 'demo' && 'Demo',
  ].filter(Boolean).join(', ')
  return (
    <div className="app">
      <nav className="tabs">
        <div className="brand">Stallbuch</div>
        {PHONE_TABS.map((g) => {
          const active = g.tabs.includes(tab)
          return (
            <button key={g.title} className={'m-only' + (active ? ' active' : '')} aria-current={active ? 'page' : undefined}
              onClick={() => openTab(active ? tab : g.tabs.find((t) => t === lastInGroup[g.title]) ?? g.tabs[0])}>
              <span className="icon" aria-hidden><Icon name={g.icon} /></span><span>{g.title}{g.tabs[0] === 'tasks' && urgent > 0 && <span className="count">{urgent}</span>}</span>
            </button>
          )
        })}
        {TABS.map((t) => (
          <button key={t.id} title={t.title} className={'d-only' + (tab === t.id ? ' active' : '')} aria-current={tab === t.id ? 'page' : undefined} onClick={() => openTab(t.id)}>
            <span className="icon" aria-hidden><Icon name={t.icon} /></span><span>{t.title}{t.id === 'tasks' && urgent > 0 && <span className="count">{urgent}</span>}</span>
          </button>
        ))}
      </nav>
      <main>
        <header className="topband">
          <div className="line">
            <h1>{tabTitle(tab)}{subline && <span className="date" title={api.mode === 'demo' ? 'Daten nur in diesem Browser' : undefined}>{subline}</span>}</h1>
            <button className="me" onClick={lock} title="Benutzer wechseln" aria-label={`${user}, Benutzer wechseln`}><i aria-hidden>{user.slice(0, 1).toUpperCase()}</i><span>{user}</span></button>
          </div>
          {group.tabs.length > 1 && (
            <div className="sub">
              {group.tabs.map((t) => <button key={t} className={t === tab ? 'active' : ''} aria-current={t === tab ? 'page' : undefined} onClick={() => openTab(t)}>{tabTitle(t)}</button>)}
            </div>
          )}
        </header>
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
        {tab === 'journal' && <JournalPage ctx={ctx} />}
        {tab === 'batches' && <Batches ctx={ctx} />}
        {tab === 'stats' && <Statistics ctx={ctx} />}
        {tab === 'energy' && <EnergyPage ctx={ctx} />}
        {tab === 'manure' && <ManurePage ctx={ctx} />}
        {tab === 'settings' && <Settings ctx={ctx} />}
      </main>
    </div>
  )
}
