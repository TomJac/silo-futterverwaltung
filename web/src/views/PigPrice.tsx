import { useState } from 'react'
import type { Ctx } from '../App'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { isoWeek, mondayOf } from '../vezg'
import type { PigPrice, PigPriceKind } from '../types'
import { buyBaseAt, kindOf } from '../prices'
import { ConfirmButton, NumberField, Sheet, fmtDate } from './ui'

const eur = (n: number) => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const SOURCE = { vezg: 'automatisch von vezg.de', rvv: 'automatisch von rvv-verbund.de', hand: 'von Hand eingetragen', demo: 'Beispielwert' } as const
const sunday = (mon: string) => { const d = new Date(`${mon}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 6); return d.toISOString().slice(0, 10) }
const kw = (mon: string) => `KW ${isoWeek(mon).week}`
const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

/** Übersicht: VEZG-Ferkelpreis der aktuellen Woche mit Veränderung zur Vorwoche */
export function PigPriceCard({ ctx }: { ctx: Ctx }) {
  const [open, setOpen] = useState(false)
  const list = (ctx.data.pigPrices ?? []).filter((p) => kindOf(p) === 'kg25').sort((a, b) => a.week_from.localeCompare(b.week_from))
  const buy = buyBaseAt(ctx.data, today())
  const cur = list[list.length - 1]
  const prev = list[list.length - 2]
  const diff = cur && prev ? cur.price_eur - prev.price_eur : null
  const stale = cur ? cur.week_from < mondayOf(today()) : false
  return (
    <section className="card pig-price">
      <div className="pig-head">
        <div>
          <div className="muted small">Ferkelpreis VEZG <span className="muted">(25 kg, 200er Gruppe)</span></div>
          {cur ? <div className="pig-value"><strong>{eur(cur.price_eur)} €</strong><span className="small">/Stück</span>
            {diff != null && <span className={`badge ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}`}>{diff > 0 ? '+' : diff < 0 ? '−' : '±'}{eur(Math.abs(diff))}</span>}</div>
            : <div className="muted">Noch kein Preis eingetragen.</div>}
          {cur && <div className="muted small">{kw(cur.week_from)} · {fmtDate(cur.week_from).slice(0, 6)}–{fmtDate(sunday(cur.week_from))} · {SOURCE[cur.source]}{stale ? ' · nicht aktuell' : ''}</div>}
        </div>
        <button className="link" onClick={() => setOpen(true)}>{cur ? 'Verlauf' : 'Eintragen'}</button>
      </div>
      <div className="muted small pig-buy">Einkauf, Basispreis 8 kg: {buy ? <><strong>{eur(buy.price)} €</strong>{buy.derived ? ' (aus VEZG 25 kg abgeleitet)' : ` · ${kw(buy.week_from)}`}{!buy.exact ? ' · nicht aktuell' : ''}</> : <button className="link small" onClick={() => setOpen(true)}>eintragen</button>}</div>
      {list.length > 1 && <PriceChart list={list.slice(-12)} height={110} compact />}
      {open && <PigPriceSheet ctx={ctx} onClose={() => setOpen(false)} />}
    </section>
  )
}

function PigPriceSheet({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const { api, reload, data } = ctx
  const derived = data.prices.buy.source === 'derived'
  const [kind, setKind] = useState<PigPriceKind>('kg25')
  const thisMon = mondayOf(today())
  const [week, setWeek] = useState(thisMon)
  // Auswahl: nächste Woche, diese Woche und die 12 Wochen davor
  const weeks = Array.from({ length: 14 }, (_, i) => addDays(thisMon, 7 * (1 - i)))
  const [price, setPrice] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const list = (data.pigPrices ?? []).filter((p) => kindOf(p) === kind).sort((a, b) => b.week_from.localeCompare(a.week_from))
  const save = async () => {
    setBusy(true)
    await api.savePigPrice({ week_from: mondayOf(week), price_eur: price!, kind, source: 'hand', created_by: api.userName })
    await reload(); setPrice(null); setBusy(false)
  }
  return (
    <Sheet title="Ferkelpreise" onClose={onClose}>
      <div className="segmented" role="tablist">
        <button className={kind === 'kg25' ? 'active' : ''} onClick={() => setKind('kg25')}>VEZG 25 kg (Verkauf)</button>
        <button className={kind === 'kg8' ? 'active' : ''} onClick={() => setKind('kg8')}>Basispreis 8 kg (Einkauf)</button>
      </div>
      {kind === 'kg25'
        ? <p className="hint">{api.mode === 'local' ? 'Der Server im Betrieb liest den Preis alle 6 Stunden von vezg.de ab. ' : ''}Von Hand Eingetragenes hat Vorrang. Quelle: VEZG, Ferkel 25 kg / 200er Gruppe.</p>
        : <p className="hint">Die VEZG veröffentlicht keinen 8-kg-Preis. {derived ? `Eingestellt: abgeleitet aus dem VEZG-25-kg-Preis minus ${eur(data.prices.buy.derived_diff)} €. Werte hier werden dann nicht genutzt.` : `${api.mode === 'local' ? 'Der Server liest den VEZG-Babyferkelpreis (8 kg) alle 6 Stunden aus der RVV-Preistabelle. ' : ''}Von Hand Eingetragenes hat Vorrang. Ohne Eintrag gilt der letzte bekannte Preis.`}</p>}
      <h3>Preis eintragen</h3>
      <label>Kalenderwoche
        <select value={week} onChange={(e) => setWeek(e.target.value)}>
          {weeks.map((w) => <option key={w} value={w}>{kw(w)}/{isoWeek(w).year} · {fmtDate(w).slice(0, 6)}–{fmtDate(sunday(w)).slice(0, 6)}{w === thisMon ? ' (diese Woche)' : ''}</option>)}
        </select>
      </label>
      <NumberField label="Preis" unit="€/Stück" value={price} onChange={setPrice} />
      <button className="primary wide" disabled={!price || price <= 0 || busy} onClick={save}>Speichern</button>
      <h3>Verlauf</h3>
      {list.length > 1 && <PriceChart list={[...list].reverse().slice(-52)} height={200} />}
      {list.length === 0 ? <p className="muted">Noch keine Preise.</p> : (
        <ul className="list">
          {list.map((p, i) => {
            const before = list[i + 1]
            const d = before ? p.price_eur - before.price_eur : null
            return (
              <li key={p.id} className="row">
                <div><div className="row-title">{kw(p.week_from)}/{isoWeek(p.week_from).year} <span className="muted small">ab {fmtDate(p.week_from)}</span></div><div className="muted small">{SOURCE[p.source]}{p.created_by ? ` · ${p.created_by}` : ''}</div></div>
                <div className="row-end">
                  <strong>{eur(p.price_eur)} €</strong>
                  {d != null && <span className="muted small">{d > 0 ? '+' : d < 0 ? '−' : '±'}{eur(Math.abs(d))}</span>}
                  <ConfirmButton className="link danger-text small" label="Löschen" onConfirm={async () => { await api.deletePigPrice(p.id); reload() }} />
                </div>
              </li>
            )
          })}
        </ul>
      )}
      <p className="muted small">Quelle: <a href="https://www.vezg.de/preisinfo-ferkel.html" target="_blank" rel="noreferrer">vezg.de Preisinfo Ferkel</a> · <a href="https://www.rvv-verbund.de/preisnotierungen/preistabelle-ferkel.html" target="_blank" rel="noreferrer">RVV Preistabelle Ferkel</a></p>
    </Sheet>
  )
}

/** Preisverlauf je Kalenderwoche als Linie (Preis gilt die ganze Woche: Stufen) */
function PriceChart({ list, height, compact }: { list: PigPrice[]; height: number; compact?: boolean }) {
  const rows = list.map((p) => ({ label: `KW${isoWeek(p.week_from).week}`, Preis: p.price_eur }))
  const vals = rows.map((r) => r.Preis)
  const lo = Math.floor(Math.min(...vals) - 1), hi = Math.ceil(Math.max(...vals) + 1)
  return (
    <div className="pig-chart" style={{ height }} role="img" aria-label={`Ferkelpreis ${rows[0].label} bis ${rows[rows.length - 1].label}: ${vals.map((v) => eur(v)).join(', ')} €`}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
          {!compact && <CartesianGrid strokeDasharray="3 3" vertical={false} />}
          <XAxis dataKey="label" fontSize={11} interval="preserveStartEnd" tickLine={false} />
          <YAxis domain={[lo, hi]} fontSize={11} width={compact ? 28 : 36} tickFormatter={(v) => `${v}`} allowDecimals={false} tickLine={false} />
          <Tooltip formatter={(v) => `${eur(Number(v))} €/Stück`} />
          <Line type="stepAfter" dataKey="Preis" stroke="var(--green)" strokeWidth={2} dot={{ r: compact ? 2 : 3 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
