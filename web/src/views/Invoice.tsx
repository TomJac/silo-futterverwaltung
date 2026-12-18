import { useMemo, useState } from 'react'
import type { Ctx } from '../App'
import type { AnimalEvent } from '../types'
import { DEFAULT_INVOICE, invoiceFor } from '../prices'
import { Sheet, fmtDate } from './ui'

const eur = (n: number) => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'
const qty = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 2 })
const today = () => new Date().toLocaleDateString('sv-SE')

/** Rechnungsvorlage zu einem Verkauf: ansehen, Nummer und Käufer anpassen, drucken oder als PDF speichern */
export function InvoiceSheet({ ctx, event: e, onClose }: { ctx: Ctx; event: AnimalEvent; onClose: () => void }) {
  const { data, api, reload } = ctx
  const inv = data.prices.invoice ?? DEFAULT_INVOICE
  const proposed = `${inv.prefix}${String(inv.next_no).padStart(3, '0')}`
  const [no, setNo] = useState(e.invoice_no ?? proposed)
  const [date, setDate] = useState(e.invoice_date ?? today())
  const [buyer, setBuyer] = useState(e.invoice_address ?? e.partner ?? '')
  const [busy, setBusy] = useState(false)
  const r = useMemo(() => invoiceFor(e, data), [e, data])
  const stable = { alt: 'Alter Stall', neu: 'Neuer Stall', tenne: 'Tenne' }[e.stable as string] ?? ''

  const save = async () => {
    await api.updateEvent({ ...e, invoice_no: no.trim() || null, invoice_date: date, invoice_address: buyer.trim() || null, edited_by: api.userName })
    // neue Nummer vergeben: Zähler weiterzählen
    if (!e.invoice_no && no.trim() === proposed) await api.updatePrices({ ...data.prices, invoice: { ...inv, next_no: inv.next_no + 1 } })
    await reload()
  }
  const print = async () => {
    setBusy(true)
    await save()
    document.body.classList.add('print-invoice')
    const done = () => { document.body.classList.remove('print-invoice'); window.removeEventListener('afterprint', done) }
    window.addEventListener('afterprint', done)
    setTimeout(() => { window.print(); setTimeout(done, 1000) }, 50)
    setBusy(false)
  }

  return (
    <Sheet title="Rechnung Verkauf" onClose={onClose} footer={
      <div className="actions" style={{ width: '100%' }}>
        <button disabled={busy} onClick={async () => { setBusy(true); await save(); setBusy(false); onClose() }}>Speichern</button>
        <button className="primary" disabled={busy || !no.trim()} onClick={print}>Drucken / PDF</button>
      </div>}>
      <div className="invoice-form">
        <label>Rechnungsnummer<input value={no} onChange={(x) => setNo(x.target.value)} /></label>
        <label>Rechnungsdatum<input type="date" value={date} onChange={(x) => setDate(x.target.value)} /></label>
        <label>Käufer (Name und Anschrift)<textarea rows={4} value={buyer} onChange={(x) => setBuyer(x.target.value)} /></label>
        {!inv.seller.trim() && <p className="warn-text small">Absender, Steuernummer und Bankverbindung fehlen noch. Trage sie unter Einstellungen › Preise › Rechnung ein.</p>}
        {r.avgKg == null && <p className="warn-text small">Zum Verkauf ist kein Gewicht erfasst: ohne Gewichtszuschläge gerechnet.</p>}
        {!r.basis && <p className="warn-text small">Kein VEZG-Preis für diese Woche erfasst.</p>}
      </div>

      <article className="invoice-doc" aria-label="Rechnungsvorlage">
        <div className="inv-top">
          <div className="inv-seller">{inv.seller.trim() ? inv.seller.split('\n').map((l, i) => <div key={i}>{l}</div>) : <span className="muted">Absender</span>}</div>
          <div className="inv-meta">
            <div><span>Rechnung Nr.</span><strong>{no || '–'}</strong></div>
            <div><span>Datum</span>{fmtDate(date)}</div>
            <div><span>Lieferdatum</span>{fmtDate(e.event_date)}</div>
          </div>
        </div>
        <div className="inv-buyer">{buyer.trim() ? buyer.split('\n').map((l, i) => <div key={i}>{l}</div>) : <span className="muted">Käufer</span>}</div>
        <h2>Rechnung</h2>
        <p>Lieferung von {qty(e.count)} Ferkeln{r.avgKg != null ? `, Gesamtgewicht ${qty(e.weight_kg ?? 0)} kg (Ø ${qty(Math.round(r.avgKg * 10) / 10)} kg je Tier)` : ''}{stable ? `, ${stable}` : ''}.</p>
        <table className="inv-table">
          <thead><tr><th>Pos.</th><th>Bezeichnung</th><th className="num">Menge</th><th>Einheit</th><th className="num">Einzelpreis</th><th className="num">Betrag</th></tr></thead>
          <tbody>
            {r.lines.map((l) => (
              <tr key={l.pos}><td>{l.pos}</td><td>{l.text}</td><td className="num">{qty(l.qty)}</td><td>{l.unit}</td><td className="num">{eur(l.price)}</td><td className="num">{eur(l.amount)}</td></tr>
            ))}
          </tbody>
          <tfoot>
            <tr><td colSpan={5}>Summe netto</td><td className="num">{eur(r.net)}</td></tr>
            <tr><td colSpan={5}>zzgl. MwSt. {qty(r.vatPct)} %</td><td className="num">{eur(r.vat)}</td></tr>
            <tr className="total"><td colSpan={5}>Rechnungsbetrag</td><td className="num">{eur(r.gross)}</td></tr>
          </tfoot>
        </table>
        <p className="small">Basispreis: VEZG-Ferkelnotierung {qty(data.prices.sell.base_kg)} kg, 200er Gruppe{r.basis ? `, Woche ab ${fmtDate(r.basis.week_from)}` : ''}.</p>
        <div className="inv-foot small">
          {inv.tax_no && <div>Steuernummer: {inv.tax_no}</div>}
          {(inv.iban || inv.bank) && <div>Bankverbindung: {[inv.bank, inv.iban && `IBAN ${inv.iban}`].filter(Boolean).join(' · ')}</div>}
          <div>Zahlbar ohne Abzug. Bitte bei Zahlung die Rechnungsnummer angeben.</div>
        </div>
      </article>
    </Sheet>
  )
}
