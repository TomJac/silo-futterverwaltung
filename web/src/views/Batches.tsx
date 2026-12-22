import { useEffect, useMemo, useState } from 'react'
import type { Ctx } from '../App'
import { BATCH_STABLES, stableTitle, type Batch } from '../types'
import { batchReport, type BatchReport } from '../report'
import { batchResult } from '../prices'
import { kgText } from '../domain'
import { BatchReportBody, CloseBatchSheet, compText, diffText, type ReportSection } from './BatchReport'
import { BatchForm, EventForm, LossList, Movements } from './Animals'
import type { AnimalEvent } from '../types'
import { Empty, fmtDate } from './ui'
import { BatchImportSheet } from './BatchImport'

const num = (n: number, d = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d })
const eur = (n: number) => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'

type Row = { b: Batch; r: BatchReport; res: ReturnType<typeof batchResult> | null }

function status(r: BatchReport, duration: number) {
  if (!r.running) return { text: 'abgeschlossen', cls: 'done' }
  if (r.dayCount > duration) return { text: `Restferkel · Tag ${r.dayCount}`, cls: 'rest' }
  return { text: `läuft · Tag ${r.dayCount}`, cls: 'run' }
}

/** Eigener Menüpunkt: alle Durchgänge mit Kennzahlen, Vergleich und gegliederter Auswertung */
export default function Batches({ ctx }: { ctx: Ctx }) {
  const { data } = ctx
  const [stable, setStable] = useState<'all' | 'neu' | 'alt'>('all')
  const [importing, setImporting] = useState(false)
  const [sel, setSelRaw] = useState<string | null>(() => ctx.action?.startsWith('batch:') ? ctx.action.slice(6) : null)
  useEffect(() => { if (ctx.action?.startsWith('batch:')) ctx.clearAction() }, [])
  const setSel = (id: string | null) => { setSelRaw(id); window.scrollTo(0, 0) }
  const rows: Row[] = useMemo(() => [...data.batches].sort((a, b) => b.start_date.localeCompare(a.start_date)).map((b) => {
    const r = batchReport(b, data)
    return { b, r, res: ctx.seePrices ? batchResult(r, data) : null }
  }), [data, ctx.seePrices])
  const shown = rows.filter((x) => stable === 'all' || x.b.stable === stable)
  const cur = rows.find((x) => x.b.id === sel)
  if (cur) return <BatchDetail ctx={ctx} row={cur} onBack={() => setSel(null)} />
  const running = shown.filter((x) => x.r.running), done = shown.filter((x) => !x.r.running)
  return (
    <>
      <div className="page-head"><h1>Durchgänge</h1>{ctx.seePrices && <div className="actions"><button onClick={() => setImporting(true)}>Aus Excel importieren</button></div>}</div>
      {importing && <BatchImportSheet ctx={ctx} onClose={() => setImporting(false)} />}
      <div className="segmented batch-filter">
        <button className={stable === 'all' ? 'active' : ''} onClick={() => setStable('all')}>Alle</button>
        {BATCH_STABLES.map((s) => <button key={s.id} className={stable === s.id ? 'active' : ''} onClick={() => setStable(s.id)}>{s.title}</button>)}
      </div>
      {!shown.length && <Empty>Noch keine Durchgänge. Einstallungen trägst du im jeweiligen Stall ein.</Empty>}
      {running.length > 0 && <><h2 className="section-title">Laufend</h2><div className="batch-cards">{running.map((x) => <BatchCard key={x.b.id} ctx={ctx} row={x} onOpen={() => setSel(x.b.id)} />)}</div></>}
      {done.length > 0 && <><h2 className="section-title">Abgeschlossen</h2><div className="batch-cards">{done.map((x) => <BatchCard key={x.b.id} ctx={ctx} row={x} onOpen={() => setSel(x.b.id)} />)}</div></>}
      {shown.length > 1 && <Compare ctx={ctx} rows={shown} onOpen={(id) => setSel(id)} />}
    </>
  )
}

function BatchCard({ ctx, row: { b, r, res }, onOpen }: { ctx: Ctx; row: Row; onOpen: () => void }) {
  const st = status(r, ctx.data.growth.duration_days)
  const prog = r.running ? Math.min(1, r.dayCount / ctx.data.growth.duration_days) : 1
  return (
    <button className="card batch-card" onClick={onOpen} aria-label={`Durchgang ${stableTitle(b.stable)} ${fmtDate(b.start_date)} öffnen`}>
      <div className="bc-head">
        <div><div className="bc-title">{stableTitle(b.stable)}</div><div className="muted small">Einstallung {fmtDate(b.start_date)} · {compText(b.compartments)}</div></div>
        <span className={`bc-status ${st.cls}`}>{st.text}</span>
      </div>
      {r.running && <div className="bc-progress" aria-hidden><span style={{ width: `${prog * 100}%` }} /></div>}
      <div className="bc-kpis">
        <div><b>{num(r.stock.alive)}</b><span>{r.running ? 'im Stall' : 'Tiere'}<br />von {num(b.animal_count)}</span></div>
        <div><b className={r.stock.lossRate > 0.03 ? 'warn-text' : ''}>{num(r.stock.lossRate * 100, 1)} %</b><span>Verluste<br />{num(r.stock.lost)} Tiere</span></div>
        <div><b>{num(r.feed.perAnimalKg, 1)}</b><span>kg Futter<br />je Tier</span></div>
        <div><b>{r.fcr ? `1:${num(r.fcr.value, 2)}` : '–'}</b><span>Futter-<br />verwertung</span></div>
        {res && <div><b className={res.net < 0 ? 'danger-text' : ''}>{res.perSold != null ? eur(res.perSold) : '–'}</b><span>Ergebnis<br />je Ferkel{r.running ? ' (vorl.)' : ''}</span></div>}
      </div>
      {r.stock.diff ? <div className="warn-text small">Abweichung: {diffText(r.stock.diff)}</div> : null}
    </button>
  )
}

/** Vergleichstabelle aller Durchgänge */
function Compare({ ctx, rows, onOpen }: { ctx: Ctx; rows: Row[]; onOpen: (id: string) => void }) {
  return (
    <section className="card">
      <h2>Vergleich</h2>
      <div className="table-wrap">
        <table className="calc compare">
          <thead><tr><th>Durchgang</th><th className="num">Tage</th><th className="num">Tiere</th><th className="num">Verluste</th><th className="num">Futter/Tier</th><th className="num">FV</th><th className="num">Zunahme</th>{ctx.seePrices && <th className="num">Ergebnis/Ferkel</th>}</tr></thead>
          <tbody>
            {rows.map(({ b, r, res }) => (
              <tr key={b.id} className="clickable" onClick={() => onOpen(b.id)}>
                <td>{stableTitle(b.stable)}<div className="muted small">{fmtDate(b.start_date)}{r.running ? ' · läuft' : ''}</div></td>
                <td className="num">{r.dayCount}</td>
                <td className="num">{num(b.animal_count)}</td>
                <td className="num">{num(r.stock.lossRate * 100, 1)} %</td>
                <td className="num">{num(r.feed.perAnimalKg, 1)} kg</td>
                <td className="num">{r.fcr ? `1:${num(r.fcr.value, 2)}` : '–'}</td>
                <td className="num">{r.dailyGainG != null ? `${num(r.dailyGainG)} g` : '–'}</td>
                {ctx.seePrices && <td className={`num ${res && res.net < 0 ? 'danger-text' : ''}`}>{res?.perSold != null ? eur(res.perSold) : '–'}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">FV = Futterverwertung (kg Futter je kg Zuwachs). Zunahme aus Verkäufen mit Gewicht.</p>
    </section>
  )
}

function BatchDetail({ ctx, row: { b, r, res }, onBack }: { ctx: Ctx; row: Row; onBack: () => void }) {
  const [section, setSection] = useState<ReportSection | 'entries'>('overview')
  const [ev, setEv] = useState<{ kind: 'verkauf' | 'verlust'; event?: AnimalEvent } | null>(null)
  const [edit, setEdit] = useState(false)
  const [closing, setClosing] = useState(false)
  const st = status(r, ctx.data.growth.duration_days)
  const tabs: [ReportSection | 'entries', string][] = [['overview', 'Überblick'], ['entries', 'Einträge'], ['animals', 'Tiere'], ['feed', 'Futter'], ...(ctx.seePrices ? [['result', 'Ergebnis'] as [ReportSection, string]] : []), ['losses', 'Verluste'], ['health', 'Gesundheit']]
  return (
    <>
      <button className="link back-link" onClick={onBack}>‹ Alle Durchgänge</button>
      <div className="page-head">
        <div><h1>{stableTitle(b.stable)} · {fmtDate(b.start_date)}</h1><span className={`bc-status ${st.cls}`}>{st.text}</span></div>
        <div className="actions">
          <button onClick={() => setEdit(true)}>Bearbeiten</button>
          {!r.closing && <button onClick={() => setClosing(true)}>Durchgang beenden</button>}
          <button className="primary" onClick={() => { const prev = section; setSection('all'); setTimeout(() => { window.print(); setSection(prev) }, 100) }}>Drucken</button>
        </div>
      </div>
      <div className="detail-kpis">
        <div><span>Tiere</span><b>{num(r.stock.alive)}</b><small>von {num(b.animal_count)}{b.start_weight_kg ? ` à ${num(b.start_weight_kg, 1)} kg` : ''}</small></div>
        <div><span>Verluste</span><b className={r.stock.lossRate > 0.03 ? 'warn-text' : ''}>{num(r.stock.lossRate * 100, 1)} %</b><small>{num(r.stock.lost)} Tiere</small></div>
        <div><span>Futter</span><b>{kgText(r.feed.kg)}</b><small>{num(r.feed.perAnimalKg, 1)} kg je Tier</small></div>
        <div><span>Futterverwertung</span><b>{r.fcr ? `1 : ${num(r.fcr.value, 2)}` : '–'}</b><small>{r.fcr?.estimated ? 'teilweise geschätzt' : 'kg Futter je kg Zuwachs'}</small></div>
        <div><span>Zunahme</span><b>{r.dailyGainG != null ? `${num(r.dailyGainG)} g` : '–'}</b><small>{r.weightNowKg != null ? `heute ca. ${num(r.weightNowKg, 1)} kg` : r.soldAvgKg != null ? `Verkauf Ø ${num(r.soldAvgKg, 1)} kg` : 'je Tier und Tag'}</small></div>
        {res && (res.sold > 0
          ? <div><span>Ergebnis{r.running ? ' (vorläufig)' : ''}</span><b className={res.net < 0 ? 'danger-text' : ''}>{eur(res.net)}</b><small>{eur(res.perSold!)} je verkauftem Ferkel</small></div>
          : <div><span>Kosten bisher</span><b>{eur(res.buy + res.feed + res.vet + res.other + res.power + res.gas)}</b><small>noch kein Verkauf</small></div>)}
      </div>
      <div className="segmented report-tabs" role="tablist">
        {tabs.map(([id, t]) => <button key={id} role="tab" aria-selected={section === id} className={section === id ? 'active' : ''} onClick={() => setSection(id)}>{t}</button>)}
      </div>
      <section className="card report-section">
        {section === 'entries' ? <>
          <div className="quick">
            <button className="chip" onClick={() => setEdit(true)}>Einstallung / Zukauf bearbeiten</button>
            <button className="chip" onClick={() => setEv({ kind: 'verkauf' })}>+ Verkauf</button>
            <button className="chip" onClick={() => setEv({ kind: 'verlust' })}>+ Verlust</button>
          </div>
          <p className="hint">Hier kannst du Einstallung, Verkäufe und Verluste dieses Durchgangs korrigieren, auch wenn er abgeschlossen ist. Die Auswertung rechnet sofort neu.</p>
          <Movements ctx={ctx} stable={b.stable} only={b.id} onEdit={(e) => setEv({ kind: e.kind === 'verlust' ? 'verlust' : 'verkauf', event: e })} onEditBatch={() => setEdit(true)} />
          <LossList ctx={ctx} stable={b.stable} only={b.id} onEdit={(e) => setEv({ kind: 'verlust', event: e })} />
        </> : <BatchReportBody ctx={ctx} batch={b} r={r} section={section} hideKpis />}
      </section>
      {edit && <BatchForm ctx={ctx} stable={b.stable} batch={b} onClose={() => setEdit(false)} />}
      {ev && <EventForm ctx={ctx} kind={ev.event && ev.event.kind === 'umstallung' ? 'umstallung' : ev.kind} stable={b.stable} event={ev.event} batchId={b.id} onClose={() => setEv(null)} />}
      {closing && <CloseBatchSheet ctx={ctx} batch={b} report={r} onClose={() => setClosing(false)} />}
    </>
  )
}
