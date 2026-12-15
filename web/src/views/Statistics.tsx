import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Ctx } from '../App'
import { dailyPerStable, kgText, stockAt } from '../domain'
import { fmtDate } from './ui'
import { batchReport } from '../report'
import { BatchReportSheet, compText } from './BatchReport'
import { stableTitle, type Batch } from '../types'

const COLORS = { alt: '#a0672b', neu: '#2b7a8a', tenne: '#8a8f3a' }
const SILO_COLORS = ['var(--green)', '#c48a1b', '#6a4c93']
const DAY = 86_400_000

export default function Statistics({ ctx }: { ctx: Ctx }) {
  const { data, windowDays } = ctx
  const [days, setDays] = useState(14)
  const [report, setReport] = useState<Batch | null>(null)
  const batchRows = useMemo(() => [...data.batches].sort((a, b) => b.start_date.localeCompare(a.start_date)).slice(0, 10).map((b) => ({ b, r: batchReport(b, data) })), [data])
  const daily = useMemo(() => dailyPerStable(data, days), [data, days])
  const sumAlt = daily.reduce((s, r) => s + r.alt, 0)
  const sumNeu = daily.reduce((s, r) => s + r.neu, 0)
  const sumTenne = daily.reduce((s, r) => s + r.tenne, 0)

  // Bestandsverlauf (Vergangenheit) und Prognose bis leer (max. 60 Tage)
  const stockSeries = useMemo(() => {
    const now = Date.now()
    const fc = ctx.forecasts
    const horizon = Math.min(60, Math.max(7, ...data.silos.map((s) => fc[s.id].series.length - 1)))
    const rows: Record<string, number | string | null>[] = []
    for (let i = -days; i <= horizon; i++) {
      const t = now + i * DAY
      const row: Record<string, number | string | null> = { label: fmtDate(new Date(t)).slice(0, 6) }
      for (const s of data.silos) {
        if (i <= 0) row[s.name] = Math.round(stockAt(s.id, data, t))
        if (i === 0) row[`${s.name} (Prognose)`] = Math.round(fc[s.id].stockKg)
        else if (i > 0) { const p = fc[s.id].series[i]; row[`${s.name} (Prognose)`] = p ? Math.round(p.stockKg) : null }
      }
      rows.push(row)
    }
    return rows
  }, [data, days, ctx.forecasts])

  return (
    <>
      <div className="page-head">
        <h1>Statistik</h1>
        <div className="segmented">
          {[7, 14, 30, 90].map((d) => <button key={d} className={d === days ? 'active' : ''} onClick={() => setDays(d)}>{d} Tage</button>)}
        </div>
      </div>
      <div className="grid kpi-row">
        <section className="card kpi"><div className="muted">Alter Stall</div><div className="kpi-value">{kgText(sumAlt)}</div><div className="small">Ø {kgText(sumAlt / days)} pro Tag</div></section>
        <section className="card kpi"><div className="muted">Neuer Stall</div><div className="kpi-value">{kgText(sumNeu)}</div><div className="small">Ø {kgText(sumNeu / days)} pro Tag</div></section>
        {sumTenne > 0 && <section className="card kpi"><div className="muted">Tenne</div><div className="kpi-value">{kgText(sumTenne)}</div><div className="small">Ø {kgText(sumTenne / days)} pro Tag</div></section>}
      </div>
      <section className="card">
        <h2>Fütterung pro Tag</h2>
        <div className="chart">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={daily} margin={{ left: 0, right: 8 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" fontSize={12} />
              <YAxis fontSize={12} tickFormatter={axisKg} width={44} />
              <Tooltip formatter={(v) => kgText(Number(v))} />
              <Legend />
              <Bar dataKey="alt" name="Alter Stall" stackId="s" fill={COLORS.alt} />
              <Bar dataKey="neu" name="Neuer Stall" stackId="s" fill={COLORS.neu} />
              {sumTenne > 0 && <Bar dataKey="tenne" name="Tenne" stackId="s" fill={COLORS.tenne} />}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>
      <section className="card">
        <h2>Silobestand und Prognose</h2>
        <div className="chart">
          <ResponsiveContainer width="100%" height={280}>
            <LineChart data={stockSeries} margin={{ left: 0, right: 8 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" fontSize={12} minTickGap={24} />
              <YAxis fontSize={12} tickFormatter={axisKg} width={44} />
              <Tooltip formatter={(v) => kgText(Number(v))} />
              <Legend />
              {data.silos.flatMap((s, i) => [
                <Line key={s.id} dataKey={s.name} stroke={SILO_COLORS[i % 3]} strokeWidth={2} dot={false} connectNulls={false} />,
                <Line key={s.id + 'p'} dataKey={`${s.name} (Prognose)`} stroke={SILO_COLORS[i % 3]} strokeWidth={2} strokeDasharray="6 4" dot={false} legendType="none" />,
              ])}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="hint">Gestrichelt: Prognose {data.batches.length ? 'nach Ferkelwachstum' : `aus dem Ø-Verbrauch der letzten ${windowDays} Tage`}.</p>
      </section>
      <section className="card">
        <h2>Durchgänge</h2>
        <div className="table-wrap">
          <table className="wd-table batch-table">
            <thead><tr><th>Einstallung</th><th>Stall</th><th>Tiere</th><th>Verluste</th><th>Futter/Tier</th><th>FuV</th></tr></thead>
            <tbody>
              {batchRows.map(({ b, r }) => (
                <tr key={b.id} onClick={() => setReport(b)} className="clickable">
                  <td>{fmtDate(b.start_date)}<div className="muted small">{!r.running ? 'abgeschlossen' : r.dayCount > data.growth.duration_days ? `Restferkel, Tag ${r.dayCount}` : `läuft, Tag ${r.dayCount}`}</div></td>
                  <td>{stableTitle(b.stable)}<div className="muted small">{compText(b.compartments)}</div></td>
                  <td>{r.stock.alive}/{b.animal_count}</td>
                  <td>{r.stock.lost} <span className="muted small">({(r.stock.lossRate * 100).toLocaleString('de-DE', { maximumFractionDigits: 1 })} %)</span></td>
                  <td>{r.feed.partialFrom ? '–' : `${r.feed.perAnimalKg.toLocaleString('de-DE', { maximumFractionDigits: 1 })} kg`}</td>
                  <td>{r.fcr ? `1 : ${r.fcr.value.toLocaleString('de-DE', { maximumFractionDigits: 2 })}${r.fcr.estimated ? '*' : ''}` : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint">Antippen öffnet die Auswertung. * Futterverwertung teilweise geschätzt (Tiere noch im Stall). – = Fütterung nicht ab Einstallung erfasst.</p>
      </section>
      {report && <BatchReportSheet ctx={ctx} batch={report} onClose={() => setReport(null)} />}
    </>
  )
}

const axisKg = (v: number) => (v >= 1000 ? `${(v / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} t` : v.toLocaleString('de-DE'))
