import { splitText } from './Mixes'
import { useState } from 'react'
import type { Ctx } from '../App'
import type { Mix } from '../types'
import { kgText } from '../domain'
import { NumberField, Sheet, fmtDate, localInput } from './ui'
import { CompartmentPicker } from './BatchReport'
import { compartmentOwners } from '../report'

export type Comps = { alt: number[]; neu: number[] }
/** Für die Speicherung: leer oder alle 4 = ganzer Stall */
export const compsField = (c: number[] | undefined) => (c?.length && c.length < 4 ? c : null)

type Target = 'alt' | 'neu' | 'tenne' | 'split'
const TARGETS: { id: Target; title: string }[] = [
  { id: 'alt', title: 'Fütterung Alter Stall' },
  { id: 'neu', title: 'Fütterung Neuer Stall' },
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
  value: { alt: number | null; neu: number | null; tenne: number | null; target: Target | null; comps?: Comps }
  onChange: (v: { alt: number | null; neu: number | null; tenne: number | null; target: Target | null; comps?: Comps }) => void
}) {
  const { feedLevels, data } = ctx
  const pick = (t: Target) => onChange(t === 'split'
    ? { ...value, target: t }
    : { alt: t === 'alt' ? total || null : null, neu: t === 'neu' ? total || null : null, tenne: t === 'tenne' ? total || null : null, target: t, comps: value.comps })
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
          <div className="form-row"><span>Alter Stall</span><NumberField value={value.alt} onChange={(v) => onChange({ ...value, alt: v })} aria="Alter Stall" /></div>
          <div className="form-row"><span>Neuer Stall</span><NumberField value={value.neu} onChange={(v) => onChange({ ...value, neu: v })} aria="Neuer Stall" /></div>
          <div className="form-row"><span>Tenne</span><NumberField value={value.tenne} onChange={(v) => onChange({ ...value, tenne: v })} aria="Tenne" /></div>
        </>
      )}
      {(['alt', 'neu'] as const).filter((st) => (value[st] ?? 0) > 0).map((st) => {
        const comps = value.comps?.[st] ?? []
        const occ = compartmentOwners(st, data)
        const label = (c: number) => { const o = occ.owners[c - 1]; return o?.batch ? `${o.rest ? 'Rest ' : ''}${fmtDate(o.batch.start_date).slice(0, 6)}` : 'leer' }
        return (
          <div key={st} className="convey-comps">
            <div className="muted small">{st === 'alt' ? 'Alter Stall' : 'Neuer Stall'}: in welche Abteile? (nichts gewählt = alle)</div>
            <CompartmentPicker value={comps} onChange={(c) => onChange({ ...value, comps: { alt: value.comps?.alt ?? [], neu: value.comps?.neu ?? [], [st]: c } })} />
            {occ.groups.filter((x) => x.batch).length > 1 && <div className="muted small">{[1, 2, 3, 4].map((c) => `${c}: ${label(c)}`).join(' · ')}</div>}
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
  const [v, setV] = useState<{ alt: number | null; neu: number | null; tenne: number | null; target: Target | null; comps?: Comps }>(
    { alt: s === 'alt' ? total : null, neu: s === 'neu' ? total : null, tenne: null, target: s })
  const [when, setWhen] = useState(localInput())
  const [busy, setBusy] = useState(false)
  const sum = (v.alt ?? 0) + (v.neu ?? 0) + (v.tenne ?? 0)
  const save = async () => {
    setBusy(true)
    const rest = total - sum
    await api.conveyMix(mix.id, { feed_alt_kg: v.alt ?? 0, feed_neu_kg: v.neu ?? 0, feed_tenne_kg: v.tenne ?? 0,
      feed_alt_comps: (v.alt ?? 0) > 0 ? compsField(v.comps?.alt) : null, feed_neu_comps: (v.neu ?? 0) > 0 ? compsField(v.comps?.neu) : null }, new Date(when).toISOString())
    await keepRest(ctx, mix, rest)
    await reload(); onClose()
  }
  return (
    <Sheet title="Mischung fördern" onClose={onClose} footer={<button className="primary wide" disabled={busy || sum <= 0} onClick={save}>Fördern</button>}>
      <p>Im Mischer: <strong>{kgText(total)}</strong> <span className="muted small">gemischt {fmtDate(mix.mixed_at, true)} von {mix.created_by}{mix.plan_step ? ` · ${mix.plan_step}` : ''}</span></p>
      <h3>Wohin?</h3>
      <ConveyTargets ctx={ctx} total={total} value={v} onChange={setV} />
      {(['alt', 'neu'] as const).map((st) => { const t = splitText(ctx.data, st, new Date(when).getTime(), v[st] ?? 0, v.comps?.[st]); return t && <p key={st} className="hint">Wird gebucht auf {st === 'alt' ? 'Alter Stall' : 'Neuer Stall'}: {t}</p> })}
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
