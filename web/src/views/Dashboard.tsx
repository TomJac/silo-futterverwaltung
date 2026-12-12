import type { Ctx } from '../App'
import { forecast, kgText } from '../domain'
import { fmtDate } from './ui'
import { MixRow } from './Mixes'

export default function Dashboard({ ctx }: { ctx: Ctx }) {
  const { data, windowDays } = ctx
  const recent = [...data.mixes].sort((a, b) => b.mixed_at.localeCompare(a.mixed_at)).slice(0, 5)
  const siloName = (id: string) => data.silos.find((s) => s.id === id)?.name ?? '?'
  return (
    <>
      <div className="page-head">
        <h1>Übersicht</h1>
        <div className="actions">
          <button onClick={() => ctx.go('deliveries', 'new')}>+ Lieferung</button>
          <button className="primary" onClick={() => ctx.go('mixes', 'new')}>+ Mischung</button>
        </div>
      </div>
      <div className="grid">
        {data.silos.map((s) => {
          const f = forecast(s, data, windowDays)
          const ratio = s.capacity_kg > 0 ? Math.min(1, f.stockKg / s.capacity_kg) : 0
          const level = ratio < 0.25 ? 'low' : ratio < 0.5 ? 'mid' : 'ok'
          return (
            <section key={s.id} className="card silo">
              <div className="silo-head">
                <div><h2>{s.name}</h2>{s.feed_type && <div className="muted">{s.feed_type}</div>}</div>
                {f.needsOrderNow && <span className="badge warn">Bestellen</span>}
              </div>
              <div className="silo-body">
                <div className={`tank ${level}`}><div className="fill" style={{ height: `${ratio * 100}%` }} /><span>{Math.round(ratio * 100)} %</span></div>
                <dl>
                  <dt>Bestand</dt><dd><strong>{kgText(f.stockKg)}</strong> von {kgText(s.capacity_kg)}</dd>
                  <dt>Verbrauch/Tag</dt><dd>{f.avgDailyKg ? kgText(f.avgDailyKg) : '–'}</dd>
                  <dt>Leer am</dt><dd className="big">{f.emptyDate ? <>{fmtDate(f.emptyDate)} <span className="muted">({Math.floor(f.daysLeft!)} Tage)</span></> : '–'}</dd>
                  <dt>Bestellen bis</dt><dd className={f.needsOrderNow ? 'warn-text' : ''}>{f.orderByDate ? (f.needsOrderNow ? 'jetzt' : fmtDate(f.orderByDate)) : '–'}</dd>
                </dl>
              </div>
              <p className="hint">Prognose aus dem Ø-Verbrauch der letzten {windowDays} Tage</p>
            </section>
          )
        })}
      </div>
      <section className="card">
        <h2>Letzte Mischungen</h2>
        {recent.length === 0 ? <p className="muted">Noch keine Mischungen erfasst.</p>
          : <ul className="list">{recent.map((m) => <li key={m.id}><MixRow mix={m} siloName={siloName} /></li>)}</ul>}
      </section>
    </>
  )
}
