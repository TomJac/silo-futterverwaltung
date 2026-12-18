import { useState } from 'react'
import type { Ctx } from '../App'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { isoWeek, mondayOf } from '../vezg'
import type { PigPrice, PigPriceKind } from '../types'
import { buyBaseAt, kindOf } from '../prices'
import { Sheet, fmtDate, parseNum } from './ui'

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
  const thisMon = mondayOf(today())
  const [count, setCount] = useState(13)
  // Zeilen: nächste Woche, diese Woche und die Wochen davor (neueste oben)
  const weeks = Array.from({ length: count + 1 }, (_, i) => addDays(thisMon, 7 * (1 - i)))
  const KINDS: PigPriceKind[] = ['kg25', 'kg8']
  const find = (w: string, k: PigPriceKind) => (data.pigPrices ?? []).find((p) => p.week_from === w && kindOf(p) === k)
  const [edit, setEdit] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const key = (w: string, k: PigPriceKind) => `${w}|${k}`
  const shown = (w: string, k: PigPriceKind) => edit[key(w, k)] ?? (find(w, k) ? String(find(w, k)!.price_eur).replace('.', ',') : '')
  const changed = Object.entries(edit).filter(([kk, v]) => {
    const [w, k] = kk.split('|') as [string, PigPriceKind]
    const old = find(w, k)
    const n = parseNum(v)
    return old ? (v.trim() === '' || (n != null && n !== old.price_eur)) : n != null && n > 0
  })
  const bad = changed.some(([, v]) => v.trim() !== '' && !(parseNum(v)! > 0 && parseNum(v)! < 1000))
  const save = async () => {
    setBusy(true)
    for (const [kk, v] of changed) {
      const [w, k] = kk.split('|') as [string, PigPriceKind]
      const old = find(w, k)
      if (v.trim() === '') { if (old) await api.deletePigPrice(old.id) }
      else await api.savePigPrice({ week_from: w, price_eur: parseNum(v)!, kind: k, source: 'hand', created_by: api.userName })
    }
    await reload(); setEdit({}); setBusy(false)
  }
  const auto = (p?: PigPrice) => <span className="muted small" title={p ? SOURCE[p.source] : undefined}>{p && p.source !== 'hand' ? (p.source === 'demo' ? 'Bsp.' : 'auto') : ''}</span>
  const series = [...new Set((data.pigPrices ?? []).map((p) => p.week_from))].sort().slice(-26)
    .map((w) => ({ label: `KW${isoWeek(w).week}`, '25 kg': find(w, 'kg25')?.price_eur ?? null, '8 kg': find(w, 'kg8')?.price_eur ?? null }))
  return (
    <Sheet title="Ferkelpreise" onClose={onClose} footer={
      <div className="actions" style={{ width: '100%' }}>
        <span className="muted small">{changed.length ? `${changed.length} ${changed.length === 1 ? 'Änderung' : 'Änderungen'}` : ''}</span>
        <button className="primary" disabled={!changed.length || bad || busy} onClick={save}>Speichern</button>
      </div>}>
      <p className="hint">{api.mode === 'local' ? 'Der Server liest beide Preise alle 6 Stunden ab (vezg.de und RVV-Preistabelle). ' : ''}Von Hand Eingetragenes hat Vorrang. Feld leeren löscht den Wert.{derived ? ` Der 8-kg-Preis wird zurzeit aus dem 25-kg-Preis abgeleitet (minus ${eur(data.prices.buy.derived_diff)} €), Werte in der Spalte 8 kg werden dann nicht genutzt.` : ''}</p>
      <table className="price-grid">
        <thead><tr><th>Woche</th><th className="num">VEZG 25 kg<div className="muted small">Verkauf</div></th><th className="num">Babyferkel 8 kg<div className="muted small">Einkauf</div></th></tr></thead>
        <tbody>
          {weeks.map((w) => (
            <tr key={w} className={w === thisMon ? 'current' : ''}>
              <td><strong>{kw(w)}</strong><div className="muted small">{fmtDate(w).slice(0, 6)}–{fmtDate(sunday(w)).slice(0, 6)}{w === thisMon ? ' · jetzt' : ''}</div></td>
              {KINDS.map((k) => {
                const v = shown(w, k), n = parseNum(v)
                const wrong = v.trim() !== '' && !(n != null && n > 0 && n < 1000)
                return (
                  <td key={k} className="num">
                    <input inputMode="decimal" aria-label={`${kw(w)} ${k === 'kg25' ? '25 kg' : '8 kg'}`} className={`${edit[key(w, k)] != null ? 'dirty' : ''} ${wrong ? 'invalid' : ''}`}
                      value={v} placeholder="–" onChange={(e) => setEdit({ ...edit, [key(w, k)]: e.target.value })} />
                    {auto(edit[key(w, k)] == null ? find(w, k) : undefined)}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <button className="link small" onClick={() => setCount(count + 13)}>Weitere Wochen zeigen</button>
      {series.length > 1 && <>
        <h3>Verlauf</h3>
        <div className="pig-chart" style={{ height: 220 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="label" fontSize={11} interval="preserveStartEnd" tickLine={false} />
              <YAxis fontSize={11} width={36} allowDecimals={false} tickLine={false} domain={['dataMin - 2', 'dataMax + 2']} />
              <Tooltip formatter={(v) => `${eur(Number(v))} €/Stück`} />
              <Legend />
              <Line type="stepAfter" dataKey="25 kg" stroke="var(--green)" strokeWidth={2} dot={{ r: 2 }} connectNulls isAnimationActive={false} />
              <Line type="stepAfter" dataKey="8 kg" stroke="#c07a1f" strokeWidth={2} dot={{ r: 2 }} connectNulls isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </>}
      <p className="muted small">Quellen: <a href="https://www.vezg.de/preisinfo-ferkel.html" target="_blank" rel="noreferrer">vezg.de Preisinfo Ferkel</a> · <a href="https://www.rvv-verbund.de/preisnotierungen/preistabelle-ferkel.html" target="_blank" rel="noreferrer">RVV Preistabelle Ferkel</a></p>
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
