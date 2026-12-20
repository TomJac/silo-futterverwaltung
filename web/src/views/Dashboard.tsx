import { NoteLog } from './StableMap'
import { EnergyMini } from './Energy'
import { ManureMini } from './Manure'
import { PigPriceCard } from './PigPrice'
import { useState } from 'react'
import { RoundCard, RoundSheet, type RoundKind } from './Round'
import type { Ctx } from '../App'
import { activeBatch, weightFromFeed, groupIntake, kgText, stableDemand, tenneState, weightFor } from '../domain'
import { BATCH_STABLES, type Stable } from '../types'
import { spotText } from './StableMap'
import { fmtDate } from './ui'
import { openTasks } from './Tasks'
import Plant from './Plant'
import { siloLots } from '../lots'

export default function Dashboard({ ctx }: { ctx: Ctx }) {
  const { data } = ctx
  const [round, setRound] = useState<RoundKind | null>(null)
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
      <Plant ctx={ctx} compact />
      <SiloLots ctx={ctx} />
      <EnergyMini ctx={ctx} />
      <ManureMini ctx={ctx} />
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
                      {(() => {
                        // Je Durchgang im Stall eine Zeile (jüngster zuerst): Tiere, Abteile, Gewicht, Bedarf, Inhalt im Fütterungssilo
                        const groups = b.groups.filter((x) => x.alive > 0).reverse()
                        return groups.map((x) => {
                          const part = ctx.feedLevels[st.id].parts?.find((p) => p.batch.id === x.batch?.id)
                          const wf = x.batch ? weightFromFeed(st.id, x.batch, data, data.growth, ctx.feedLevels[st.id].kg, Date.now(), part ? part.level.kg : null) : null
                          const w = wf?.weightKg ?? weightFor(data.growth, x.dayInBatch, x.startWeight)
                          const factor = ctx.learned.factors[Math.min(x.dayInBatch, data.growth.duration_days - 1)] ?? 1
                          const demand = x.alive * groupIntake(data.growth, x) * factor
                          const comps = x.batch?.compartments
                          return (
                            <div key={x.start} className="dash-group">
                              <p><strong>{x.alive} {x.rest ? 'Restferkel' : 'Ferkel'}</strong> · {x.rest ? `Tag ${x.dayInBatch + 1}` : `Woche ${Math.floor(x.dayInBatch / 7) + 1} von ${weeks} (Tag ${x.dayInBatch + 1})`}
                                {groups.length > 1 && <span className="badge comp-badge">{comps?.length ? `Abt. ${[...comps].sort().join(', ')}` : 'ganzer Stall'}</span>}</p>
                              <p>{w != null && <>Gewicht ca. <strong>{w.toLocaleString('de-DE', { maximumFractionDigits: 1 })} kg</strong>{wf ? ' (aus Futter)' : ''} · </>}Bedarf {ctx.learned.days ? 'gelernt' : 'laut Kurve'} {kgText(demand)}/Tag{part ? ` · im Silo ca. ${kgText(part.level.kg)}` : ''}</p>
                              {!x.rest && <div className="weekbar" style={{ ['--p' as string]: `${(x.dayInBatch / data.growth.duration_days) * 100}%` }} />}
                              <p className="muted small">Eingestallt am {fmtDate(new Date(x.start))}{x.startWeight ? ` mit ${x.startWeight.toLocaleString('de-DE')} kg` : ''}{x.projected ? ' (angenommen, 8-Wochen-Rhythmus)' : ''}</p>
                            </div>
                          )
                        })
                      })()}
                    </>}
                <RecentNotes ctx={ctx} stable={st.id} />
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
                <RecentNotes ctx={ctx} stable="tenne" />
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
      {ctx.seePrices && <PigPriceCard ctx={ctx} />}
    </>
  )
}

const where = (j: Parameters<typeof spotText>[0]) => spotText(j)

/** Protokoll eines Stalls auf der Übersicht: letzte Notizen und Fütterungen */
function RecentNotes({ ctx, stable }: { ctx: Ctx; stable: Stable }) {
  const notes = ctx.data.journal.filter((j) => j.stable === stable)
  return (
    <div className="recent-notes">
      <h3 style={{ margin: '0 0 .3rem' }}>Protokoll</h3>
      <NoteLog ctx={ctx} stable={stable} notes={notes} withFeed compact limit={3} empty="Keine Einträge."
        where={(j) => where(j) || (stable === 'tenne' ? 'ganze Tenne' : 'ganzer Stall')} onMore={() => ctx.go(stable)} />
    </div>
  )
}

/** Welche Lieferungen liegen gerade in den Silos? Älteste zuerst, sie wird als Nächstes entnommen. */
function SiloLots({ ctx }: { ctx: Ctx }) {
  const { data } = ctx
  const silos = [...data.silos].sort((a, b) => a.sort_index - b.sort_index)
  if (!data.deliveries.length) return null
  return (
    <section className="card silo-lots">
      <div className="page-head small-head"><h2>Futter im Silo</h2><button className="link small" onClick={() => ctx.go('feed')}>Zum Futter</button></div>
      <div className="silo-lots-grid">
        {silos.map((s) => {
          const open = siloLots(s.id, data).filter((l) => l.restKg > 0.5)
          const sum = open.reduce((a, l) => a + l.restKg, 0)
          return (
            <div key={s.id}>
              <h3>{s.name} <span className="muted small">· ca. {kgText(sum)} aus Lieferungen</span></h3>
              {!open.length ? <p className="muted small">Keine Lieferung mehr im Silo.</p> : (
                <ul className="list">
                  {open.map((l, i) => {
                    const p = l.delivery.amount_kg > 0 ? Math.max(0, Math.min(100, l.restKg / l.delivery.amount_kg * 100)) : 0
                    return (
                      <li key={l.delivery.id} className="row">
                        <div>
                          <div className="row-title">{l.delivery.feed_type || 'Futter'}{i === 0 && open.length > 1 ? <span className="badge plan">wird jetzt entnommen</span> : null}</div>
                          <div className="muted small">geliefert {fmtDate(l.delivery.delivered_at)} · {kgText(l.delivery.amount_kg)}{l.delivery.supplier ? ` · ${l.delivery.supplier}` : ''}</div>
                          <div className="lot-status"><div className="lot-bar"><span style={{ width: `${p}%` }} /></div><span className="muted small">noch {Math.round(p)} %</span></div>
                        </div>
                        <strong>{kgText(l.restKg)}</strong>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
