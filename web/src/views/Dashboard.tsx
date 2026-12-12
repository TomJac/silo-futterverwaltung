import type { Ctx } from '../App'
import { activeBatch, aliveAt, intakeFor, kgText, stableDemand, tenneState, weightFor } from '../domain'
import { BATCH_STABLES } from '../types'
import { fmtDate } from './ui'
import { MixRow, byNewest } from './Mixes'

export default function Dashboard({ ctx }: { ctx: Ctx }) {
  const { data, windowDays } = ctx
  const recent = [...data.mixes].sort(byNewest).slice(0, 5)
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
          const f = ctx.forecasts[s.id]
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
                  <dt>{f.method === 'wachstum' ? 'Bedarf/Tag' : 'Verbrauch/Tag'}</dt><dd>{f.avgDailyKg ? kgText(f.avgDailyKg) : '–'}</dd>
                  <dt>Leer am</dt><dd className="big">{f.emptyDate ? <>{fmtDate(f.emptyDate)} <span className="muted">({Math.floor(f.daysLeft!)} Tage)</span></> : '–'}</dd>
                  <dt>Bestellen bis</dt><dd className={f.needsOrderNow ? 'warn-text' : ''}>{f.orderByDate ? (f.needsOrderNow ? 'jetzt' : fmtDate(f.orderByDate)) : '–'}</dd>
                </dl>
              </div>
              <p className="hint">{f.method === 'wachstum'
                ? 'Prognose nach Ferkelwachstum, abgeglichen mit dem tatsächlichen Verbrauch'
                : `Prognose aus dem Ø-Verbrauch der letzten ${windowDays} Tage`}</p>
            </section>
          )
        })}
      </div>
      {data.batches.length > 0 && (
        <div className="grid">
          {BATCH_STABLES.map((st) => {
            const b = activeBatch(st.id, data.batches, Date.now(), data.growth)
            const weeks = Math.ceil(data.growth.duration_days / 7)
            return (
              <section key={st.id} className="card stable">
                <h2>{st.title}</h2>
                {!b ? <p className="muted">Kein Durchgang eingetragen</p>
                  : b.empty ? <p>Leerstand · nächste Einstallung am {fmtDate(new Date(b.start + data.growth.cycle_days * 86_400_000 + 43_200_000))}</p>
                  : <>
                      <p><strong>{aliveAt(st.id, b, data.events, Date.now())} Ferkel</strong> · Woche {Math.floor(b.dayInBatch / 7) + 1} von {weeks} (Tag {b.dayInBatch + 1})</p>
                      {(() => {
                        const w = weightFor(data.growth, b.dayInBatch, b.startWeight)
                        const feed = intakeFor(data.growth, b.dayInBatch, b.startWeight) * (ctx.learned.factors[b.dayInBatch] ?? 1)
                        return <p>{w != null && <>Gewicht ca. <strong>{w.toLocaleString('de-DE', { maximumFractionDigits: 1 })} kg</strong> · </>}Bedarf {ctx.learned.days ? 'gelernt' : 'laut Kurve'} {kgText(feed * aliveAt(st.id, b, data.events, Date.now()))}/Tag</p>
                      })()}
                      <div className="weekbar" style={{ ['--p' as string]: `${(b.dayInBatch / data.growth.duration_days) * 100}%` }} />
                      <p className="muted small">Eingestallt am {fmtDate(new Date(b.start))}{b.startWeight ? ` mit ${b.startWeight.toLocaleString('de-DE')} kg` : ''}{b.projected ? ' (angenommen, 8-Wochen-Rhythmus)' : ''}</p>
                    </>}
              </section>
            )
          })}
          {(() => {
            const tn = tenneState(data, data.batches, data.growth, Date.now())
            if (!tn.alive) return null
            const w = tn.curveDay != null && data.growth.weight?.length ? weightFor({ ...data.growth, start_day: tn.curveDay }, 0) : null
            return (
              <section className="card stable">
                <h2>Tenne</h2>
                <p><strong>{tn.alive} Restferkel</strong>{w != null && <> · Gewicht ca. <strong>{w.toLocaleString('de-DE', { maximumFractionDigits: 1 })} kg</strong></>}</p>
                <p>Bedarf laut Kurve {kgText(stableDemand('tenne', data, data.batches, Date.now(), data.growth))}/Tag</p>
              </section>
            )
          })()}
        </div>
      )}
      <section className="card">
        <h2>Letzte Mischungen</h2>
        {recent.length === 0 ? <p className="muted">Noch keine Mischungen erfasst.</p>
          : <ul className="list">{recent.map((m) => <li key={m.id}><MixRow mix={m} siloName={siloName} /></li>)}</ul>}
      </section>
    </>
  )
}
