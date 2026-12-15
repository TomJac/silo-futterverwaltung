import { useState } from 'react'
import type { Ctx } from '../App'
import { mondayOf } from '../vezg'
import { ConfirmButton, NumberField, Sheet, fmtDate } from './ui'

const eur = (n: number) => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const SOURCE = { vezg: 'automatisch von vezg.de', hand: 'von Hand eingetragen', demo: 'Beispielwert' } as const
const sunday = (mon: string) => { const d = new Date(`${mon}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + 6); return d.toISOString().slice(0, 10) }
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

/** Übersicht: VEZG-Ferkelpreis der aktuellen Woche mit Veränderung zur Vorwoche */
export function PigPriceCard({ ctx }: { ctx: Ctx }) {
  const [open, setOpen] = useState(false)
  const list = [...(ctx.data.pigPrices ?? [])].sort((a, b) => a.week_from.localeCompare(b.week_from))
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
          {cur && <div className="muted small">Woche {fmtDate(cur.week_from).slice(0, 6)}–{fmtDate(sunday(cur.week_from))} · {SOURCE[cur.source]}{stale ? ' · nicht aktuell' : ''}</div>}
        </div>
        <button className="link" onClick={() => setOpen(true)}>{cur ? 'Verlauf' : 'Eintragen'}</button>
      </div>
      {open && <PigPriceSheet ctx={ctx} onClose={() => setOpen(false)} />}
    </section>
  )
}

function PigPriceSheet({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const { api, reload, data } = ctx
  const [week, setWeek] = useState(mondayOf(today()))
  const [price, setPrice] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const list = [...(data.pigPrices ?? [])].sort((a, b) => b.week_from.localeCompare(a.week_from))
  const save = async () => {
    setBusy(true)
    await api.savePigPrice({ week_from: mondayOf(week), price_eur: price!, source: 'hand', created_by: api.userName })
    await reload(); setPrice(null); setBusy(false)
  }
  return (
    <Sheet title="Ferkelpreis VEZG" onClose={onClose}>
      <p className="hint">{api.mode === 'local' ? 'Der Server im Betrieb liest den Preis alle 6 Stunden von vezg.de ab. ' : ''}Von Hand Eingetragenes hat Vorrang. Quelle: VEZG, Ferkel 25 kg / 200er Gruppe.</p>
      <h3>Preis eintragen</h3>
      <label>Woche ab<input type="date" value={week} onChange={(e) => setWeek(e.target.value)} /></label>
      <NumberField label="Preis" unit="€/Stück" value={price} onChange={setPrice} />
      <button className="primary wide" disabled={!price || price <= 0 || busy} onClick={save}>Speichern</button>
      <h3>Verlauf</h3>
      {list.length === 0 ? <p className="muted">Noch keine Preise.</p> : (
        <ul className="list">
          {list.map((p, i) => {
            const before = list[i + 1]
            const d = before ? p.price_eur - before.price_eur : null
            return (
              <li key={p.id} className="row">
                <div><div className="row-title">Woche ab {fmtDate(p.week_from)}</div><div className="muted small">{SOURCE[p.source]}{p.created_by ? ` · ${p.created_by}` : ''}</div></div>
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
      <p className="muted small">Quelle: <a href="https://www.vezg.de/preisinfo-ferkel.html" target="_blank" rel="noreferrer">vezg.de Preisinfo Ferkel</a></p>
    </Sheet>
  )
}
