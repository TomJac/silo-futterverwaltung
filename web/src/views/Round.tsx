import { useState } from 'react'
import type { Ctx } from '../App'
import { SIZE_CLASSES, STABLES, type SizeClass, type Stable } from '../types'
import { activeBatch, inMixer, kgText, lossBaseWeight, lossWeight, tenneState, weightFor } from '../domain'
import { NumberField, Sheet, fmtDate } from './ui'
import { ConveySheet, mixTotal } from './Convey'
import { MixForm } from './Mixes'
import { LossSpotPicker, emptySpot, spotLabel, spotValid, type LossSpot } from './LossSpot'

export type RoundKind = 'Morgen' | 'Abend'
export const ROUND_CATEGORY = 'Rundgang'

const pad = (n: number) => String(n).padStart(2, '0')
export const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
export const currentRound = (): RoundKind => (new Date().getHours() < 13 ? 'Morgen' : 'Abend')
const time = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '')

/** Tiere je Stall jetzt (nur belegte Ställe) */
export function stockNow(ctx: Ctx): { id: Stable; title: string; alive: number; weight: number | null }[] {
  const { data } = ctx
  const now = Date.now()
  return STABLES.map((st) => {
    if (st.id === 'tenne') {
      const tn = tenneState(data, data.batches, data.growth, now)
      const w = tn.curveDay != null && data.growth.weight?.length ? weightFor({ ...data.growth, start_day: tn.curveDay }, 0) : null
      return { ...st, alive: tn.alive, weight: w }
    }
    const b = activeBatch(st.id, data.batches, now, data.growth, data.events)
    const w = b && !b.empty ? weightFor(data.growth, b.dayInBatch, b.startWeight) : null
    return { ...st, alive: b && !b.projected ? b.totalAlive : 0, weight: w }
  }).filter((s) => s.alive > 0)
}

/** Erledigte Rundgänge von heute: je Rundgang Benutzer und Uhrzeit */
export function roundsToday(ctx: Ctx) {
  const today = todayIso()
  const res: Partial<Record<RoundKind, { by: string; at?: string; issues: number }>> = {}
  for (const j of ctx.data.journal) {
    if (j.category !== ROUND_CATEGORY || j.entry_date !== today) continue
    const kind: RoundKind | null = j.text.startsWith('Morgen') ? 'Morgen' : j.text.startsWith('Abend') ? 'Abend' : null
    if (!kind) continue
    const r = res[kind] ?? { by: j.created_by, at: j.created_at, issues: 0 }
    if (!/in Ordnung\.?$/.test(j.text)) r.issues++
    res[kind] = r
  }
  return res
}

/** Karte auf der Übersicht */
export function RoundCard({ ctx, onStart }: { ctx: Ctx; onStart: (k: RoundKind) => void }) {
  const done = roundsToday(ctx)
  const cur = currentRound()
  const pending = ctx.data.mixes.filter(inMixer)
  return (
    <section className="card round-card">
      <h2>Rundgang heute</h2>
      <div className="round-status">
        {(['Morgen', 'Abend'] as RoundKind[]).map((k) => {
          const d = done[k]
          return (
            <button key={k} className={'round-slot' + (d ? ' done' : k === cur ? ' due' : '')} onClick={() => onStart(k)}>
              <span className="round-mark">{d ? '✓' : '○'}</span>
              <span><strong>{k}</strong><br /><span className="small">{d ? `${d.by}, ${time(d.at)} Uhr${d.issues ? ` · ${d.issues} auffällig` : ''}` : 'offen'}</span></span>
            </button>
          )
        })}
      </div>
      {!done[cur] && <button className="primary wide big" onClick={() => onStart(cur)}>{cur}rundgang starten</button>}
      {pending.length > 0 && <p className="hint">{kgText(pending.reduce((s, m) => s + mixTotal(m), 0))} warten im Mischer auf das Fördern.</p>}
    </section>
  )
}

interface Loss { spot: LossSpot; size: SizeClass; weight?: number | null; manual?: boolean }
interface StableCheck { ok: boolean | null; losses: Loss[]; note: string }

/** Rundgang: alle Ställe auf einer Seite kontrollieren, Verluste zählen, füttern */
export function RoundSheet({ ctx, kind, onClose }: { ctx: Ctx; kind: RoundKind; onClose: () => void }) {
  const { api, reload, data } = ctx
  const stables = stockNow(ctx)
  const [checks, setChecks] = useState<Record<string, StableCheck>>(() =>
    Object.fromEntries(stables.map((s) => [s.id, { ok: null, losses: [] as Loss[], note: '' }])))
  const [mix, setMix] = useState(false)
  const [convey, setConvey] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const upd = (id: string, p: Partial<StableCheck>) => setChecks((c) => ({ ...c, [id]: { ...c[id], ...p } }))
  const pending = data.mixes.filter(inMixer)
  const today = todayIso()
  const fedToday = data.mixes.some((m) => !inMixer(m) && (m.conveyed_at ?? m.mixed_at).slice(0, 10) === today &&
    (kind === 'Morgen' ? new Date(m.conveyed_at ?? m.mixed_at).getHours() < 13 : new Date(m.conveyed_at ?? m.mixed_at).getHours() >= 13))
  const missing = stables.filter((s) => checks[s.id]?.ok == null).length
  const badLoss = stables.some((s) => checks[s.id]?.losses.some((l) => !spotValid(s.id, l.spot)))
  const setLoss = (id: string, i: number, p: Partial<Loss>) => upd(id, { losses: checks[id].losses.map((l, k) => (k === i ? { ...l, ...p } : l)) })
  const conveyMix = pending.find((m) => m.id === convey)
  // Gewicht: vorbelegt aus dem Ø-Gewicht des Durchgangs im Abteil (Klein −20 %, Groß +20 %), bis es von Hand geändert wird
  const weightOf = (st: Stable, l: Loss) => l.manual ? l.weight ?? null : lossWeight(l.size, lossBaseWeight(st, l.spot.compartment, data, data.growth))

  async function save() {
    setBusy(true)
    try {
      for (const s of stables) {
        const c = checks[s.id]
        for (const l of c.losses) {
          await api.addEvent({ stable: s.id, event_date: today, kind: 'verlust', count: 1, weight_kg: weightOf(s.id, l), size_class: l.size,
            compartment: s.id === 'tenne' ? null : l.spot.compartment, pen: l.spot.sick_bay ? null : l.spot.pen, sick_bay: s.id !== 'tenne' && l.spot.sick_bay,
            partner: null, note: c.note.trim() || `${kind}rundgang`, created_by: api.userName })
        }
        const parts = [`${kind}rundgang:`]
        if (c.ok === false || c.note.trim()) parts.push(c.note.trim() || 'auffällig.')
        if (c.losses.length) parts.push(`${c.losses.length} ${c.losses.length === 1 ? 'Verlust' : 'Verluste'}: ${c.losses.map((l) => `${spotLabel(l.spot)} (${SIZE_CLASSES.find((x) => x.id === l.size)?.title})`).join(', ')}.`)
        if (c.ok !== false && !c.note.trim() && !c.losses.length) parts.push('in Ordnung.')
        await api.addJournal({ stable: s.id, entry_date: today, category: ROUND_CATEGORY, text: parts.join(' '), compartment: null, pen: null, created_by: api.userName })
      }
      await reload()
      onClose()
    } finally { setBusy(false) }
  }

  return (
    <>
      <Sheet title={`${kind}rundgang`} onClose={onClose}
        footer={<button className="primary wide" disabled={busy || missing > 0 || badLoss} onClick={save}>
          {busy ? 'Speichert …' : missing ? `Noch ${missing} ${missing === 1 ? 'Stall' : 'Ställe'} prüfen` : badLoss ? 'Ort für jeden Verlust angeben' : 'Rundgang abschließen'}</button>}>
        <div className="round-title">
          <h3>1. Bestand kontrollieren</h3>
          {missing > 0 && <button className="chip" onClick={() => setChecks((c) => Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.ok == null ? { ...v, ok: true } : v])))}>Rest in Ordnung</button>}
        </div>
        {stables.length === 0 && <p className="muted">Kein Stall belegt.</p>}
        {stables.map((s) => {
          const c = checks[s.id]
          return (
            <div key={s.id} className={'round-stable' + (c.ok === true ? ' ok' : c.ok === false ? ' bad' : '')}>
              <div className="round-head"><strong>{s.title}</strong><span className="muted small">{s.alive.toLocaleString('de-DE')} Tiere</span></div>
              <div className="segmented round-ok">
                <button className={c.ok === true ? 'active' : ''} onClick={() => upd(s.id, { ok: true })}>✓ In Ordnung</button>
                <button className={c.ok === false ? 'active warn' : ''} onClick={() => upd(s.id, { ok: false })}>! Auffällig</button>
              </div>
              {c.losses.map((l, i) => (
                <div key={i} className={'round-loss' + (spotValid(s.id, l.spot) ? '' : ' open')}>
                  <div className="round-head"><strong>Verlust {i + 1}</strong>
                    <button className="link danger-text small" onClick={() => upd(s.id, { losses: c.losses.filter((_, k) => k !== i) })}>Entfernen</button></div>
                  <LossSpotPicker stable={s.id} value={l.spot} onChange={(v) => setLoss(s.id, i, { spot: v })} />
                  <div className="form-row"><span>Größe</span>
                    <div className="segmented">{SIZE_CLASSES.map((x) => <button key={x.id} className={l.size === x.id ? 'active' : ''} onClick={() => setLoss(s.id, i, { size: x.id, manual: false })}>{x.title}</button>)}</div>
                  </div>
                  <NumberField label="Gewicht" value={weightOf(s.id, l)} onChange={(v) => setLoss(s.id, i, { weight: v, manual: true })} />
                </div>
              ))}
              <button className="chip round-add-loss" aria-label={`Verlust ${s.title} melden`} onClick={() => upd(s.id, { losses: [...c.losses, { spot: emptySpot(), size: 'mittel' }] })}>+ Verlust melden</button>
              {(c.ok === false || c.losses.length > 0 || c.note) && (
                <input className="round-note" placeholder="Was ist aufgefallen? (z. B. Bucht, Ursache)" value={c.note} onChange={(e) => upd(s.id, { note: e.target.value })} />
              )}
            </div>
          )
        })}

        <h3>2. Füttern</h3>
        <div className="round-feed">
          {(['neu', 'alt'] as const).map((id) => {
            const l = ctx.feedLevels[id]
            const pct = Math.round(l.ratio * 100)
            return (
              <div key={id} className={'round-fs' + (pct < 25 ? ' low' : '')}>
                <span>Fütterung {id === 'alt' ? 'Alter' : 'Neuer'} Stall</span>
                <strong>{pct} %</strong>
                <span className="small muted">ca. {kgText(l.kg)}</span>
                {l.parts && <span className="small muted">{l.parts.map((p) => `${p.rest ? 'Rest ' : ''}${fmtDate(p.batch.start_date).slice(0, 6)}: ${kgText(p.level.kg)}`).join(' · ')}</span>}
              </div>
            )
          })}
        </div>
        {pending.map((m) => (
          <div key={m.id} className="mixer-bar">
            <span><strong>{kgText(mixTotal(m))} im Mischer</strong></span>
            <button className="primary" onClick={() => setConvey(m.id)}>Fördern</button>
          </div>
        ))}
        {fedToday && <p className="hint ok-hint">✓ {kind === 'Morgen' ? 'Heute morgen' : 'Heute abend'} schon gefüttert.</p>}
        <button className="wide" onClick={() => setMix(true)}>+ Mischung erfassen</button>
      </Sheet>
      {mix && <MixForm ctx={ctx} onClose={() => setMix(false)} />}
      {conveyMix && <ConveySheet ctx={ctx} mix={conveyMix} onClose={() => setConvey(null)} />}
    </>
  )
}
