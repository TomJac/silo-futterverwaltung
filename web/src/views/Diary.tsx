import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Ctx } from '../App'
import type { FarmData, Stable } from '../types'
import { SIZE_CLASSES, noteSpotsText, stableTitle } from '../types'
import { kgText } from '../domain'
import { storeName } from '../manure'
import { spotLabel } from './LossSpot'
import { Empty, fmtDate } from './ui'

// Stallbuch: alles, was an einem Tag eingetragen wurde, als Doppelseite (Vortag links, gewählter Tag rechts)

type Cat = 'feed' | 'animals' | 'note' | 'task' | 'energy' | 'manure'
const CAT: Record<Cat, string> = { feed: 'Futter', animals: 'Tiere', note: 'Notiz', task: 'Aufgabe', energy: 'Energie', manure: 'Gülle' }
const ENERGY: Record<string, string> = { gas_delivery: 'Gaslieferung', gas_level: 'Gasstand', power: 'Stromzähler' }
const MANURE: Record<string, string> = { level: 'Füllstand', pump: 'Umpumpen', spread: 'Ausbringung' }
interface Entry { time: string | null; cat: Cat; title: string; text?: string; detail?: string; who?: string | null; warn?: boolean }

/** Kalendertag (yyyy-mm-dd, Ortszeit) */
const dayOf = (s: string | null | undefined) => {
  if (!s) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const d = new Date(s)
  return isNaN(+d) ? null : d.toLocaleDateString('sv-SE')
}
/** Uhrzeit, wenn bekannt */
const timeOf = (s: string | null | undefined) => {
  if (!s || /^\d{4}-\d{2}-\d{2}$/.test(s)) return null
  const d = new Date(s)
  return isNaN(+d) ? null : d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
}
const n = (v: number, d = 0) => Number(v).toLocaleString('de-DE', { maximumFractionDigits: d })
const addDays = (day: string, k: number) => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + k); return d.toLocaleDateString('sv-SE') }
const join = (l: (string | number | null | undefined | false)[]) => l.filter(Boolean).join(' · ')

export function diaryDays(a: FarmData) {
  const m = new Map<string, Entry[]>()
  const put = (d: string | null, x: Entry) => { if (!d) return; if (!m.has(d)) m.set(d, []); m.get(d)!.push(x) }
  // Uhrzeit nur, wenn der Eintrag am selben Tag angelegt wurde
  const timeIf = (d: string, created?: string | null) => (created && dayOf(created) === d ? timeOf(created) : null)
  const silo = (id: string) => a.silos.find((s) => s.id === id)?.name ?? 'Silo'
  const st = (s?: Stable | null) => (s ? stableTitle(s) : '')

  for (const d of a.deliveries) put(dayOf(d.delivered_at), { time: timeOf(d.delivered_at), cat: 'feed', title: `Futterlieferung ${silo(d.silo_id)}`,
    detail: join([kgText(d.amount_kg ?? 0), d.feed_type, d.supplier, d.note_number && `Lieferschein ${d.note_number}`]), who: d.created_by })

  for (const x of a.mixes) {
    const comps = x.components.filter((c) => c.kg > 0), adds = x.additives.filter((c) => c.amount > 0)
    if (comps.length || adds.length) put(dayOf(x.mixed_at), { time: timeOf(x.mixed_at), cat: 'feed', title: `Mischung${x.plan_step ? ` ${x.plan_step}` : ''}`,
      detail: join([comps.map((c) => `${silo(c.silo_id)} ${kgText(c.kg)}`).join(' + '), ...adds.map((c) => `${c.name} ${n(c.amount, 1)} ${c.unit}`), x.note]), who: x.created_by })
    const parts = ([['Alter Stall', x.feed_alt_kg], ['Neuer Stall', x.feed_neu_kg], ['Tenne', x.feed_tenne_kg ?? 0]] as const).filter(([, k]) => k > 0)
    if (parts.length) {
      const at = x.conveyed_at ?? x.mixed_at
      put(dayOf(at), { time: timeOf(at), cat: 'feed', title: 'Futter gefördert', detail: parts.map(([s, k]) => `${s} ${kgText(k)}`).join(' · '), who: x.created_by })
    }
  }

  for (const k of a.corrections) put(dayOf(k.measured_at), { time: timeOf(k.measured_at), cat: 'feed',
    title: k.measured_kg === 0 ? `${silo(k.silo_id)} leer gemeldet` : `Inventur ${silo(k.silo_id)}`,
    detail: join([k.measured_kg ? `${kgText(k.measured_kg)} gemessen` : '', k.note && k.note !== 'Silo leer gemeldet' ? k.note : '']), who: k.created_by })

  for (const b of a.batches) put(b.start_date, { time: timeIf(b.start_date, (b as { created_at?: string }).created_at), cat: 'animals', title: `Einstallung ${st(b.stable)}`,
    detail: join([`${n(b.animal_count)} Tiere`, b.start_weight_kg ? `${n(b.start_weight_kg, 1)} kg` : '', b.compartments?.length ? `Abteil ${[...b.compartments].sort().join(', ')}` : '', b.supplier]),
    who: (b as { created_by?: string }).created_by })

  for (const e of a.events) {
    const size = e.size_class ? SIZE_CLASSES.find((s) => s.id === e.size_class)?.title : ''
    const title = e.kind === 'verlust' ? `Verlust ${st(e.stable)}` : e.kind === 'verkauf' ? `Verkauf ${st(e.stable)}`
      : e.kind === 'umstallung' ? `Umstallung ${st(e.stable)} → ${e.to_stable ? stableTitle(e.to_stable) : '?'}`
        : `Durchgang beendet ${st(e.stable)}`
    const cnt = e.kind === 'abschluss'
      ? (e.count ? `Abweichung: ${e.count > 0 ? `${n(e.count)} ${e.count === 1 ? 'Tier fehlt' : 'Tiere fehlen'}` : `${n(-e.count)} zu viel`}` : 'keine Abweichung')
      : `${n(e.count)} ${e.count === 1 ? 'Tier' : 'Tiere'}`
    put(e.event_date, { time: timeIf(e.event_date, (e as { created_at?: string }).created_at), cat: 'animals', warn: e.kind === 'verlust' || (e.kind === 'abschluss' && !!e.count), title,
      detail: join([cnt, spotLabel(e), size, e.weight_kg ? `${kgText(e.weight_kg)}${e.count > 1 ? ` (Ø ${n(e.weight_kg / e.count, 1)} kg)` : ''}` : '', e.partner, e.note]), who: e.created_by })
  }

  for (const j of a.journal) put(j.entry_date, { time: timeIf(j.entry_date, j.created_at), cat: 'note', title: join([j.category ?? 'Notiz', st(j.stable), noteSpotsText(j)]), text: j.text, who: j.created_by })

  for (const t of a.tasks) {
    if (t.created_at) put(dayOf(t.created_at), { time: timeOf(t.created_at), cat: 'task', title: 'Aufgabe angelegt', text: t.title,
      detail: join([t.area, t.assignee && `für ${t.assignee}`, t.due_date && `fällig ${fmtDate(`${t.due_date}T12:00:00`)}`, t.priority === 'hoch' && 'wichtig']), who: t.created_by })
    if (t.done && t.done_at) put(dayOf(t.done_at), { time: timeOf(t.done_at), cat: 'task', title: 'Aufgabe erledigt', text: t.title, detail: t.area ?? undefined, who: t.done_by })
  }

  for (const x of a.energy ?? []) put(x.date, { time: timeIf(x.date, x.created_at), cat: 'energy', title: ENERGY[x.kind] ?? 'Energie',
    detail: join([x.kind === 'power' && x.kwh != null && `Zählerstand ${n(x.kwh, 1)} kWh`, x.liters && `${n(x.liters)} l geliefert`, x.pct != null && `Tank ${n(x.pct)} %`, x.note]), who: x.created_by })

  for (const g of a.manure ?? []) put(g.date, { time: timeIf(g.date, g.created_at), cat: 'manure', title: MANURE[g.kind] ?? 'Gülle',
    detail: join([g.kind === 'pump' ? `${storeName(g.store)} → ${storeName(g.to_store)}` : storeName(g.store), g.m3 != null && `${n(g.m3)} m³`, g.field, g.area_ha && `${n(g.area_ha, 1)} ha`, g.note]), who: g.created_by })

  for (const l of m.values()) l.sort((x, z) => (x.time ?? '').localeCompare(z.time ?? ''))
  return m
}

export function DiaryPage({ ctx }: { ctx: Ctx }) {
  const today = new Date().toLocaleDateString('sv-SE')
  const [day, setDay] = useState(today)
  const days = useMemo(() => diaryDays(ctx.data), [ctx.data])
  const touch = useRef<{ x: number; y: number } | null>(null)
  const prev = addDays(day, -1)
  const go = useCallback((k: number) => setDay((x) => { const r = addDays(x, k); return r > today ? today : r }), [today])
  useEffect(() => {
    const h = (k: KeyboardEvent) => {
      const t = k.target as HTMLElement | null
      if (t?.closest?.('input,textarea,select,.sheet')) return
      if (k.key === 'ArrowLeft') go(-1); else if (k.key === 'ArrowRight') go(1)
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [go])
  const rel = (x: string) => x === today ? 'Heute' : x === addDays(today, -1) ? 'Gestern' : x === addDays(today, -2) ? 'Vorgestern'
    : new Date(`${x}T12:00:00`).toLocaleDateString('de-DE', { weekday: 'long' })
  const page = (x: string, cur: boolean) => {
    const l = days.get(x) ?? []
    return (
      <section key={x} className={`card diary-page${cur ? ' diary-current' : ''}`}>
        <header className="diary-head">
          <div className="diary-dayname">{rel(x)}</div>
          <h2>{new Date(`${x}T12:00:00`).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' })}</h2>
          <div className="muted small">{l.length ? `${l.length} ${l.length === 1 ? 'Eintrag' : 'Einträge'}` : 'keine Einträge'}</div>
        </header>
        {l.length === 0 ? <Empty>An diesem Tag wurde nichts eingetragen.</Empty> : (
          <ol className="diary-list">
            {l.map((e, i) => (
              <li key={i} className={`diary-entry cat-${e.cat}`}>
                <time>{e.time ?? '–'}</time>
                <div>
                  <div className={`diary-title${e.warn ? ' warn-text' : ''}`}><span className="diary-cat">{CAT[e.cat]}</span>{e.title}</div>
                  {e.text && <div className="diary-text">{e.text}</div>}
                  {(e.detail || e.who) && <div className="muted small">{join([e.detail, e.who])}</div>}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    )
  }
  return (
    <>
      <div className="diary-nav">
        <button onClick={() => go(-1)} aria-label="Einen Tag zurück">‹ Zurück</button>
        <input type="date" value={day} max={today} aria-label="Tag wählen" onChange={(k) => { const v = k.target.value; if (v) setDay(v > today ? today : v) }} />
        <button onClick={() => go(1)} disabled={day >= today} aria-label="Einen Tag vor">Vor ›</button>
        {day !== today && <button className="link" onClick={() => setDay(today)}>Heute</button>}
      </div>
      <div className="diary-spread"
        onTouchStart={(k) => { const t = k.touches[0]; touch.current = { x: t.clientX, y: t.clientY } }}
        onTouchEnd={(k) => {
          const s = touch.current; touch.current = null; if (!s) return
          const t = k.changedTouches[0], dx = t.clientX - s.x, dy = t.clientY - s.y
          if (Math.abs(dx) > 60 && Math.abs(dx) > 1.5 * Math.abs(dy)) go(dx > 0 ? -1 : 1)
        }}>
        {page(prev, false)}{page(day, true)}
      </div>
      <p className="hint">Zum Blättern wischen oder die Pfeile nutzen. Uhrzeiten stehen dort, wo die App sie kennt.</p>
    </>
  )
}
