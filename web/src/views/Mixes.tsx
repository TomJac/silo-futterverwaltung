import { useEffect, useRef, useState } from 'react'
import type { Ctx } from '../App'
import { BATCH_STABLES, type Additive, type BatchStable, type Mix, type MixPlanStep } from '../types'
import { nextPlanStep, siloForFeed, stepTotal } from '../mixplan'
import { kgText, stockAt } from '../domain'
import { ConfirmButton, EditedNote, Empty, NumberField, Sheet, fmtDate, localInput } from './ui'
import { MoreButton } from './ui'
import { ConveySheet, ConveyTargets, RestHint, batchFields, batchFor, keepRest, mixTotal, suggestTarget, type Picks } from './Convey'
import { uid } from '../data/api'
import { inMixer, fedAt, fedComps, feedShares, groupsAt } from '../domain'
import type { FarmData } from '../types'

/** Aufteilung einer Förderung auf die Durchgänge im Stall (nur wenn mehrere Gruppen drinstehen) */
export function splitText(data: FarmData, stable: 'alt' | 'neu', at: number, kg: number, batchId?: string | null, comps?: number[] | null) {
  if (kg <= 0) return ''
  const sh = feedShares(stable, at, kg, data, data.growth, undefined, comps, batchId)
  const multi = groupsAt(stable, data.batches, data.events, at, data.growth).filter((x) => x.alive > 0 && x.batch).length > 1
  if (!multi) return ''
  return sh.map((x) => `${x.rest ? 'Rest ' : ''}${x.batch ? fmtDate(x.batch.start_date).slice(0, 6) : 'Plan'} ${kgText(x.kg)}`).join(' · ')
}

export function MixRow({ mix, siloName, batchStart = () => null, focus }: { mix: Mix; siloName: (id: string) => string; batchStart?: (id: string) => string | null; focus?: 'alt' | 'neu' | 'tenne' }) {
  // Rest im Mischer: rechts die geförderte Menge, solange er nicht gefördert ist die Restmenge
  const fedKg = (mix.feed_alt_kg || 0) + (mix.feed_neu_kg || 0) + (mix.feed_tenne_kg || 0)
  const total = mix.carry_kg && fedKg > 0 ? fedKg : mixTotal(mix)
  const focusKg = focus ? (focus === 'alt' ? mix.feed_alt_kg : focus === 'neu' ? mix.feed_neu_kg : mix.feed_tenne_kg) ?? 0 : null
  const bl = (id?: string | null) => { const b = id ? batchStart(id) : null; return b ? ` (DG ${fmtDate(b).slice(0, 6)})` : '' }
  const ab = (c?: number[] | null) => (c?.length ? ` (Abt. ${c.join(', ')})` : '')
  const feeds = [mix.feed_alt_kg > 0 && `Alter Stall ${kgText(mix.feed_alt_kg)}${bl(mix.feed_alt_batch)}${ab(mix.feed_alt_comps)}`, mix.feed_neu_kg > 0 && `Neuer Stall ${kgText(mix.feed_neu_kg)}${bl(mix.feed_neu_batch)}${ab(mix.feed_neu_comps)}`,
    (mix.feed_tenne_kg ?? 0) > 0 && `Tenne ${kgText(mix.feed_tenne_kg!)}`].filter(Boolean)
  return (
    <div className="row">
      <div>
        <div className="row-title">{fmtDate(mix.mixed_at, true)}{mix.plan_step && <span className="badge plan">{mix.plan_step}</span>}{inMixer(mix) && <span className="badge mixer">im Mischer</span>}</div>
        <div>{mix.carry_kg ? `Rest im Mischer ${kgText(mix.carry_kg)} (Teilentnahme)` : mix.components.map((c) => `${siloName(c.silo_id)} ${kgText(c.kg)}`).join(' + ')}</div>
        <div className="muted small">
          {feeds.join(' · ')}
          {mix.additives.length > 0 && ` · Zusatz: ${mix.additives.map((a) => `${a.name} ${a.amount.toLocaleString('de-DE')} ${a.unit}`).join(', ')}`}
          {` · ${mix.created_by}`}<EditedNote item={mix} />
        </div>
      </div>
      {focusKg != null ? <div className="row-end"><strong>{kgText(focusKg)}</strong><span className="muted small">von {kgText(total)}</span></div> : <strong>{kgText(total)}</strong>}
    </div>
  )
}

export default function Mixes({ ctx }: { ctx: Ctx }) {
  const { data, api, reload } = ctx
  const [showNew, setShowNew] = useState(ctx.action === 'new-mix')
  const [detail, setDetail] = useState<Mix | null>(null)
  const [all, setAll] = useState(false)
  const [convey, setConvey] = useState<Mix | null>(null)
  const [editMix, setEditMix] = useState<Mix | null>(null)
  const pending = data.mixes.filter(inMixer).sort(byNewest)
  useEffect(() => { if (ctx.action === 'new-mix') { setShowNew(true); ctx.clearAction() } }, [ctx])
  const siloName = (id: string) => data.silos.find((s) => s.id === id)?.name ?? '?'
  const [filter, setFilter] = useState<'alle' | 'neu' | 'alt' | 'tenne'>('alle')
  const fedTo = (m: Mix, st: 'neu' | 'alt' | 'tenne') => ((st === 'alt' ? m.feed_alt_kg : st === 'neu' ? m.feed_neu_kg : m.feed_tenne_kg) ?? 0) > 0
  const mixes = [...data.mixes].filter((m) => filter === 'alle' || fedTo(m, filter)).sort(byNewest)

  return (
    <>
      <div className="page-head small-head">
        <h2 style={{ margin: 0 }}>Mischprotokoll</h2>
      </div>
      {pending.map((m) => (
        <div key={m.id} className="mixer-bar">
          <span><strong>{kgText(mixTotal(m))} im Mischer</strong> · gemischt {fmtDate(m.mixed_at, true)}</span>
          <button className="primary" onClick={() => setConvey(m)}>Fördern</button>
        </div>
      ))}
      {convey && <ConveySheet ctx={ctx} mix={convey} onClose={() => setConvey(null)} />}
      <section className="card">
        <div className="segmented mix-filter" role="group" aria-label="Filter je Stall">
          {([['alle', 'Alle'], ['neu', 'Neuer Stall'], ['alt', 'Alter Stall'], ['tenne', 'Tenne']] as const).map(([k, t]) =>
            <button key={k} className={filter === k ? 'active' : ''} aria-pressed={filter === k} onClick={() => { setFilter(k); setAll(false) }}>{t}</button>)}
        </div>
        {mixes.length === 0 ? <Empty>{filter === 'alle' ? 'Noch keine Mischungen erfasst.' : 'Keine Mischungen für diesen Stall.'}</Empty> : (<>
          <ul className="list">
            {(all ? mixes : mixes.slice(0, 8)).map((m) => <li key={m.id}><button className="row-btn" onClick={() => setDetail(m)}><MixRow mix={m} siloName={siloName} batchStart={(id) => data.batches.find((b) => b.id === id)?.start_date ?? null} focus={filter === 'alle' ? undefined : filter} /></button></li>)}
          </ul>
        <MoreButton total={mixes.length} shown={8} all={all} onToggle={() => setAll(!all)} /></>
        )}
      </section>
      {showNew && <MixForm ctx={ctx} onClose={() => setShowNew(false)} />}
      {editMix && <MixForm ctx={ctx} mix={editMix} onClose={() => setEditMix(null)} />}
      {detail && (
        <Sheet title="Mischung" onClose={() => setDetail(null)} footer={
          <div className="actions" style={{ width: '100%' }}>
            <ConfirmButton label="Löschen" onConfirm={async () => { await api.deleteMix(detail.id); setDetail(null); reload() }} />
            <button className={inMixer(detail) ? '' : 'primary'} onClick={() => { setEditMix(detail); setDetail(null) }}>Bearbeiten</button>
            {inMixer(detail) && <button className="primary" onClick={() => { setConvey(detail); setDetail(null) }}>Fördern</button>}
          </div>
        }>
          <dl className="details">
            <dt>Zeitpunkt</dt><dd>{fmtDate(detail.mixed_at, true)}</dd>
            <dt>Erfasst von</dt><dd>{detail.created_by}<EditedNote item={detail} /></dd>
            {!inMixer(detail) && detail.conveyed_at && <><dt>Gefördert</dt><dd>{fmtDate(detail.conveyed_at, true)}</dd></>}
            {detail.components.map((c) => <Fragment2 key={c.silo_id} k={siloName(c.silo_id)} v={kgText(c.kg)} />)}
            <dt>Alter Stall</dt><dd>{kgText(detail.feed_alt_kg)}{detail.feed_alt_comps?.length ? ` · Abteil ${detail.feed_alt_comps.join(', ')}` : ''}{splitText(data, 'alt', fedAt(detail), detail.feed_alt_kg, detail.feed_alt_batch, fedComps(detail, 'alt')) && <div className="muted small">Gebucht: {splitText(data, 'alt', fedAt(detail), detail.feed_alt_kg, detail.feed_alt_batch, fedComps(detail, 'alt'))}</div>}</dd>
            <dt>Neuer Stall</dt><dd>{kgText(detail.feed_neu_kg)}{detail.feed_neu_comps?.length ? ` · Abteil ${detail.feed_neu_comps.join(', ')}` : ''}{splitText(data, 'neu', fedAt(detail), detail.feed_neu_kg, detail.feed_neu_batch, fedComps(detail, 'neu')) && <div className="muted small">Gebucht: {splitText(data, 'neu', fedAt(detail), detail.feed_neu_kg, detail.feed_neu_batch, fedComps(detail, 'neu'))}</div>}</dd>
            {(detail.feed_tenne_kg ?? 0) > 0 && <><dt>Tenne</dt><dd>{kgText(detail.feed_tenne_kg!)}</dd></>}
            {detail.additives.map((a, i) => <Fragment2 key={i} k={`Zusatz: ${a.name}`} v={`${a.amount.toLocaleString('de-DE')} ${a.unit}${a.batch ? ` · Charge ${a.batch}` : ''}`} />)}
            {detail.note && <><dt>Notiz</dt><dd>{detail.note}</dd></>}
          </dl>
        </Sheet>
      )}
    </>
  )
}

/** Förderziel einer gespeicherten Mischung für das Formular */
function feedOf(m: Mix) {
  const kg = { alt: m.feed_alt_kg || null, neu: m.feed_neu_kg || null, tenne: m.feed_tenne_kg || null }
  const set = (['alt', 'neu', 'tenne'] as const).filter((k) => (kg[k] ?? 0) > 0)
  return { ...kg, target: set.length === 1 ? set[0] : set.length > 1 ? 'split' as const : null, batch: { alt: m.feed_alt_batch ?? null, neu: m.feed_neu_batch ?? null } as Picks }
}

export const byNewest = (a: Mix, b: Mix) => b.mixed_at.localeCompare(a.mixed_at) || (b.created_at ?? '').localeCompare(a.created_at ?? '')

/** Übliche Mischungsgrößen pro Silo und Standard-Zusatzstoffe des Betriebs */
const MIX_PRESETS = [500, 1000]
const STANDARD_ADDITIVES = ['OC12', 'Vitamine']

const Fragment2 = ({ k, v }: { k: string; v: string }) => <><dt>{k}</dt><dd>{v}</dd></>

export function MixForm({ ctx, mix, onClose }: { ctx: Ctx; mix?: Mix; onClose: () => void }) {
  const { data, api, reload } = ctx
  const isRest = !!mix?.carry_kg
  const [when, setWhen] = useState(localInput(mix ? new Date(mix.mixed_at) : undefined))
  const [conveyWhen, setConveyWhen] = useState(localInput(mix?.conveyed_at ? new Date(mix.conveyed_at) : undefined))
  const [amounts, setAmounts] = useState<Record<string, number | null>>(mix ? Object.fromEntries(mix.components.map((c) => [c.silo_id, c.kg])) : {})
  const [additives, setAdditives] = useState<(Omit<Additive, 'amount'> & { amount: number | null })[]>(mix ? mix.additives.map((a) => ({ ...a, batch: a.batch ?? '' })) : [])
  const [feed, setFeed] = useState<{ alt: number | null; neu: number | null; tenne: number | null; target: 'alt' | 'neu' | 'tenne' | 'split' | null; batch?: Picks }>(
    mix ? feedOf(mix) : { alt: null, neu: null, tenne: null, target: null })
  const wasInMixer = !!mix && inMixer(mix)
  const [later, setLater] = useState(wasInMixer)
  const { alt, neu, tenne } = feed
  const [note, setNote] = useState(mix?.note ?? '')
  const [stable, setStable] = useState<BatchStable>('alt')
  const [planStep, setPlanStep] = useState<string | null>(mix?.plan_step ?? null)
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

  const total = isRest ? mix!.carry_kg! : Object.values(amounts).reduce<number>((s, v) => s + (v ?? 0), 0)
  const fed = (alt ?? 0) + (neu ?? 0) + (tenne ?? 0)
  // Bereits als Rest im Mischer abgezweigte Mengen dieser Mischung
  const childCarry = mix && !isRest ? data.mixes.filter((m) => m.parent_id === mix.id).reduce((s, m) => s + (m.carry_kg ?? 0), 0) : 0
  const valid = total > 0 && (later || fed > 0)
  // Bei „alles in eine Fütterung“ die Menge mitführen, wenn sich die Mischung ändert (eine eingetragene Teilmenge bleibt sonst stehen)
  const lastTotal = useRef(total)
  useEffect(() => {
    const t = feed.target
    const changed = lastTotal.current !== total
    lastTotal.current = total
    if ((t === 'alt' || t === 'neu' || t === 'tenne') && changed && (feed[t] ?? 0) !== total)
      setFeed({ ...feed, alt: null, neu: null, tenne: null, [t]: total || null, target: t } as typeof feed)
  }, [total, feed])

  const save = async () => {
    setBusy(true); setErr(null)
    try {
      if (mix) {
        const conveyed = later ? null : new Date(conveyWhen).toISOString()
        await api.updateMix({ ...mix, mixed_at: new Date(when).toISOString(),
          components: isRest ? [] : data.silos.filter((s) => (amounts[s.id] ?? 0) > 0).map((s) => ({ silo_id: s.id, kg: amounts[s.id]! })),
          additives: isRest ? [] : additives.filter((a) => a.name.trim()).map((a) => ({ name: a.name.trim(), amount: a.amount ?? 0, unit: a.unit, ...(a.batch ? { batch: a.batch } : {}) })),
          feed_alt_kg: later ? 0 : alt ?? 0, feed_neu_kg: later ? 0 : neu ?? 0, feed_tenne_kg: later ? 0 : tenne ?? 0,
          ...(later ? { feed_alt_comps: null, feed_neu_comps: null, feed_alt_batch: null, feed_neu_batch: null } : batchFields(data, feed, new Date(mix ? conveyWhen : when).getTime())),
          conveyed_at: conveyed, note: note.trim() || null, plan_step: planStep, edited_by: api.userName })
        // Lag die Mischung noch im Mischer und wird jetzt nur teilweise gefördert, bleibt der Rest im Mischer
        if (wasInMixer && !later) await keepRest(ctx, mix, total - fed)
        await reload(); onClose(); return
      }
      const id = uid()
      await api.addMix({
        id,
        mixed_at: new Date(when).toISOString(),
        components: data.silos.filter((s) => (amounts[s.id] ?? 0) > 0).map((s) => ({ silo_id: s.id, kg: amounts[s.id]! })),
        additives: additives.filter((a) => a.name.trim()).map((a) => ({ name: a.name.trim(), amount: a.amount ?? 0, unit: a.unit, ...(a.batch ? { batch: a.batch } : {}) })),
        feed_alt_kg: later ? 0 : alt ?? 0, feed_neu_kg: later ? 0 : neu ?? 0, feed_tenne_kg: later ? 0 : tenne ?? 0,
        ...(later ? { feed_alt_comps: null, feed_neu_comps: null, feed_alt_batch: null, feed_neu_batch: null } : batchFields(data, feed, new Date(mix ? conveyWhen : when).getTime())),
        conveyed_at: later ? null : new Date(when).toISOString(),
        note: note.trim() || null, created_by: api.userName, plan_step: planStep,
      })
      if (!later) await keepRest(ctx, { id, mixed_at: new Date(when).toISOString(), plan_step: planStep }, total - fed)
      await reload(); onClose()
    } catch (e) { setErr(String((e as Error).message ?? e)); setBusy(false) }
  }

  return (
    <Sheet title={mix ? (isRest ? 'Rest im Mischer bearbeiten' : 'Mischung bearbeiten') : 'Neue Mischung'} onClose={onClose} footer={<button className="primary wide" disabled={!valid || busy} onClick={save}>{busy ? 'Speichert …' : 'Mischung speichern'}</button>}>
      <label>{mix ? 'Gemischt' : 'Zeitpunkt'}<input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></label>
      {isRest && <p className="hint">Rest von {kgText(total)} aus einer Teilentnahme. Silo-Entnahme und Zusatzstoffe stehen bei der ursprünglichen Mischung.</p>}
      {!isRest && <>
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
      </>}

      <h3>Fördern</h3>
      <div className="segmented wide-seg">
        <button className={!later ? 'active' : ''} onClick={() => setLater(false)}>Gleich fördern</button>
        <button className={later ? 'active' : ''} onClick={() => setLater(true)}>Bleibt im Mischer</button>
      </div>
      {later ? <p className="hint">Die Mischung wird später über „Fördern“ in eine Fütterung gebracht.</p> : <>
        <ConveyTargets ctx={ctx} total={total} value={feed} onChange={setFeed} />
        {(['alt', 'neu'] as const).map((st) => { const t = splitText(data, st, new Date(when).getTime(), feed[st] ?? 0, batchFor(data, st, feed.batch, new Date(when).getTime())); return t && <p key={st} className="hint">Wird gebucht auf {st === 'alt' ? 'Alter Stall' : 'Neuer Stall'}: {t}</p> })}
        {!feed.target && <p className="hint">Vorschlag: {suggestTarget(ctx) === 'alt' ? 'Fütterung Alter Stall' : 'Fütterung Neuer Stall'} ist zuerst leer.</p>}
        {mix && <label>Gefördert<input type="datetime-local" value={conveyWhen} onChange={(e) => setConveyWhen(e.target.value)} /></label>}
        {mix && !wasInMixer
          ? (Math.abs(fed + childCarry - total) > 1 && <p className="warn-text small">Gefördert {kgText(fed)}{childCarry ? ` + Rest ${kgText(childCarry)}` : ''}, gemischt {kgText(total)}.</p>)
          : <RestHint total={total} sum={fed} />}
      </>}

      <label>Notiz<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {err && <p className="notice">{err}</p>}
    </Sheet>
  )
}

