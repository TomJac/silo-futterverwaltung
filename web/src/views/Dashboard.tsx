import { useState } from 'react'
import { RoundCard, RoundSheet, type RoundKind } from './Round'
import type { Ctx } from '../App'
import { activeBatch, weightFromFeed, expectedStableDemand, intakeFor, kgText, stableDemand, tenneState, weightFor } from '../domain'
import { BATCH_STABLES } from '../types'
import { fmtDate } from './ui'
import { MixRow, byNewest } from './Mixes'
import { openTasks } from './Tasks'

export default function Dashboard({ ctx }: { ctx: Ctx }) {
  const { data } = ctx
  const [round, setRound] = useState<RoundKind | null>(null)
  const recent = [...data.mixes].sort(byNewest).slice(0, 5)
  const siloName = (id: string) => data.silos.find((s) => s.id === id)?.name ?? '?'
  return (
    <>
      <div className="page-head">
        <h1>Übersicht</h1>
        <div className="actions">
          <button onClick={() => ctx.go('feed', 'new-delivery')}>+ Lieferung</button>
          <button className="primary" onClick={() => ctx.go('feed', 'new-mix')}>+ Mischung</button>
        </div>
      </div>
      <RoundCard ctx={ctx} onStart={setRound} />
      {round && <RoundSheet ctx={ctx} kind={round} onClose={() => setRound(null)} />}
      <section className="card feed-summary">
        <div className="page-head small-head"><h2 style={{ margin: 0 }}>Futter</h2><button className="link" onClick={() => ctx.go('feed')}>Zur Anlage</button></div>
        <ul className="list">
          {data.silos.map((s) => {
            const f = ctx.forecasts[s.id]
            if (!f) return null
            return (
              <li key={s.id} className="row" onClick={() => ctx.go('feed')}>
                <div><div className="row-title">{s.name} {f.needsOrderNow && <span className="badge warn">Bestellen</span>}</div>
                  <div className="muted small">{kgText(f.stockKg)} von {kgText(s.capacity_kg)} · leer am {f.emptyDate ? fmtDate(f.emptyDate) : '–'} · bestellen bis {f.orderByDate ? (f.needsOrderNow ? 'jetzt' : fmtDate(f.orderByDate)) : '–'}</div></div>
                <strong>{s.capacity_kg ? Math.round(Math.min(1, f.stockKg / s.capacity_kg) * 100) : 0} %</strong>
              </li>
            )
          })}
          {(['alt', 'neu'] as const).map((st) => {
            const l = ctx.feedLevels[st]
            return (
              <li key={st} className="row" onClick={() => ctx.go('feed')}>
                <div><div className="row-title">Fütterung {st === 'alt' ? 'Alter Stall' : 'Neuer Stall'}</div>
                  <div className="muted small">ca. {kgText(l.kg)} · {kgText(l.perDayKg)}/Tag{l.emptyAt ? ` · leer ca. ${new Date(l.emptyAt).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' })} Uhr` : ''}</div></div>
                <strong>{Math.round(l.ratio * 100)} %</strong>
              </li>
            )
          })}
        </ul>
      </section>
      {data.batches.length > 0 && (
        <div className="grid">
          {BATCH_STABLES.map((st) => {
            const b = activeBatch(st.id, data.batches, Date.now(), data.growth, data.events)
            const rest = b?.groups.filter((x) => x.rest && x.alive > 0) ?? []
            const weeks = Math.ceil(data.growth.duration_days / 7)
            return (
              <section key={st.id} className="card stable">
                <h2>{st.title}</h2>
                {!b ? <p className="muted">Kein Durchgang eingetragen</p>
                  : b.empty ? <p>{rest.length ? <><strong>{b.totalAlive} Restferkel</strong> · </> : 'Leerstand · '}nächste Einstallung am {fmtDate(new Date(b.start + data.growth.cycle_days * 86_400_000 + 43_200_000))}</p>
                  : <>
                      <p><strong>{b.alive} Ferkel</strong>{rest.length > 0 && <> + <strong>{rest.reduce((s, x) => s + x.alive, 0)} Restferkel</strong></>} · Woche {Math.floor(b.dayInBatch / 7) + 1} von {weeks} (Tag {b.dayInBatch + 1})</p>
                      {(() => {
                        const cur = !b.projected ? [...data.batches].filter((x) => x.stable === st.id).sort((x, y) => y.start_date.localeCompare(x.start_date))[0] : null
                        const wf = cur ? weightFromFeed(st.id, cur, data, data.growth, ctx.feedLevels[st.id].kg) : null
                        const w = wf?.weightKg ?? weightFor(data.growth, b.dayInBatch, b.startWeight)
                        const feed = intakeFor(data.growth, b.dayInBatch, b.startWeight) * (ctx.learned.factors[b.dayInBatch] ?? 1)
                        return <p>{w != null && <>Gewicht ca. <strong>{w.toLocaleString('de-DE', { maximumFractionDigits: 1 })} kg</strong>{wf ? ' (aus Futter)' : ''} · </>}Bedarf {ctx.learned.days ? 'gelernt' : 'laut Kurve'} {kgText(rest.length ? expectedStableDemand(st.id, data.batches, Date.now(), data.growth, ctx.learned.factors, data.events) : feed * b.alive)}/Tag</p>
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
      {(() => {
        const open = openTasks(data.tasks)
        if (!open.length) return null
        return (
          <section className="card">
            <div className="page-head small-head"><h2 style={{ margin: 0 }}>Offene Aufgaben</h2><button className="link" onClick={() => ctx.go('tasks')}>Alle {open.length} anzeigen</button></div>
            <ul className="list">{open.slice(0, 3).map((t) => (
              <li key={t.id} className="row"><div><div className="row-title">{t.priority === 'hoch' && <span className="badge prio">Dringend</span>} {t.title}</div>
                <div className="muted small">{[t.area, t.assignee, t.due_date && `bis ${fmtDate(t.due_date)}`].filter(Boolean).join(' · ')}</div></div></li>
            ))}</ul>
          </section>
        )
      })()}
      <section className="card">
        <h2>Letzte Mischungen</h2>
        {recent.length === 0 ? <p className="muted">Noch keine Mischungen erfasst.</p>
          : <ul className="list">{recent.map((m) => <li key={m.id}><MixRow mix={m} siloName={siloName} /></li>)}</ul>}
      </section>
    </>
  )
}
