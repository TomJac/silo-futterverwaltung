import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Ctx } from '../App'
import { COMPARTMENTS, SIZE_CLASSES, noteSpotsText, stableTitle, type Batch, type BatchStable } from '../types'
import { kgText } from '../domain'
import { CLOSING_NOTE, batchReport, type BatchReport } from '../report'
import { spotLabel } from './LossSpot'
import { BatchPrices } from './BatchPrices'
import { ConfirmButton, Empty, NumberField, Sheet, fmtDate } from './ui'

const num = (n: number, d = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d })
export const compText = (c?: number[] | null) => (c?.length ? `Abteil ${[...c].sort().join(', ')}` : 'ganzer Stall')
const short = (d: string) => fmtDate(d).slice(0, 6)
/** Abweichung als Text: positiv = Tiere fehlen, negativ = zu viele */
export const diffText = (d: number) => (d > 0 ? `${num(d)} ${d === 1 ? 'Tier fehlt' : 'Tiere fehlen'}` : `${num(-d)} ${d === -1 ? 'Tier' : 'Tiere'} zu viel`)
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

/** Abteile 1–4 wählen; keins gewählt = ganzer Stall */
export function CompartmentPicker({ value, onChange }: { value: number[]; onChange: (v: number[]) => void }) {
  return (
    <div className="form-row">
      <span>Abteile</span>
      <div className="segmented comp-picker">
        {Array.from({ length: COMPARTMENTS }, (_, k) => k + 1).map((c) => (
          <button key={c} className={value.includes(c) ? 'active' : ''} aria-label={`Abteil ${c}`}
            onClick={() => onChange(value.includes(c) ? value.filter((x) => x !== c) : [...value, c].sort())}>{c}</button>
        ))}
      </div>
    </div>
  )
}

/** Liste der Durchgänge eines Stalls mit Kurzinfo; Antippen öffnet die Auswertung. */
export function BatchList({ ctx, stable, onEdit, exclude = [], title = 'Durchgänge' }: { ctx: Ctx; stable: BatchStable; onEdit: (b: Batch) => void; exclude?: string[]; title?: string }) {
  const { data } = ctx
  const [open, setOpen] = useState<Batch | null>(null)
  const [all, setAll] = useState(false)
  const batches = useMemo(() => data.batches.filter((b) => b.stable === stable && !exclude.includes(b.id)).sort((a, b) => b.start_date.localeCompare(a.start_date)), [data.batches, stable, exclude.join()])
  const reports = useMemo(() => new Map(batches.slice(0, all ? undefined : 3).map((b) => [b.id, batchReport(b, data)])), [batches, data, all])
  if (!batches.length) return null
  const shown = all ? batches : batches.slice(0, 3)
  return (
    <>
      <h3>{title}</h3>
      <ul className="list batch-list">
        {shown.map((b) => {
          const r = reports.get(b.id)!
          return (
            <li key={b.id}>
              <button className="row-btn row" onClick={() => ctx.go('batches', `batch:${b.id}`)} aria-label={`Auswertung Durchgang ${fmtDate(b.start_date)}`}>
                <div>
                  <div className="row-title">Einstallung {fmtDate(b.start_date)} <span className={`badge ${r.running ? 'plan' : ''}`}>{!r.running ? 'abgeschlossen' : r.dayCount > ctx.data.growth.duration_days ? `Restferkel · Tag ${r.dayCount}` : `läuft · Tag ${r.dayCount}`}</span></div>
                  <div className="muted small">{compText(b.compartments)} · {num(r.stock.alive)} von {num(b.animal_count)} im Stall · {kgText(r.feed.kg)} Futter · {num(r.stock.lost)} Verluste{r.stock.diff ? <span className="warn-text"> · Abweichung {diffText(r.stock.diff)}</span> : null}</div>
                </div>
                <span className="link small">Auswertung</span>
              </button>
            </li>
          )
        })}
      </ul>
      {batches.length > 3 && <button className="link small" onClick={() => setAll(!all)}>{all ? 'Weniger zeigen' : `Alle ${batches.length} zeigen`}</button>}
      {open && <BatchReportSheet ctx={ctx} batch={open} onClose={() => setOpen(null)} onEdit={() => { onEdit(open); setOpen(null) }} />}
    </>
  )
}

export function BatchReportSheet({ ctx, batch, onClose, onEdit }: { ctx: Ctx; batch: Batch; onClose: () => void; onEdit?: () => void }) {
  const r: BatchReport = useMemo(() => batchReport(batch, ctx.data), [batch, ctx.data])
  const [closing, setClosing] = useState(false)
  if (closing) return <CloseBatchSheet ctx={ctx} batch={batch} report={r} onClose={() => setClosing(false)} />
  return (
    <Sheet title={`Durchgang ${fmtDate(batch.start_date)}`} onClose={onClose} footer={
      <div className="actions" style={{ width: '100%' }}>
        {onEdit && <button onClick={onEdit}>Bearbeiten</button>}
        {!r.closing && <button onClick={() => setClosing(true)}>Durchgang beenden</button>}
        <button className="primary" onClick={() => window.print()}>Drucken</button>
      </div>}>
      <BatchReportBody ctx={ctx} batch={batch} r={r} />
    </Sheet>
  )
}

export type ReportSection = 'all' | 'overview' | 'animals' | 'feed' | 'result' | 'losses' | 'health'
/** Inhalt der Auswertung eines Durchgangs, ganz (all) oder nur ein Abschnitt */
export function BatchReportBody({ ctx, batch, r, section = 'all', hideKpis }: { ctx: Ctx; batch: Batch; r: BatchReport; section?: ReportSection; hideKpis?: boolean }) {
  const [showBookings, setShowBookings] = useState(false)
  const s = r.stock
  const g = ctx.data.growth
  const diff = r.feed.expectedKg > 0 ? (r.feed.kg / r.feed.expectedKg - 1) * 100 : null
  const show = (x: ReportSection) => section === 'all' || section === x
  return (
    <div className="batch-report">
        {show('overview') && <>
        <p className="muted">{stableTitle(batch.stable)} · {compText(batch.compartments)} · {r.running ? (r.dayCount > g.duration_days ? `Restferkel, Haltungstag ${r.dayCount}` : `läuft, Haltungstag ${r.dayCount} von ${g.duration_days}`) : `abgeschlossen ${r.endDate ? fmtDate(new Date(r.endDate)) : ''} nach ${r.dayCount} Tagen`}</p>
        {!hideKpis && <div className="kpis">
          <div><div className="muted small">Im Stall</div><div className="kpi-value">{num(s.alive)}</div><div className="small">von {num(s.stocked + s.movedIn)}</div></div>
          <div><div className="muted small">Verluste</div><div className="kpi-value">{num(s.lost)}</div><div className="small">{num(s.lossRate * 100, 1)} %</div></div>
          <div><div className="muted small">Futter</div><div className="kpi-value">{kgText(r.feed.kg)}</div><div className="small">{num(r.feed.perAnimalKg, 1)} kg/Tier</div></div>
        </div>}

        </>}
        {show('animals') && <>
        <h3>Tiere</h3>
        <dl>
          <dt>Eingestallt</dt><dd>{fmtDate(batch.start_date)} · {num(batch.animal_count)} Tiere{batch.start_weight_kg ? ` · gesamt ${num(batch.start_weight_kg * batch.animal_count)} kg (Ø ${num(batch.start_weight_kg, 1)} kg)` : ''}</dd>
          <dt>Lieferant</dt><dd>{batch.supplier || '–'}</dd>
          <dt>Abteile</dt><dd>{compText(batch.compartments)}</dd>
          {s.movedIn > 0 && <><dt>Hereingestallt</dt><dd>{num(s.movedIn)} Tiere</dd></>}
          <dt>Verkauft</dt><dd>{num(s.sold)} Tiere{s.soldWeightKg > 0 ? ` · ${kgText(s.soldWeightKg)}` : ''}{r.soldAvgKg ? ` · Ø ${num(r.soldAvgKg, 1)} kg` : ''}</dd>
          {s.movedOut > 0 && <><dt>Umgestallt</dt><dd>{r.movedOut.map((e) => `${num(e.count)} nach ${stableTitle(e.to_stable ?? '')} (${short(e.event_date)})`).join(', ')}</dd></>}
          <dt>Verluste</dt><dd>{num(s.lost)} ({num(s.lossRate * 100, 1)} %){r.lossBySize.length > 0 && ` · ${r.lossBySize.map((x) => `${x.size ? SIZE_CLASSES.find((c) => c.id === x.size)?.title : 'ohne Größe'} ${x.count}`).join(', ')}`}</dd>
          {r.lossByCompartment.length > 0 && <><dt>Verluste je Ort</dt><dd>{r.lossByCompartment.map((x) => `${x.label}: ${x.count}`).join(' · ')}</dd></>}
          {r.closing && <>
            <dt>Beendet</dt><dd>{fmtDate(r.closing.event_date)}{r.closingSales.length ? ` · ${num(r.closingSales.reduce((a, e) => a + e.count, 0))} Tiere ausgestallt` : ''}{r.closing.note ? ` · ${r.closing.note}` : ''}</dd>
            <dt>Abweichung</dt><dd>
              <strong className={r.closing.count ? 'warn-text' : ''}>{r.closing.count ? diffText(r.closing.count) : 'keine'}</strong>
              {r.closing.count ? <span className="muted small"> ({num(Math.abs(r.closing.count) / Math.max(1, s.stocked + s.movedIn) * 100, 1)} % der Tiere)</span> : null}
              <div><ConfirmButton className="link danger-text small" label="Abschluss aufheben" onConfirm={async () => {
                for (const e of r.closingSales) await ctx.api.deleteEvent(e.id)
                await ctx.api.deleteEvent(r.closing!.id); await ctx.reload()
              }} /></div>
            </dd>
          </>}
        </dl>
        {r.sales.length > 0 && (
          <ul className="list compact-list">
            {r.sales.map((e) => <li key={e.id} className="row"><div><div className="row-title">Verkauf {fmtDate(e.event_date)}</div><div className="muted small">{[e.partner, e.weight_kg ? `${kgText(e.weight_kg)} · Ø ${num(e.weight_kg / e.count, 1)} kg` : ''].filter(Boolean).join(' · ')}</div></div><strong>{num(e.count)}</strong></li>)}
          </ul>
        )}

        </>}
        {show('feed') && <>
        <h3>Futter</h3>
        <dl>
          <dt>Gebucht</dt><dd>{kgText(r.feed.kg)}{r.feed.partialFrom && <span className="warn-text small"> · Fütterung erst ab {fmtDate(new Date(r.feed.partialFrom))} erfasst</span>}{r.feed.sharedKg > 0 && <span className="muted small"> · davon {kgText(r.feed.sharedKg)} anteilig aus gemeinsamer Fütterung</span>}</dd>
          <dt>Je Tier</dt><dd>{num(r.feed.perAnimalKg, 1)} kg · {num(r.feed.perAnimalDayKg * 1000)} g je Tier und Tag</dd>
          <dt>Soll laut Kurve</dt><dd>{kgText(r.feed.expectedKg)}{diff != null && <span className={Math.abs(diff) > 10 ? 'warn-text' : ''}> ({diff >= 0 ? '+' : ''}{num(diff)} %)</span>}</dd>
          {r.feed.bySilo.map((x) => <FragmentRow key={x.siloId} k={x.name} v={kgText(x.kg)} />)}
          {r.feed.additives.map((a) => <FragmentRow key={a.name + a.unit} k={`Zusatz: ${a.name}`} v={`${num(a.amount, 1)} ${a.unit}`} />)}
        </dl>
        {r.feed.weeks.some((w) => w.ist > 0 || w.soll > 0) && (
          <div className="chart">
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={r.feed.weeks.map((w) => ({ label: `W${w.week}`, Ist: Math.round(w.ist), Soll: Math.round(w.soll) }))} margin={{ left: 0, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="label" fontSize={12} />
                <YAxis fontSize={12} width={44} tickFormatter={(v) => (v >= 1000 ? `${num(v / 1000, 1)} t` : String(v))} />
                <Tooltip formatter={(v) => kgText(Number(v))} />
                <Legend />
                <Bar dataKey="Ist" fill="var(--green)" isAnimationActive={false} />
                <Bar dataKey="Soll" fill="#c9c3b3" isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
        <p className="hint">Steht mehr als ein Durchgang im Stall, wird jede Förderung nach Tierzahl und Futteraufnahme laut Kurve auf die Durchgänge gebucht.</p>
        <button className="link small" onClick={() => setShowBookings(!showBookings)}>{showBookings ? 'Buchungen ausblenden' : `Alle ${r.feed.bookings.length} Futterbuchungen zeigen`}</button>
        {showBookings && (
          <ul className="list compact-list">
            {[...r.feed.bookings].reverse().map((b, k) => (
              <li key={k} className="row"><div><div className="row-title">{fmtDate(new Date(b.at), true)}</div><div className="muted small">{b.shared ? `${num(b.share * 100)} % von ${kgText(b.kg / b.share)}` : 'ganz'}{b.mix.plan_step ? ` · ${b.mix.plan_step}` : ''}</div></div><strong>{kgText(b.kg)}</strong></li>
            ))}
          </ul>
        )}

        </>}
        {show('overview') && <>
        <h3>Leistung</h3>
        <dl>
          {r.weightNowKg != null && <><dt>Gewicht heute</dt><dd>ca. {num(r.weightNowKg, 1)} kg/Tier (Kurve)</dd></>}
          {r.soldAvgKg != null && <><dt>Verkaufsgewicht</dt><dd>Ø {num(r.soldAvgKg, 1)} kg</dd></>}
          <dt>Tageszunahme</dt><dd>{r.dailyGainG != null ? `${num(r.dailyGainG)} g (aus Verkäufen)` : '– (noch keine Verkäufe mit Gewicht)'}</dd>
          <dt>Futterverwertung</dt><dd>{r.fcr ? `1 : ${num(r.fcr.value, 2)}${r.fcr.estimated ? ' (teilweise geschätzt)' : ''}` : '–'}</dd>
        </dl>

        </>}
        {show('result') && ctx.seePrices && <BatchPrices ctx={ctx} r={r} />}

        {show('losses') && <>
        <h3>Verluste</h3>
        {r.losses.length === 0 ? <Empty>Keine Verluste.</Empty> : (
          <ul className="list compact-list">
            {[...r.losses].reverse().map((e) => <li key={e.id} className="row"><div><div className="row-title">{spotLabel(e) || 'Ohne Ortsangabe'}</div><div className="muted small">{[fmtDate(e.event_date), e.size_class ? SIZE_CLASSES.find((c) => c.id === e.size_class)?.title : '', e.weight_kg ? `${num(e.weight_kg, 1)} kg` : '', e.note, e.created_by].filter(Boolean).join(' · ')}</div></div><strong className="warn-text">−{num(e.count)}</strong></li>)}
          </ul>
        )}

        </>}
        {show('health') && <>
        <h3>Behandlungen und Tierarzt</h3>
        {r.treatments.length === 0 ? <Empty>Keine Einträge.</Empty> : (
          <ul className="list compact-list">
            {r.treatments.map((j) => <li key={j.id} className="row"><div><div className="muted small">{fmtDate(j.entry_date)} · {j.category}{noteSpotsText(j) ? ` · ${noteSpotsText(j)}` : ''} · {j.created_by}</div><div>{j.text}</div></div></li>)}
          </ul>
        )}
        <p className="hint">{r.notes} Notizen im Zeitraum{batch.compartments?.length ? ' für diese Abteile' : ''}.</p>
        </>}
    </div>
  )
}

/** Durchgang beenden: restliche Tiere ausstallen, nicht aufgehende Tierbilanz als Abweichung festhalten. */
export function CloseBatchSheet({ ctx, batch, report, onClose }: { ctx: Ctx; batch: Batch; report: BatchReport; onClose: () => void }) {
  const { api, reload } = ctx
  const s = report.stock
  const booked = s.stocked + s.movedIn - s.sold - s.lost - s.movedOut
  const [count, setCount] = useState<number | null>(Math.max(0, booked))
  const [date, setDate] = useState(today())
  const [weight, setWeight] = useState<number | null>(null)
  const [partner, setPartner] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const out = Math.max(0, Math.round(count ?? 0))
  const diff = booked - out
  const ok = count != null && count >= 0 && !!date && date >= batch.start_date
  const pct = (d: number) => num(Math.abs(d) / Math.max(1, s.stocked + s.movedIn) * 100, 1)
  const save = async () => {
    setBusy(true)
    try {
      if (out > 0) await api.addEvent({ stable: batch.stable, event_date: date, kind: 'verkauf', count: out, weight_kg: weight, to_stable: null, size_class: null,
        batch_id: batch.id, partner: partner.trim() || null, note: CLOSING_NOTE, created_by: api.userName })
      await api.addEvent({ stable: batch.stable, event_date: date, kind: 'abschluss', count: diff, weight_kg: null, to_stable: null, size_class: null,
        batch_id: batch.id, partner: null, note: note.trim() || null, created_by: api.userName })
      await reload(); onClose()
    } finally { setBusy(false) }
  }
  return (
    <Sheet title="Durchgang beenden" onClose={onClose} footer={
      <button className="primary wide" disabled={!ok || busy} onClick={save}>{out > 0 ? `${num(out)} Tiere ausstallen und beenden` : 'Durchgang beenden'}</button>}>
      <p className="hint">Alle Tiere, die laut Buchungen noch im Stall stehen, werden ausgestallt. Was zwischen Einstallung, Verkäufen und Verlusten nicht aufgeht, wird als Abweichung festgehalten. Ist der Stall danach leer, wird das Futter in der Fütterung auf null gesetzt.</p>
      <h3>Tierbilanz laut Buchungen</h3>
      <dl>
        <dt>Eingestallt</dt><dd>+ {num(s.stocked)}</dd>
        {s.movedIn > 0 && <><dt>Hereingestallt</dt><dd>+ {num(s.movedIn)}</dd></>}
        <dt>Verkauft</dt><dd>− {num(s.sold)}</dd>
        <dt>Verluste</dt><dd>− {num(s.lost)}</dd>
        {s.movedOut > 0 && <><dt>Umgestallt</dt><dd>− {num(s.movedOut)}</dd></>}
        <dt>Noch im Stall</dt><dd className={booked < 0 ? 'warn-text' : ''}><strong>{num(booked)}</strong></dd>
      </dl>
      {booked < 0 && <p className="hint warn-text">Es wurden schon mehr Tiere verbucht als eingestallt.</p>}
      <label>Ausstalldatum<input type="date" value={date} min={batch.start_date} onChange={(e) => setDate(e.target.value)} /></label>
      <NumberField label="Tatsächlich ausgestallt" unit="Tiere" value={count} onChange={setCount} />
      {out > 0 && <>
        <NumberField label="Gesamtgewicht (optional)" value={weight} onChange={setWeight} />
        {weight ? <p className="hint">Ø {num(weight / out, 1)} kg pro Tier</p> : null}
        <label>Abnehmer <span className="muted small">(optional)</span><input value={partner} onChange={(e) => setPartner(e.target.value)} /></label>
      </>}
      <h3>Abweichung</h3>
      <p className={diff ? 'warn-text' : ''}>{diff === 0 ? 'Keine Abweichung, die Tierzahl geht auf.'
        : diff > 0 ? `${diffText(diff)}: eingestallt, aber weder verkauft noch als Verlust erfasst (${pct(diff)} %).`
        : `${diffText(diff)}: mehr Tiere ausgestallt bzw. verbucht als eingestallt (${pct(diff)} %).`}</p>
      <label>Notiz zur Abweichung <span className="muted small">(optional)</span><input value={note} onChange={(e) => setNote(e.target.value)} placeholder="z. B. Zählfehler bei Einstallung" /></label>
    </Sheet>
  )
}

function FragmentRow({ k, v }: { k: string; v: string }) { return <><dt>{k}</dt><dd>{v}</dd></> }
