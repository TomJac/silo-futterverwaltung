import { useState } from 'react'
import type { Ctx } from '../App'
import { STABLES, type AnimalEvent, type Stable } from '../types'
import { activeBatch, batchStock, kgText, weightFor } from '../domain'
import { ConfirmButton, Empty, NumberField, Sheet, fmtDate } from './ui'

const num = (n: number, d = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d })

export default function Animals({ ctx }: { ctx: Ctx }) {
  const { data, api, reload } = ctx
  const [form, setForm] = useState<{ kind: 'verkauf' | 'verlust' | 'einstallung'; stable: Stable } | null>(null)
  const events = [...data.events].sort((a, b) => b.event_date.localeCompare(a.event_date))

  return (
    <>
      <div className="page-head">
        <h1>Ferkelbestand</h1>
        <div className="actions">
          <button onClick={() => setForm({ kind: 'verlust', stable: 'alt' })}>+ Verlust</button>
          <button onClick={() => setForm({ kind: 'verkauf', stable: 'alt' })}>+ Verkauf</button>
          <button className="primary" onClick={() => setForm({ kind: 'einstallung', stable: 'alt' })}>+ Einstallung</button>
        </div>
      </div>
      <div className="grid">
        {STABLES.map((st) => {
          const b = activeBatch(st.id, data.batches, Date.now(), data.growth)
          const batch = b && !b.projected ? [...data.batches].filter((x) => x.stable === st.id).sort((x, y) => y.start_date.localeCompare(x.start_date))[0] : null
          const s = batch ? batchStock(st.id, batch, data, data.growth) : null
          const w = b && !b.empty ? weightFor(data.growth, b.dayInBatch, b.startWeight) : null
          return (
            <section key={st.id} className="card">
              <h2>{st.title}</h2>
              {!batch || !s ? <p className="muted">Kein aktueller Durchgang eingetragen.</p> : (
                <>
                  <div className="kpis">
                    <div><div className="muted small">Im Stall</div><div className="kpi-value">{num(s.alive)}</div></div>
                    <div><div className="muted small">Verluste</div><div className="kpi-value">{num(s.lost)}</div><div className="small">{num(s.lossRate * 100, 1)} %</div></div>
                    <div><div className="muted small">Verkauft</div><div className="kpi-value">{num(s.sold)}</div>{s.sold > 0 && s.soldWeightKg > 0 && <div className="small">Ø {num(s.soldWeightKg / s.sold, 1)} kg</div>}</div>
                  </div>
                  <dl>
                    <dt>Eingestallt</dt><dd>{fmtDate(batch.start_date)} · {num(batch.animal_count)} Tiere{batch.start_weight_kg ? ` · ${num(batch.start_weight_kg, 1)} kg` : ''}</dd>
                    <dt>Lieferant</dt><dd>{batch.supplier || '–'}</dd>
                    {b && !b.empty && <><dt>Haltungstag</dt><dd>{b.dayInBatch + 1} von {data.growth.duration_days}</dd></>}
                    {w != null && s.alive > 0 && <><dt>Gewicht aktuell</dt><dd>ca. {num(w, 1)} kg/Tier · {kgText(w * s.alive)} gesamt</dd></>}
                    <dt>Gefüttert</dt><dd>{kgText(s.fedKg)}{s.fcr ? ` · Futterverwertung 1 : ${num(s.fcr, 2)}` : ''}</dd>
                  </dl>
                </>
              )}
              <div className="quick">
                <button className="chip" onClick={() => setForm({ kind: 'verlust', stable: st.id })}>+ Verlust</button>
                <button className="chip" onClick={() => setForm({ kind: 'verkauf', stable: st.id })}>+ Verkauf</button>
              </div>
            </section>
          )
        })}
      </div>
      <section className="card">
        <h2>Abgänge</h2>
        {events.length === 0 ? <Empty>Noch keine Verkäufe oder Verluste erfasst.</Empty> : (
          <ul className="list">
            {events.map((e) => (
              <li key={e.id} className="row">
                <div>
                  <div className="row-title">{e.kind === 'verkauf' ? 'Verkauf' : 'Verlust'} · {STABLES.find((s) => s.id === e.stable)!.title}</div>
                  <div className="muted small">
                    {fmtDate(e.event_date)}
                    {e.kind === 'verkauf' && e.weight_kg ? ` · ${kgText(e.weight_kg)} (Ø ${num(e.weight_kg / e.count, 1)} kg)` : ''}
                    {e.partner ? ` · ${e.partner}` : ''}{e.note ? ` · ${e.note}` : ''} · {e.created_by}
                  </div>
                </div>
                <div className="row-end">
                  <strong className={e.kind === 'verlust' ? 'warn-text' : ''}>−{num(e.count)}</strong>
                  <ConfirmButton className="link danger-text small" label="Löschen" onConfirm={async () => { await api.deleteEvent(e.id); reload() }} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      {form && form.kind !== 'einstallung' && <EventForm ctx={ctx} kind={form.kind} stable={form.stable} onClose={() => setForm(null)} />}
      {form?.kind === 'einstallung' && <BatchForm ctx={ctx} onClose={() => setForm(null)} />}
    </>
  )
}

function EventForm({ ctx, kind, stable: initial, onClose }: { ctx: Ctx; kind: 'verkauf' | 'verlust'; stable: Stable; onClose: () => void }) {
  const { api, reload, data } = ctx
  const [stable, setStable] = useState<Stable>(initial)
  const [date, setDate] = useState(localDate())
  const [count, setCount] = useState<number | null>(kind === 'verlust' ? 1 : null)
  const [weight, setWeight] = useState<number | null>(null)
  const [weightMode, setWeightMode] = useState<'gesamt' | 'tier'>('gesamt')
  const [partner, setPartner] = useState(kind === 'verkauf' ? lastPartner(data.events) : '')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const total = weight == null ? null : weightMode === 'gesamt' ? weight : weight * (count ?? 0)
  const save = async () => {
    setBusy(true)
    await api.addEvent({ stable, event_date: date, kind, count: Math.round(count!), weight_kg: kind === 'verkauf' ? total : null,
      partner: partner.trim() || null, note: note.trim() || null, created_by: api.userName })
    await reload(); onClose()
  }
  return (
    <Sheet title={kind === 'verkauf' ? 'Verkauf erfassen' : 'Verlust erfassen'} onClose={onClose}
      footer={<button className="primary wide" disabled={!count || count <= 0 || busy} onClick={save}>Speichern</button>}>
      <StablePicker value={stable} onChange={setStable} />
      <label>Datum<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <NumberField label="Anzahl" unit="Tiere" value={count} onChange={setCount} />
      {kind === 'verkauf' ? <>
        <div className="form-row">
          <span>Gewicht</span>
          <div className="segmented">
            <button className={weightMode === 'gesamt' ? 'active' : ''} onClick={() => setWeightMode('gesamt')}>gesamt</button>
            <button className={weightMode === 'tier' ? 'active' : ''} onClick={() => setWeightMode('tier')}>pro Tier</button>
          </div>
        </div>
        <NumberField label={weightMode === 'gesamt' ? 'Gesamtgewicht' : 'Ø Gewicht pro Tier'} value={weight} onChange={setWeight} />
        {total != null && count ? <p className="hint">{kgText(total)} gesamt · Ø {num(total / count, 1)} kg pro Tier</p> : null}
        <label>Abnehmer<input value={partner} onChange={(e) => setPartner(e.target.value)} /></label>
      </> : (
        <label>Ursache <span className="muted small">(optional)</span><input value={note} onChange={(e) => setNote(e.target.value)} list="loss-reasons" />
          <datalist id="loss-reasons">{['Durchfall', 'Atemwege', 'Kümmerer', 'Erdrückt', 'Unbekannt'].map((r) => <option key={r} value={r} />)}</datalist>
        </label>
      )}
      {kind === 'verkauf' && <label>Notiz<input value={note} onChange={(e) => setNote(e.target.value)} /></label>}
    </Sheet>
  )
}

function BatchForm({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const { api, reload, data } = ctx
  const last = [...data.batches].sort((a, b) => b.start_date.localeCompare(a.start_date))[0]
  const [stable, setStable] = useState<Stable>('alt')
  const [date, setDate] = useState(localDate())
  const [count, setCount] = useState<number | null>(last?.animal_count ?? 840)
  const [weight, setWeight] = useState<number | null>(7)
  const [supplier, setSupplier] = useState(last?.supplier ?? '')
  return (
    <Sheet title="Einstallung erfassen" onClose={onClose} footer={
      <button className="primary wide" disabled={!count || !date} onClick={async () => {
        await api.addBatch({ stable, start_date: date, animal_count: Math.round(count!), start_weight_kg: weight, supplier: supplier.trim() || null, note: null })
        await reload(); onClose()
      }}>Speichern</button>}>
      <StablePicker value={stable} onChange={setStable} />
      <label>Einstalldatum<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <NumberField label="Anzahl" unit="Tiere" value={count} onChange={setCount} />
      <NumberField label="Einstallgewicht" unit="kg" value={weight} onChange={setWeight} />
      <label>Lieferant der Ferkel<input value={supplier} onChange={(e) => setSupplier(e.target.value)} /></label>
    </Sheet>
  )
}

function StablePicker({ value, onChange }: { value: Stable; onChange: (s: Stable) => void }) {
  return (
    <div className="form-row">
      <span>Stall</span>
      <div className="segmented">{STABLES.map((s) => <button key={s.id} className={value === s.id ? 'active' : ''} onClick={() => onChange(s.id)}>{s.title}</button>)}</div>
    </div>
  )
}

const lastPartner = (events: AnimalEvent[]) => [...events].filter((e) => e.kind === 'verkauf' && e.partner).sort((a, b) => b.event_date.localeCompare(a.event_date))[0]?.partner ?? ''
const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
