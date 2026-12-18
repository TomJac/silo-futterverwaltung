import { useMemo, useState } from 'react'
import type { Ctx } from '../App'
import type { ManureEntry } from '../types'
import { MANURE_STORES, manureLevels, mSort, spreadByYear, storeById, storeName, type StoreLevel } from '../manure'
import { enToday } from '../energy'
import { ConfirmButton, NumberField, Sheet, fmtDate } from './ui'

type Kind = ManureEntry['kind']
const KIND_TITLE: Record<Kind, string> = { level: 'Füllstand', pump: 'Umpumpen', spread: 'Ausbringung' }
const WARN = 85
const n = (v: number, m = 0) => Number(v).toLocaleString('de-DE', { maximumFractionDigits: m })
const day = (s: string) => fmtDate(`${s}T12:00:00`)

function Gauge({ L }: { L: StoreLevel }) {
  const p = L.pct == null ? 0 : Math.max(0, Math.min(100, L.pct))
  return (
    <div className={`tank manure ${L.pct == null ? '' : p >= WARN ? 'low' : p >= 70 ? 'mid' : ''}`} aria-label={`Füllstand ${L.store.name}`}>
      <div className="fill" style={{ height: `${p}%` }} /><span>{L.pct == null ? '–' : `${n(p)} %`}</span>
    </div>
  )
}

function StoreCard({ L, onClick }: { L: StoreLevel; onClick: () => void }) {
  return (
    <button type="button" className="manure-store" onClick={onClick} title="Füllstand eintragen">
      <Gauge L={L} />
      <div>
        <div className="row-title">{L.store.name}</div>
        <div className="muted small">{n(L.store.capacity_m3)} m³</div>
        {L.m3 != null ? <>
          <div><strong>ca. {n(L.m3)} m³</strong> · frei {n(Math.max(0, L.free ?? 0))} m³</div>
          <div className="muted small">gemessen {day(L.measured!.date)}{L.inSince || L.outSince ? ` · seitdem ${[L.inSince ? `+${n(L.inSince)}` : '', L.outSince ? `−${n(L.outSince)}` : ''].filter(Boolean).join(' / ')} m³` : ''}</div>
          {(L.pct ?? 0) >= WARN && <div className="warn-text small">fast voll</div>}
          {(L.m3 ?? 0) < 0 && <div className="warn-text small">rechnerisch unter 0: bitte neu messen</div>}
        </> : <div className="muted small">Noch nicht gemessen{L.inSince || L.outSince ? ` · bisher ${[L.inSince ? `+${n(L.inSince)}` : '', L.outSince ? `−${n(L.outSince)}` : ''].filter(Boolean).join(' / ')} m³` : ''}</div>}
        <div className="link small">Füllstand eintragen</div>
      </div>
    </button>
  )
}

/** Kurzinfo in der Übersicht, nur wenn ein Lager fast voll ist */
export function ManureMini({ ctx }: { ctx: Ctx }) {
  const full = Object.values(manureLevels(ctx.data.manure ?? [])).filter((L) => (L.pct ?? 0) >= WARN)
  if (!full.length) return null
  return (
    <section className="card" onClick={() => ctx.go('manure')} role="button">
      <div className="page-head small-head"><h2>Gülle</h2><span className="link small">Öffnen</span></div>
      <p className="warn-text">{full.map((L) => `${L.store.name}: ca. ${n(L.pct!)} %`).join(' · ')}</p>
    </section>
  )
}

export function ManurePage({ ctx }: { ctx: Ctx }) {
  const { data, api, reload } = ctx
  const l = data.manure ?? []
  const [form, setForm] = useState<{ kind: Kind; entry?: ManureEntry; store?: string } | null>(null)
  const [all, setAll] = useState(false)
  const [year, setYear] = useState(enToday().slice(0, 4))
  const levels = useMemo(() => manureLevels(l), [l])
  const years = [...new Set([enToday().slice(0, 4), ...l.filter((x) => x.kind === 'spread').map((x) => x.date.slice(0, 4))])].sort().reverse()
  const S = spreadByYear(l, year)
  const pumped = l.filter((x) => x.kind === 'pump' && x.date.startsWith(year)).reduce((a, x) => a + x.m3, 0)
  const list = [...l].sort(mSort).reverse()
  const total = MANURE_STORES.reduce((a, s) => a + s.capacity_m3, 0)
  const known = Object.values(levels).filter((L) => L.m3 != null)
  const sum = known.reduce((a, L) => a + Math.max(0, L.m3!), 0)
  const title = (x: ManureEntry) => x.kind === 'level' ? `Füllstand ${n(x.m3)} m³ · ${storeById(x.store)?.short ?? x.store}`
    : x.kind === 'pump' ? `${n(x.m3)} m³ umgepumpt · ${storeById(x.store)?.short ?? x.store} → ${storeById(x.to_store)?.short ?? x.to_store}`
      : `${n(x.m3)} m³ ausgebracht${x.field ? ` · ${x.field}` : ''}`
  const sub = (x: ManureEntry) => [day(x.date), KIND_TITLE[x.kind], x.kind === 'spread' ? `aus ${storeById(x.store)?.short ?? x.store}` : '',
    x.kind === 'spread' && x.area_ha ? `${n(x.area_ha, 2)} ha · ${n(x.m3 / x.area_ha, 1)} m³/ha` : '', x.created_by, x.note].filter(Boolean).join(' · ')
  return (
    <>
      <div className="page-head">
        <h1>Gülle</h1>
        <div className="actions">
          <button onClick={() => setForm({ kind: 'level' })}>+ Füllstand</button>
          <button onClick={() => setForm({ kind: 'pump' })}>+ Umpumpen</button>
          <button className="primary" onClick={() => setForm({ kind: 'spread' })}>+ Ausbringung</button>
        </div>
      </div>
      <section className="card">
        <h2>Lager</h2>
        <p className="muted small">Gesamt {n(total)} m³{known.length ? ` · gemessene Lager zurzeit ca. ${n(sum)} m³` : ''}. Der Füllstand ergibt sich aus der letzten Messung plus Umpumpen und Ausbringung danach. Was die Tiere nachliefern, zeigt erst die nächste Messung.</p>
        <div className="manure-grid">
          {MANURE_STORES.map((s) => <StoreCard key={s.id} L={levels[s.id]} onClick={() => setForm({ kind: 'level', store: s.id })} />)}
        </div>
      </section>
      <div className="grid">
        <section className="card">
          <div className="page-head small-head">
            <h2>Ausbringung {year}</h2>
            {years.length > 1 && <select value={year} onChange={(e) => setYear(e.target.value)} aria-label="Jahr">{years.map((y) => <option key={y}>{y}</option>)}</select>}
          </div>
          {S.count ? <>
            <p><strong>{n(S.total)} m³</strong> in {S.count} {S.count === 1 ? 'Fahrt' : 'Einträgen'}{pumped ? ` · umgepumpt ${n(pumped)} m³` : ''}</p>
            <table className="calc">
              <thead><tr><th>Fläche</th><th className="num">m³</th><th className="num">ha</th><th className="num">m³/ha</th></tr></thead>
              <tbody>{S.fields.map(([k, f]) => <tr key={k}><td>{k}</td><td className="num">{n(f.m3)}</td><td className="num">{f.ha ? n(f.ha, 2) : '–'}</td><td className="num">{f.ha ? n(f.m3 / f.ha, 1) : '–'}</td></tr>)}</tbody>
            </table>
          </> : <p className="muted">Keine Ausbringung in {year}.{pumped ? ` Umgepumpt: ${n(pumped)} m³.` : ''}</p>}
        </section>
        <section className="card">
          <h2>Verlauf</h2>
          {list.length ? (
            <ul className="list">
              {(all ? list : list.slice(0, 10)).map((x) => (
                <li key={x.id} className="row">
                  <div><div className="row-title">{title(x)}</div><div className="muted small">{sub(x)}</div></div>
                  <div className="row-end">
                    <button className="link small" onClick={() => setForm({ kind: x.kind, entry: x })}>Bearbeiten</button>
                    <ConfirmButton className="link danger-text small" label="Löschen" onConfirm={async () => { await api.deleteManure(x.id); await reload() }} />
                  </div>
                </li>
              ))}
            </ul>
          ) : <p className="muted">Noch keine Einträge. Am besten zuerst für jedes Lager den Füllstand eintragen.</p>}
          {list.length > 10 && <button className="link small more-btn" onClick={() => setAll(!all)}>{all ? 'Weniger zeigen' : `Alle ${list.length} zeigen`}</button>}
        </section>
      </div>
      {form && <ManureForm ctx={ctx} kind={form.kind} entry={form.entry} initialStore={form.store} onClose={() => setForm(null)} />}
    </>
  )
}

function StoreSelect({ label, value, onChange, exclude }: { label: string; value: string; onChange: (v: string) => void; exclude?: string }) {
  return (
    <label>{label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {MANURE_STORES.filter((s) => s.id !== exclude).map((s) => <option key={s.id} value={s.id}>{s.name} ({n(s.capacity_m3)} m³)</option>)}
      </select>
    </label>
  )
}

function ManureForm({ ctx, kind: k, entry: x, initialStore, onClose }: { ctx: Ctx; kind: Kind; entry?: ManureEntry; initialStore?: string; onClose: () => void }) {
  const { api, reload, data } = ctx
  const [date, setDate] = useState(x?.date ?? enToday())
  const [store, setStore] = useState(x?.store ?? initialStore ?? (k === 'pump' ? 'neu12' : 'behaelter'))
  const [to, setTo] = useState(x?.to_store ?? 'behaelter')
  const [m3, setM3] = useState<number | null>(x?.m3 ?? null)
  const [field, setField] = useState(x?.field ?? '')
  const [ha, setHa] = useState<number | null>(x?.area_ha ?? null)
  const [note, setNote] = useState(x?.note ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const L = manureLevels(data.manure ?? [], date, x?.id)
  const src = L[store], dst = L[to]
  const cap = storeById(store)?.capacity_m3 ?? 0
  const fields = [...new Set((data.manure ?? []).filter((i) => i.kind === 'spread' && i.field).map((i) => i.field!.trim()))].sort()
  const ok = !!date && m3 != null && (m3 > 0 || (k === 'level' && m3 === 0))
  const valid = ok && !(k === 'pump' && store === to) && !(k === 'level' && (m3 ?? 0) > cap)
  const save = async () => {
    setBusy(true); setErr(null)
    try {
      await api.saveManure({
        ...(x ?? {}), id: x?.id, kind: k, date, store, to_store: k === 'pump' ? to : null, m3: m3 ?? 0,
        field: k === 'spread' ? field.trim() || null : null, area_ha: k === 'spread' ? ha : null, note: note.trim() || null,
        created_by: x?.created_by ?? api.userName, ...(x ? { edited_by: api.userName, edited_at: new Date().toISOString() } : {}),
      })
      await reload(); onClose()
    } catch (a) { setErr(String((a as Error).message ?? a)); setBusy(false) }
  }
  const lvl = (S: StoreLevel | undefined) => S?.m3 != null ? `ca. ${n(S.m3)} m³ von ${n(S.store.capacity_m3)} m³` : 'noch nicht gemessen'
  return (
    <Sheet title={(x ? '' : 'Neu: ') + KIND_TITLE[k]} onClose={onClose}>
      <label>Datum<input type="date" value={date} max={enToday()} onChange={(e) => setDate(e.target.value)} /></label>
      <StoreSelect label={k === 'level' ? 'Lager' : k === 'pump' ? 'Von' : 'Aus Lager'} value={store} onChange={(v) => { setStore(v); if (v === to) setTo(MANURE_STORES.find((s) => s.id !== v)!.id) }} />
      {k !== 'level' && <p className="hint">{storeName(store)}: {lvl(src)}</p>}
      {k === 'pump' && <StoreSelect label="Nach" value={to} onChange={setTo} exclude={store} />}
      {k === 'pump' && <p className="hint">{storeName(to)}: {lvl(dst)}{dst?.free != null ? ` · frei ca. ${n(Math.max(0, dst.free))} m³` : ''}</p>}
      {k === 'level' && <p className="hint">Bisher: {lvl(L[store])}</p>}
      <NumberField label={k === 'level' ? 'Füllstand' : 'Menge'} unit="m³" value={m3} onChange={setM3} />
      {k === 'level' && m3 != null && cap > 0 && <p className={m3 > cap ? 'warn-text' : 'hint'}>{m3 > cap ? `Mehr als das Lager fasst (${n(cap)} m³).` : `${n(m3 / cap * 100)} % von ${n(cap)} m³`}</p>}
      {k === 'pump' && m3 != null && dst?.free != null && m3 > dst.free && <p className="warn-text">Das Ziel ist rechnerisch zu voll: frei sind nur ca. {n(Math.max(0, dst.free))} m³.</p>}
      {k !== 'level' && m3 != null && src?.m3 != null && m3 > src.m3 && <p className="warn-text">Mehr als rechnerisch im Lager ist (ca. {n(src.m3)} m³).</p>}
      {k === 'spread' && <>
        <label>Fläche / Schlag<input value={field} onChange={(e) => setField(e.target.value)} list="manure-fields" placeholder="z. B. Acker am Wald" /></label>
        <datalist id="manure-fields">{fields.map((f) => <option key={f} value={f} />)}</datalist>
        <NumberField label="Größe (optional)" unit="ha" value={ha} onChange={setHa} />
        {(ha ?? 0) > 0 && (m3 ?? 0) > 0 && <p className="hint">{n(m3! / ha!, 1)} m³/ha</p>}
      </>}
      {k === 'pump' && store === to && <p className="warn-text">Von und Nach dürfen nicht gleich sein.</p>}
      <label>Notiz (optional)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder={k === 'spread' ? 'z. B. Schleppschuh, Lohnunternehmer' : ''} /></label>
      {err && <p className="notice">{err}</p>}
      <button className="primary wide" disabled={!valid || busy} onClick={save}>{busy ? 'Speichert …' : 'Speichern'}</button>
    </Sheet>
  )
}
