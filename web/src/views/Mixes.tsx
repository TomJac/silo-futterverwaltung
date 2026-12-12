import { useEffect, useState } from 'react'
import type { Ctx } from '../App'
import { BATCH_STABLES, type Additive, type BatchStable, type Mix, type MixPlanStep } from '../types'
import { nextPlanStep, siloForFeed, stepTotal } from '../mixplan'
import { kgText, stockAt } from '../domain'
import { ConfirmButton, Empty, NumberField, Sheet, fmtDate, localInput } from './ui'
import { ConveySheet, ConveyTargets, mixTotal, suggestTarget } from './Convey'
import { inMixer } from '../domain'

export function MixRow({ mix, siloName }: { mix: Mix; siloName: (id: string) => string }) {
  const total = mix.components.reduce((s, c) => s + c.kg, 0)
  const feeds = [mix.feed_alt_kg > 0 && `Alter Stall ${kgText(mix.feed_alt_kg)}`, mix.feed_neu_kg > 0 && `Neuer Stall ${kgText(mix.feed_neu_kg)}`,
    (mix.feed_tenne_kg ?? 0) > 0 && `Tenne ${kgText(mix.feed_tenne_kg!)}`].filter(Boolean)
  return (
    <div className="row">
      <div>
        <div className="row-title">{fmtDate(mix.mixed_at, true)}{mix.plan_step && <span className="badge plan">{mix.plan_step}</span>}{inMixer(mix) && <span className="badge mixer">im Mischer</span>}</div>
        <div>{mix.components.map((c) => `${siloName(c.silo_id)} ${kgText(c.kg)}`).join(' + ')}</div>
        <div className="muted small">
          {feeds.join(' · ')}
          {mix.additives.length > 0 && ` · Zusatz: ${mix.additives.map((a) => `${a.name} ${a.amount.toLocaleString('de-DE')} ${a.unit}`).join(', ')}`}
          {` · ${mix.created_by}`}
        </div>
      </div>
      <strong>{kgText(total)}</strong>
    </div>
  )
}

export default function Mixes({ ctx }: { ctx: Ctx }) {
  const { data, api, reload } = ctx
  const [showNew, setShowNew] = useState(ctx.action === 'new')
  const [detail, setDetail] = useState<Mix | null>(null)
  const [convey, setConvey] = useState<Mix | null>(null)
  const pending = data.mixes.filter(inMixer).sort(byNewest)
  useEffect(() => { if (ctx.action === 'new') { setShowNew(true); ctx.clearAction() } }, [ctx])
  const siloName = (id: string) => data.silos.find((s) => s.id === id)?.name ?? '?'
  const mixes = [...data.mixes].sort(byNewest)

  return (
    <>
      <div className="page-head">
        <h1>Mischprotokoll</h1>
        <div className="actions">
          <button onClick={() => exportCsv(mixes, siloName)} disabled={!mixes.length}>CSV-Export</button>
          <button className="primary" onClick={() => setShowNew(true)}>+ Neue Mischung</button>
        </div>
      </div>
      {pending.map((m) => (
        <div key={m.id} className="mixer-bar">
          <span><strong>{kgText(mixTotal(m))} im Mischer</strong> · gemischt {fmtDate(m.mixed_at, true)}</span>
          <button className="primary" onClick={() => setConvey(m)}>Fördern</button>
        </div>
      ))}
      {convey && <ConveySheet ctx={ctx} mix={convey} onClose={() => setConvey(null)} />}
      <section className="card">
        {mixes.length === 0 ? <Empty>Noch keine Mischungen erfasst.</Empty> : (
          <ul className="list">
            {mixes.map((m) => <li key={m.id}><button className="row-btn" onClick={() => setDetail(m)}><MixRow mix={m} siloName={siloName} /></button></li>)}
          </ul>
        )}
      </section>
      {showNew && <MixForm ctx={ctx} onClose={() => setShowNew(false)} />}
      {detail && (
        <Sheet title="Mischung" onClose={() => setDetail(null)} footer={
          <div className="actions" style={{ width: '100%' }}>
            <ConfirmButton label="Mischung löschen" onConfirm={async () => { await api.deleteMix(detail.id); setDetail(null); reload() }} />
            {inMixer(detail) && <button className="primary" onClick={() => { setConvey(detail); setDetail(null) }}>Fördern</button>}
          </div>
        }>
          <dl className="details">
            <dt>Zeitpunkt</dt><dd>{fmtDate(detail.mixed_at, true)}</dd>
            <dt>Erfasst von</dt><dd>{detail.created_by}</dd>
            {!inMixer(detail) && detail.conveyed_at && <><dt>Gefördert</dt><dd>{fmtDate(detail.conveyed_at, true)}</dd></>}
            {detail.components.map((c) => <Fragment2 key={c.silo_id} k={siloName(c.silo_id)} v={kgText(c.kg)} />)}
            <dt>Alter Stall</dt><dd>{kgText(detail.feed_alt_kg)}</dd>
            <dt>Neuer Stall</dt><dd>{kgText(detail.feed_neu_kg)}</dd>
            {(detail.feed_tenne_kg ?? 0) > 0 && <><dt>Tenne</dt><dd>{kgText(detail.feed_tenne_kg!)}</dd></>}
            {detail.additives.map((a, i) => <Fragment2 key={i} k={`Zusatz: ${a.name}`} v={`${a.amount.toLocaleString('de-DE')} ${a.unit}${a.batch ? ` · Charge ${a.batch}` : ''}`} />)}
            {detail.note && <><dt>Notiz</dt><dd>{detail.note}</dd></>}
          </dl>
        </Sheet>
      )}
    </>
  )
}

export const byNewest = (a: Mix, b: Mix) => b.mixed_at.localeCompare(a.mixed_at) || (b.created_at ?? '').localeCompare(a.created_at ?? '')

/** Übliche Mischungsgrößen pro Silo und Standard-Zusatzstoffe des Betriebs */
const MIX_PRESETS = [500, 1000]
const STANDARD_ADDITIVES = ['OC12', 'Vitamine']

const Fragment2 = ({ k, v }: { k: string; v: string }) => <><dt>{k}</dt><dd>{v}</dd></>

function MixForm({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const { data, api, reload } = ctx
  const [when, setWhen] = useState(localInput())
  const [amounts, setAmounts] = useState<Record<string, number | null>>({})
  const [additives, setAdditives] = useState<(Omit<Additive, 'amount'> & { amount: number | null })[]>([])
  const [feed, setFeed] = useState<{ alt: number | null; neu: number | null; tenne: number | null; target: 'alt' | 'neu' | 'tenne' | 'split' | null }>(
    { alt: null, neu: null, tenne: null, target: null })
  const [later, setLater] = useState(false)
  const { alt, neu, tenne } = feed
  const [note, setNote] = useState('')
  const [stable, setStable] = useState<BatchStable>('alt')
  const [planStep, setPlanStep] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const suggested = nextPlanStep(data, stable)

  const applyStep = (step: MixPlanStep) => {
    const a: Record<string, number | null> = {}
    for (const [feed, kg] of Object.entries(step.feeds)) {
      const silo = siloForFeed(feed, data.silos)
      if (silo && kg > 0) a[silo.id] = (a[silo.id] ?? 0) + kg
    }
    setAmounts(a)
    setAdditives(Object.entries(step.additives).filter(([, v]) => v > 0).map(([name, amount]) => ({ name, amount, unit: 'kg', batch: '' })))
    const total = stepTotal(step)
    setFeed({ alt: stable === 'alt' ? total : null, neu: stable === 'neu' ? total : null, tenne: null, target: stable })
    setPlanStep(step.no)
  }
  const [err, setErr] = useState<string | null>(null)

  const total = Object.values(amounts).reduce<number>((s, v) => s + (v ?? 0), 0)
  const fed = (alt ?? 0) + (neu ?? 0) + (tenne ?? 0)
  const valid = total > 0 && (later || fed > 0)
  // Bei „alles in eine Fütterung“ die Menge mitführen, wenn sich die Mischung ändert
  useEffect(() => {
    const t = feed.target
    if (t === 'alt' || t === 'neu' || t === 'tenne') {
      if ((feed[t] ?? 0) !== total) setFeed({ alt: null, neu: null, tenne: null, [t]: total || null, target: t } as typeof feed)
    }
  }, [total, feed])

  const save = async () => {
    setBusy(true); setErr(null)
    try {
      await api.addMix({
        mixed_at: new Date(when).toISOString(),
        components: data.silos.filter((s) => (amounts[s.id] ?? 0) > 0).map((s) => ({ silo_id: s.id, kg: amounts[s.id]! })),
        additives: additives.filter((a) => a.name.trim()).map((a) => ({ name: a.name.trim(), amount: a.amount ?? 0, unit: a.unit, ...(a.batch ? { batch: a.batch } : {}) })),
        feed_alt_kg: later ? 0 : alt ?? 0, feed_neu_kg: later ? 0 : neu ?? 0, feed_tenne_kg: later ? 0 : tenne ?? 0,
        conveyed_at: later ? null : new Date(when).toISOString(),
        note: note.trim() || null, created_by: api.userName, plan_step: planStep,
      })
      await reload(); onClose()
    } catch (e) { setErr(String((e as Error).message ?? e)); setBusy(false) }
  }

  return (
    <Sheet title="Neue Mischung" onClose={onClose} footer={<button className="primary wide" disabled={!valid || busy} onClick={save}>{busy ? 'Speichert …' : 'Mischung speichern'}</button>}>
      <label>Zeitpunkt<input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></label>

      <h3>Vorlage aus dem Mischplan</h3>
      <div className="form-row">
        <span>Für</span>
        <div className="segmented">
          {BATCH_STABLES.map((st) => <button key={st.id} className={stable === st.id ? 'active' : ''} onClick={() => { setStable(st.id); setPlanStep(null) }}>{st.title}</button>)}
        </div>
      </div>
      {suggested
        ? <p className="hint">Als Nächstes im {stable === 'alt' ? 'Alten Stall' : 'Neuen Stall'}: <strong>{suggested.no}</strong> ({Object.entries(suggested.feeds).filter(([, v]) => v > 0).map(([f, v]) => `${f} ${v} kg`).join(' + ')})</p>
        : <p className="hint">Mischplan für diesen Durchgang abgeschlossen. Mengen frei eintragen.</p>}
      <div className="quick plan-steps">
        {data.mixPlan.steps.map((st) => (
          <button key={st.no} className={'chip' + (planStep === st.no ? ' active' : '') + (suggested?.no === st.no && planStep !== st.no ? ' next' : '')} onClick={() => applyStep(st)}>{st.no}</button>
        ))}
      </div>

      <h3>Entnahme in den Mischer</h3>
      <p className="hint">Gewicht laut Mischerwaage. Bei Mischungen aus beiden Silos beide Werte eintragen.</p>
      {data.silos.map((s) => (
        <div key={s.id} className="silo-input">
          <div className="form-row">
            <div><div>{s.name}</div><div className="muted small">Bestand {kgText(stockAt(s.id, data))}</div></div>
            <NumberField value={amounts[s.id] ?? null} onChange={(v) => setAmounts({ ...amounts, [s.id]: v })} aria={`Menge ${s.name}`} />
          </div>
          <div className="quick">
            {MIX_PRESETS.map((kg) => (
              <button key={kg} className={amounts[s.id] === kg ? 'chip active' : 'chip'} onClick={() => setAmounts({ ...amounts, [s.id]: amounts[s.id] === kg ? null : kg })}>
                {kg.toLocaleString('de-DE')} kg
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="form-row total"><span>Gesamt</span><strong>{kgText(total)}</strong></div>

      <h3>Zusatzstoffe <span className="muted small">(optional)</span></h3>
      {additives.map((a, i) => {
        const upd = (p: Partial<typeof a>) => setAdditives(additives.map((x, j) => (j === i ? { ...x, ...p } : x)))
        return (
          <div key={i} className="additive">
            <input placeholder="Bezeichnung" value={a.name} onChange={(e) => upd({ name: e.target.value })} />
            <NumberField value={a.amount} onChange={(v) => upd({ amount: v })} unit="" />
            <select value={a.unit} onChange={(e) => upd({ unit: e.target.value })}>{['kg', 'g', 'l', 'ml'].map((u) => <option key={u}>{u}</option>)}</select>
            <input placeholder="Charge" value={a.batch ?? ''} onChange={(e) => upd({ batch: e.target.value })} />
            <button className="link danger-text" aria-label="Entfernen" onClick={() => setAdditives(additives.filter((_, j) => j !== i))}>✕</button>
          </div>
        )
      })}
      <div className="quick">
        {STANDARD_ADDITIVES.filter((n) => !additives.some((a) => a.name === n)).map((n) => (
          <button key={n} className="chip" onClick={() => setAdditives([...additives, { name: n, amount: null, unit: 'kg', batch: '' }])}>+ {n}</button>
        ))}
        <button className="chip" onClick={() => setAdditives([...additives, { name: '', amount: null, unit: 'kg', batch: '' }])}>+ Anderer Zusatzstoff</button>
      </div>

      <h3>Fördern</h3>
      <div className="segmented wide-seg">
        <button className={!later ? 'active' : ''} onClick={() => setLater(false)}>Gleich fördern</button>
        <button className={later ? 'active' : ''} onClick={() => setLater(true)}>Bleibt im Mischer</button>
      </div>
      {later ? <p className="hint">Die Mischung wird später über „Fördern“ in eine Fütterung gebracht.</p> : <>
        <ConveyTargets ctx={ctx} total={total} value={feed} onChange={setFeed} />
        {!feed.target && <p className="hint">Vorschlag: {suggestTarget(ctx) === 'alt' ? 'Fütterung Alter Stall' : 'Fütterung Neuer Stall'} ist zuerst leer.</p>}
        {fed > 0 && Math.abs(fed - total) > 1 && <p className="warn-text small">Gefördert {kgText(fed)}, gemischt {kgText(total)}.</p>}
      </>}

      <label>Notiz<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {err && <p className="notice">{err}</p>}
    </Sheet>
  )
}

function exportCsv(mixes: Mix[], siloName: (id: string) => string) {
  const rows = [['Zeitpunkt', 'Plan', 'Entnahme', 'Gesamt kg', 'Alter Stall kg', 'Neuer Stall kg', 'Tenne kg', 'Zusatzstoffe', 'Erfasst von', 'Notiz']]
  for (const m of mixes) {
    rows.push([fmtDate(m.mixed_at, true), m.plan_step ?? '', m.components.map((c) => `${siloName(c.silo_id)} ${c.kg}`).join(' + '),
      String(m.components.reduce((s, c) => s + c.kg, 0)), String(m.feed_alt_kg), String(m.feed_neu_kg), String(m.feed_tenne_kg ?? 0),
      m.additives.map((a) => `${a.name} ${a.amount} ${a.unit}${a.batch ? ` Charge ${a.batch}` : ''}`).join('; '), m.created_by, m.note ?? ''])
  }
  const csv = '﻿' + rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(';')).join('\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
  a.download = `mischprotokoll-${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
}
