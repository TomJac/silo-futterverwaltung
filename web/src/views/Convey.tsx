import { splitText } from './Mixes'
import { useState } from 'react'
import type { Ctx } from '../App'
import type { Mix } from '../types'
import { kgText } from '../domain'
import { NumberField, Sheet, fmtDate, localInput } from './ui'
import { groupsAt } from '../domain'
import type { FarmData } from '../types'

/** Gewählter Durchgang je Stall (Batch-ID) */
export type Picks = { alt?: string | null; neu?: string | null }
/** Durchgänge, die zum Zeitpunkt im Stall stehen (älteste zuerst) */
export const batchesIn = (data: FarmData, st: 'alt' | 'neu', at = Date.now()) =>
  groupsAt(st, data.batches, data.events, at, data.growth).filter((x) => x.alive > 0 && x.batch?.id)
/** Durchgang, auf den gebucht wird: der gewählte, sonst der jüngste im Stall */
export const batchFor = (data: FarmData, st: 'alt' | 'neu', picks?: Picks, at = Date.now()) => {
  const gs = batchesIn(data, st, at)
  const chosen = picks?.[st]
  if (chosen && gs.some((x) => x.batch!.id === chosen)) return chosen
  const main = [...gs].reverse().find((x) => !x.rest) ?? gs[gs.length - 1]
  return main?.batch?.id ?? null
}

type Target = 'alt' | 'neu' | 'tenne' | 'split'
const TARGETS: { id: Target; title: string }[] = [
  { id: 'neu', title: 'Fütterung Neuer Stall' },
  { id: 'alt', title: 'Fütterung Alter Stall' },
  { id: 'tenne', title: 'Tenne (Mehlkarre)' },
  { id: 'split', title: 'Aufteilen' },
]

export const mixTotal = (m: Mix) => m.components.reduce((s, c) => s + c.kg, 0) + (m.carry_kg ?? 0)

/** Teilentnahme: Was nach dem Fördern im Mischer bleibt, wird als offene Rest-Mischung angelegt. */
export async function keepRest(ctx: Ctx, mix: Pick<Mix, 'mixed_at' | 'plan_step'> & { id: string; parent_id?: string | null }, rest: number) {
  if (rest <= 1) return
  await ctx.api.addMix({ mixed_at: mix.mixed_at, components: [], additives: [], feed_alt_kg: 0, feed_neu_kg: 0, feed_tenne_kg: 0, conveyed_at: null,
    carry_kg: Math.round(rest * 10) / 10, parent_id: mix.parent_id ?? mix.id, note: 'Rest im Mischer', plan_step: mix.plan_step ?? null, created_by: ctx.api.userName })
}

/** Auswahl, wohin eine Mischung gefördert wird; Vorschlag: das Fütterungssilo, das zuerst leer ist. */
export function ConveyTargets({ ctx, total, value, onChange }: {
  ctx: Ctx; total: number
  value: { alt: number | null; neu: number | null; tenne: number | null; target: Target | null; batch?: Picks }
  onChange: (v: { alt: number | null; neu: number | null; tenne: number | null; target: Target | null; batch?: Picks }) => void
}) {
  const { feedLevels, data } = ctx
  const pick = (t: Target) => onChange(t === 'split'
    ? { ...value, target: t }
    : { alt: t === 'alt' ? total || null : null, neu: t === 'neu' ? total || null : null, tenne: t === 'tenne' ? total || null : null, target: t, batch: value.batch })
  const lvl = (t: 'alt' | 'neu') => feedLevels[t]
  return (
    <>
      <div className="targets">
        {TARGETS.map((t) => (
          <button key={t.id} className={`target ${value.target === t.id ? 'active' : ''}`} onClick={() => pick(t.id)}>
            <span>{t.title}</span>
            {(t.id === 'alt' || t.id === 'neu') && (() => {
              const l = lvl(t.id)
              const free = data.feedSilos[t.id] - l.kg
              return <span className="muted small">Inhalt ca. {kgText(l.kg)} · frei {kgText(Math.max(0, free))}{total > free + 1 ? ' · zu voll!' : ''}</span>
            })()}
          </button>
        ))}
      </div>
      {value.target && value.target !== 'split' && (
        <div className="form-row"><span>Menge</span><NumberField value={value[value.target]} onChange={(v) => onChange({ ...value, [value.target as 'alt']: v })} aria="Fördermenge" /></div>
      )}
      {value.target === 'split' && (
        <>
          <div className="form-row"><span>Neuer Stall</span><NumberField value={value.neu} onChange={(v) => onChange({ ...value, neu: v })} aria="Neuer Stall" /></div>
          <div className="form-row"><span>Alter Stall</span><NumberField value={value.alt} onChange={(v) => onChange({ ...value, alt: v })} aria="Alter Stall" /></div>
          <div className="form-row"><span>Tenne</span><NumberField value={value.tenne} onChange={(v) => onChange({ ...value, tenne: v })} aria="Tenne" /></div>
        </>
      )}
      {(['neu', 'alt'] as const).filter((st) => (value[st] ?? 0) > 0).map((st) => {
        const gs = batchesIn(data, st)
        if (gs.length < 2) return null
        const sel = batchFor(data, st, value.batch)
        const parts = feedLevels[st].parts
        return (
          <div key={st} className="convey-batch">
            <div className="muted small">{st === 'alt' ? 'Alter Stall' : 'Neuer Stall'}: für welchen Durchgang?</div>
            <div className="targets batch-targets">
              {gs.map((x) => {
                const part = parts?.find((p) => p.batch.id === x.batch!.id)
                return (
                  <button key={x.batch!.id} className={`target ${sel === x.batch!.id ? 'active' : ''}`} aria-label={`Durchgang ${fmtDate(x.batch!.start_date)}`}
                    onClick={() => onChange({ ...value, batch: { ...value.batch, [st]: x.batch!.id } })}>
                    <span>{x.rest ? 'Restferkel ' : 'Durchgang '}{fmtDate(x.batch!.start_date).slice(0, 6)}</span>
                    <span className="muted small">{x.alive} Tiere{part ? ` · Inhalt ca. ${kgText(part.level.kg)}` : ''}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )
      })}
    </>
  )
}

/** Vorschlag: die Fütterung, die zuerst leer läuft. */
export function suggestTarget(ctx: Ctx): 'alt' | 'neu' {
  const a = ctx.feedLevels.alt.emptyAt ?? Infinity, n = ctx.feedLevels.neu.emptyAt ?? Infinity
  return n < a ? 'neu' : 'alt'
}

export function ConveySheet({ ctx, mix, onClose }: { ctx: Ctx; mix: Mix; onClose: () => void }) {
  const { api, reload } = ctx
  const total = mixTotal(mix)
  const s = suggestTarget(ctx)
  const [v, setV] = useState<{ alt: number | null; neu: number | null; tenne: number | null; target: Target | null; batch?: Picks }>(
    { alt: s === 'alt' ? total : null, neu: s === 'neu' ? total : null, tenne: null, target: s })
  const [when, setWhen] = useState(localInput())
  const [busy, setBusy] = useState(false)
  const sum = (v.alt ?? 0) + (v.neu ?? 0) + (v.tenne ?? 0)
  const save = async () => {
    setBusy(true)
    const rest = total - sum
    await api.conveyMix(mix.id, { feed_alt_kg: v.alt ?? 0, feed_neu_kg: v.neu ?? 0, feed_tenne_kg: v.tenne ?? 0,
      ...batchFields(ctx.data, v, new Date(when).getTime()) }, new Date(when).toISOString())
    await keepRest(ctx, mix, rest)
    await reload(); onClose()
  }
  return (
    <Sheet title="Mischung fördern" onClose={onClose} footer={<button className="primary wide" disabled={busy || sum <= 0} onClick={save}>Fördern</button>}>
      <p>Im Mischer: <strong>{kgText(total)}</strong> <span className="muted small">gemischt {fmtDate(mix.mixed_at, true)} von {mix.created_by}{mix.plan_step ? ` · ${mix.plan_step}` : ''}</span></p>
      <h3>Wohin?</h3>
      <ConveyTargets ctx={ctx} total={total} value={v} onChange={setV} />
      {(['alt', 'neu'] as const).map((st) => { const t = splitText(ctx.data, st, new Date(when).getTime(), v[st] ?? 0, batchFor(ctx.data, st, v.batch, new Date(when).getTime())); return t && <p key={st} className="hint">Wird gebucht auf {st === 'alt' ? 'Alter Stall' : 'Neuer Stall'}: {t}</p> })}
      <RestHint total={total} sum={sum} />
      <label>Zeitpunkt<input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></label>
    </Sheet>
  )
}

/** Hinweis bei Teilentnahme bzw. zu viel eingetragener Menge */
export function RestHint({ total, sum }: { total: number; sum: number }) {
  if (sum <= 0 || Math.abs(sum - total) <= 1) return null
  return sum < total
    ? <p className="hint rest-hint">Teilentnahme: <strong>{kgText(total - sum)}</strong> bleiben im Mischer und können später gefördert werden.</p>
    : <p className="warn-text small">Gefördert {kgText(sum)}, im Mischer sind nur {kgText(total)}.</p>
}

/** Felder für die Speicherung: Förderung direkt auf den Durchgang buchen (Abteile werden nicht mehr verwendet) */
export function batchFields(data: FarmData, v: { alt: number | null; neu: number | null; batch?: Picks }, at: number) {
  return {
    feed_alt_comps: null, feed_neu_comps: null,
    feed_alt_batch: (v.alt ?? 0) > 0 ? batchFor(data, 'alt', v.batch, at) : null,
    feed_neu_batch: (v.neu ?? 0) > 0 ? batchFor(data, 'neu', v.batch, at) : null,
  }
}
