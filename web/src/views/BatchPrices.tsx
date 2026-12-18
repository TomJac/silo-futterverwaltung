import { useMemo, useState } from 'react'
import type { Ctx } from '../App'
import type { BatchReport } from '../report'
import { basisText, costsOf, buyCalc, feedCost, forecastResult, sameNotationResult, sellCalc, type PigCalc } from '../prices'
import { kgText } from '../domain'
import { fmtDate } from './ui'
import { InvoiceSheet } from './Invoice'
import type { AnimalEvent } from '../types'

const eur = (n: number) => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'
const num = (n: number, d = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d })

/** Rechnung Zeile für Zeile: Einzelpreis je Ferkel und Gesamtbetrag */
function CalcTable({ c, vat, what }: { c: PigCalc; vat: number; what: string }) {
  const sign = (n: number, k: number) => (n < 0 ? '−' : k ? '+' : '')
  return (
    <table className="calc">
      <thead><tr><th></th><th className="num">je Ferkel</th><th className="num">gesamt<div className="muted small">{num(c.count)} Ferkel</div></th></tr></thead>
      <tbody>
        {c.lines.map((l, k) => (
          <tr key={k}><td>{l.label}{l.detail && <div className="muted small">{l.detail}</div>}</td><td className="num">{sign(l.eur, k)}{eur(Math.abs(l.eur))}</td><td className="num">{sign(l.eur, k)}{eur(Math.abs(l.eur * c.count))}</td></tr>
        ))}
        <tr className="sum"><td>{what} netto</td><td className="num">{eur(c.netPerPig)}</td><td className="num">{eur(c.netTotal)}</td></tr>
        <tr><td>+ MwSt. {num(vat, 1)} %</td><td className="num">{eur(c.vatPerPig)}</td><td className="num">{eur(c.vatTotal)}</td></tr>
        <tr className="total"><td>{what} brutto</td><td className="num">{eur(c.grossPerPig)}</td><td className="num">{eur(c.grossTotal)}</td></tr>
      </tbody>
    </table>
  )
}

/** Preise eines Durchgangs: Einkauf, Verkäufe, Futterkosten und Ergebnis (nur für berechtigte Personen) */
export function BatchPrices({ ctx, r }: { ctx: Ctx; r: BatchReport }) {
  const { data } = ctx
  const vat = data.prices.vat_pct
  const [open, setOpen] = useState<string | null>(null)
  const [invoice, setInvoice] = useState<AnimalEvent | null>(null)
  const buy = useMemo(() => buyCalc(r.batch, data), [r.batch, data])
  const sales = useMemo(() => r.sales.map((e) => ({ e, c: sellCalc(e, data) })), [r.sales, data])
  const feed = useMemo(() => feedCost(r.feed.bookings, data), [r.feed.bookings, data])
  const sellNet = sales.reduce((a, x) => a + x.c.netTotal, 0)
  const sold = sales.reduce((a, x) => a + x.e.count, 0)
  const costs = costsOf(data.prices)
  const pigs = r.batch.animal_count
  const vetCost = Math.round(pigs * costs.vet_per_pig * 100) / 100
  const otherCost = Math.round(pigs * costs.other_per_pig * 100) / 100
  const powerCost = Math.round(pigs * costs.power_per_pig * 100) / 100
  const gasCost = Math.round(pigs * costs.gas_per_pig * 100) / 100
  const resNet = sellNet - buy.netTotal - feed.net - vetCost - otherCost - powerCost - gasCost
  const toggle = (k: string) => setOpen(open === k ? null : k)
  const same = useMemo(() => sameNotationResult(r, data), [r, data])
  const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })()
  const fc = useMemo(() => forecastResult(r, data, today), [r, data, today])
  return (
    <div className="batch-prices">
      <h3>Preise und Ergebnis{r.running && <span className="badge plan">vorläufig</span>}</h3>
      <table className="calc overview">
        <tbody>
          <tr><td>Verkauf ({num(sold)} Ferkel)</td><td className="num">{eur(sellNet)}</td></tr>
          <tr><td>− Einkauf ({num(buy.count)} Ferkel)</td><td className="num">{eur(buy.netTotal)}</td></tr>
          <tr><td>− Futter ({kgText(r.feed.kg)})</td><td className="num">{eur(feed.net)}</td></tr>
          {vetCost > 0 && <tr><td>− Tierarzt pauschal<div className="muted small">{num(pigs)} Ferkel × {eur(costs.vet_per_pig)}</div></td><td className="num">{eur(vetCost)}</td></tr>}
          {powerCost > 0 && <tr><td>− Strom pauschal<div className="muted small">{num(pigs)} Ferkel × {eur(costs.power_per_pig)}</div></td><td className="num">{eur(powerCost)}</td></tr>}
          {gasCost > 0 && <tr><td>− Gas pauschal<div className="muted small">{num(pigs)} Ferkel × {eur(costs.gas_per_pig)}</div></td><td className="num">{eur(gasCost)}</td></tr>}
          {otherCost > 0 && <tr><td>− Sonstige Kosten pauschal<div className="muted small">{num(pigs)} Ferkel × {eur(costs.other_per_pig)}</div></td><td className="num">{eur(otherCost)}</td></tr>}
          <tr className="total"><td>Ergebnis netto{sold > 0 && <div className="muted small">{eur(resNet / sold)} je verkauftem Ferkel</div>}</td><td className={`num ${resNet < 0 ? 'danger-text' : ''}`}>{eur(resNet)}</td></tr>
        </tbody>
      </table>
      {r.running && <p className="hint">Der Durchgang läuft noch: Verkauf und Futter zählen bis heute.</p>}

      {fc && (
        <>
          <h3>Prognose: Rest heute verkauft</h3>
          <table className="calc overview forecast">
            <tbody>
              <tr><td>Bisheriges Ergebnis netto<div className="muted small">{num(sold)} Ferkel verkauft</div></td><td className="num">{eur(fc.actualNet)}</td></tr>
              <tr><td>+ Verkauf der übrigen {num(fc.rest)} Ferkel<div className="muted small">à ca. {num(fc.weightKg, 1)} kg (geschätzt) · {eur(fc.calc.netPerPig)} je Ferkel{fc.calc.basis ? ` · VEZG ${eur(fc.calc.basis.price)}` : ''}</div></td><td className="num">{eur(fc.restSell)}</td></tr>
              <tr className="total"><td>Ergebnis netto (Prognose)<div className="muted small">{eur(fc.perPig)} je Ferkel bei {num(fc.total)} Ferkeln</div></td><td className={`num ${fc.net < 0 ? 'danger-text' : ''}`}>{eur(fc.net)}</td></tr>
            </tbody>
          </table>
          <p className="hint">Angenommen: Die übrigen Ferkel werden heute mit dem aktuellen Gewicht aus der Wachstumskurve zur aktuellen Notierung verkauft. Futter und Pauschalen bleiben wie bisher.</p>
        </>
      )}

      {sold > 0 && same.startBasis && (
        <>
          <h3>Bei gleicher Notierung wie zum Einkauf</h3>
          <table className="calc overview">
            <tbody>
              <tr><td>VEZG 25 kg bei Einstallung<div className="muted small">{basisText(same.startBasis)}</div></td><td className="num">{eur(same.startBasis.price)}</td></tr>
              {same.avgSalePrice != null && <tr><td>VEZG 25 kg beim Verkauf<div className="muted small">Mittel über {num(sold)} verkaufte Ferkel</div></td><td className="num">{eur(same.avgSalePrice)}</td></tr>}
              <tr><td>Verkauf mit Notierung der Einstallung</td><td className="num">{eur(same.sellSame)}</td></tr>
              <tr className="sum"><td>Ergebnis netto bei gleicher Notierung{same.perSold != null && <div className="muted small">{eur(same.perSold)} je verkauftem Ferkel</div>}</td><td className={`num ${same.net < 0 ? 'danger-text' : ''}`}>{eur(same.net)}</td></tr>
              <tr><td>Tatsächliches Ergebnis netto</td><td className="num">{eur(same.actualNet)}</td></tr>
              <tr className="total"><td>Markteffekt<div className="muted small">{same.market >= 0 ? 'gewonnen durch Preisänderung seit dem Einkauf' : 'verloren durch Preisänderung seit dem Einkauf'}</div></td><td className={`num ${same.market < 0 ? 'danger-text' : ''}`}>{same.market >= 0 ? '+' : '−'}{eur(Math.abs(same.market))}</td></tr>
            </tbody>
          </table>
          <p className="hint">Gerechnet wird der Verkauf mit der VEZG-Notierung aus der Woche der Einstallung. Alle Zuschläge und Kosten bleiben gleich. So siehst du das Ergebnis ohne Marktbewegung.</p>
        </>
      )}

      <button className="calc-head" onClick={() => toggle('buy')} aria-expanded={open === 'buy'}>
        <span>Einkauf {fmtDate(r.batch.start_date)} · {num(buy.count)} Ferkel{buy.weightKg != null ? ` à ${num(buy.weightKg, 1)} kg · gesamt ${num(buy.weightKg * buy.count)} kg` : ''}</span><strong>{eur(buy.grossTotal)}</strong>
      </button>
      {open === 'buy' && <>
        {!buy.basis && <p className="warn-text small">Kein 8-kg-Basispreis erfasst. Trage ihn in der Übersicht unter Ferkelpreise ein.</p>}
        {buy.weightKg == null && <p className="warn-text small">Kein Einstallgewicht erfasst: ohne Gewichtsabzug gerechnet.</p>}
        <CalcTable c={buy} vat={vat} what="Einkauf" />
      </>}

      {sales.map(({ e, c }) => (
        <div key={e.id}>
          <button className="calc-head" onClick={() => toggle(e.id)} aria-expanded={open === e.id}>
            <span>Verkauf {fmtDate(e.event_date)} · {num(e.count)} Ferkel{c.weightKg != null ? ` à ${num(c.weightKg, 1)} kg · gesamt ${num(e.weight_kg ?? 0)} kg` : ''}{e.invoice_no ? ` · Rechnung ${e.invoice_no}` : ''}</span><strong>{eur(c.grossTotal)}</strong>
          </button>
          {open === e.id && <>
            {!c.basis && <p className="warn-text small">Kein VEZG-Preis erfasst.</p>}
            {c.weightKg == null && <p className="warn-text small">Ohne Verkaufsgewicht: kein Gewichtszuschlag gerechnet.</p>}
            <CalcTable c={c} vat={vat} what="Erlös" />
            <button className="primary" onClick={() => setInvoice(e)}>{e.invoice_no ? `Rechnung ${e.invoice_no} öffnen` : 'Rechnung erstellen'}</button>
          </>}
        </div>
      ))}

      <button className="calc-head" onClick={() => toggle('feed')} aria-expanded={open === 'feed'}>
        <span>Futter · {kgText(r.feed.kg)}{feed.avgEurDt ? ` · Ø ${eur(feed.avgEurDt)}/dt` : ''}</span><strong>{eur(feed.gross)}</strong>
      </button>
      {open === 'feed' && (
        <table className="calc">
          <tbody>
            {feed.bySilo.map((s) => (
              <tr key={s.siloId}><td>{s.name}<div className="muted small">{kgText(s.kg)}{s.eurDt != null ? ` × ${eur(s.eurDt)}/dt` : ' · kein Preis'}</div></td><td className="num">{eur(s.net)}</td></tr>
            ))}
            <tr className="sum"><td>Futter netto</td><td className="num">{eur(feed.net)}</td></tr>
            <tr><td>+ MwSt. {num(vat, 1)} %</td><td className="num">{eur(feed.vat)}</td></tr>
            <tr className="total"><td>Futter brutto</td><td className="num">{eur(feed.gross)}</td></tr>
            {r.stock.stocked > 0 && <tr><td className="muted small">je eingestalltem Ferkel</td><td className="num muted small">{eur(feed.gross / r.stock.stocked)}</td></tr>}
          </tbody>
        </table>
      )}
      {feed.missingKg > 1 && <p className="warn-text small">Für {kgText(feed.missingKg)} Futter ist kein Lieferpreis erfasst. Trage den Preis bei den Lieferungen ein.</p>}
      {invoice && <InvoiceSheet ctx={ctx} event={invoice} onClose={() => setInvoice(null)} />}
      <p className="hint">Futterpreis aus der jeweils letzten Lieferung ins Silo, anteilig nach der Mischung. Zusatzstoffe sind nicht enthalten.</p>
    </div>
  )
}
