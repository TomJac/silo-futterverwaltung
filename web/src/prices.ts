// Ferkelpreise (Einkauf 8 kg, Verkauf 25 kg) und Futterkosten, mit allen Zu- und Abschlägen und MwSt.
import type { AnimalEvent, Batch, FarmData, Mix, PigPrice, PigPriceKind, PriceSettings } from './types'

export const DEFAULT_COSTS = { vet_per_pig: 0.3, other_per_pig: 1, power_per_pig: 0.4, gas_per_pig: 0.4 }
/** Pauschalen je eingestalltem Ferkel; fehlende Werte (ältere Einstellungen) mit Standard ergänzt */
export const costsOf = (p: Pick<PriceSettings, 'costs'>) => ({ ...DEFAULT_COSTS, ...(p.costs ?? {}) })

export function defaultPrices(viewer?: string): PriceSettings {
  return {
    viewers: viewer ? [viewer] : [],
    vat_pct: 7,
    buy: { base_kg: 8, below_per_kg: 1, above_per_kg: 0, quality: 17.25, source: 'hand', derived_diff: 0 },
    sell: { base_kg: 25, band_per_kg: 1.2, band_to_kg: 30, above_per_kg: 0.75, below_per_kg: 0, quality: 17.5, welfare: 4.5 },
    costs: { ...DEFAULT_COSTS },
  }
}

/** Darf diese Person Preise sehen? Ohne Auswahl: alle (damit jemand die Auswahl treffen kann). */
export const canSeePrices = (data: Pick<FarmData, 'prices'>, user: string | null | undefined) =>
  !data.prices?.viewers?.length || (!!user && data.prices.viewers.includes(user))

export const PRICE_KIND_TITLE: Record<PigPriceKind, string> = { kg25: 'VEZG 25 kg (Verkauf)', kg8: 'Basispreis 8 kg (Einkauf)' }
export const kindOf = (p: PigPrice): PigPriceKind => p.kind ?? 'kg25'

/** Montag der Woche eines Datums (yyyy-mm-dd) */
export function mondayIso(iso: string) {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}

export interface PriceBasis { price: number; week_from: string; source: string; exact: boolean; derived?: { from: number; diff: number } }

/** Notierung, die an einem Tag galt: die neueste Woche bis zu diesem Tag, sonst die älteste bekannte. */
export function priceAt(list: PigPrice[], kind: PigPriceKind, iso: string): PriceBasis | null {
  const mine = list.filter((p) => kindOf(p) === kind).sort((a, b) => a.week_from.localeCompare(b.week_from))
  if (!mine.length) return null
  const day = iso.slice(0, 10)
  const hit = [...mine].reverse().find((p) => p.week_from <= day) ?? mine[0]
  return { price: hit.price_eur, week_from: hit.week_from, source: hit.source, exact: hit.week_from === mondayIso(day) }
}

/** 8-kg-Basispreis: von Hand oder aus dem 25-kg-Preis abgeleitet */
export function buyBaseAt(data: Pick<FarmData, 'pigPrices' | 'prices'>, iso: string): PriceBasis | null {
  if (data.prices.buy.source === 'derived') {
    const b = priceAt(data.pigPrices, 'kg25', iso)
    return b && { ...b, price: b.price - data.prices.buy.derived_diff, derived: { from: b.price, diff: data.prices.buy.derived_diff } }
  }
  return priceAt(data.pigPrices, 'kg8', iso)
}

export interface PriceLine { label: string; detail?: string; eur: number }
export interface PigCalc {
  basis: PriceBasis | null
  count: number
  weightKg: number | null
  lines: PriceLine[]
  netPerPig: number
  vatPerPig: number
  grossPerPig: number
  netTotal: number
  vatTotal: number
  grossTotal: number
}

const r2 = (n: number) => Math.round(n * 100) / 100
const r4 = (n: number) => Math.round(n * 10000) / 10000
const eur = (n: number) => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'
const kg = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 2 }) + ' kg'

/** Abrechnung weicht von der Rechnung nach Notierung ab: Differenz je Tier als eigene Zeile (wie EK_Diff in der alten Excel-Auswertung) */
function actualLine(lines: PriceLine[], actualNet: number | null | undefined, count: number) {
  if (actualNet == null || !count) return
  const diff = actualNet / count - lines.reduce((a, l) => a + l.eur, 0)
  if (Math.abs(diff * count) >= 0.5) lines.push({ label: 'Abweichung laut Abrechnung', detail: `Abrechnung ${eur(actualNet)} netto`, eur: diff })
}

function finish(basis: PriceBasis | null, count: number, weightKg: number | null, lines: PriceLine[], vatPct: number): PigCalc {
  // Summe ungerundet je Tier × Anzahl: gleich wie auf der Rechnung (dort je kg gerechnet)
  const exact = lines.reduce((a, l) => a + l.eur, 0)
  const netPerPig = r2(exact)
  const vatPerPig = r2(netPerPig * vatPct / 100)
  const grossPerPig = r2(netPerPig + vatPerPig)
  const netTotal = r2(exact * count)
  const vatTotal = r2(netTotal * vatPct / 100)
  return { basis, count, weightKg, lines, netPerPig, vatPerPig, grossPerPig, netTotal, vatTotal, grossTotal: r2(netTotal + vatTotal) }
}

/** Einkauf eines Durchgangs: Basispreis 8 kg, Gewichtsab-/zuschlag, Qualitätszuschlag, MwSt. */
export function buyCalc(batch: Pick<Batch, 'start_date' | 'animal_count' | 'start_weight_kg' | 'buy_net_eur' | 'buy_basis_eur'>, data: Pick<FarmData, 'pigPrices' | 'prices'>): PigCalc {
  const s = data.prices.buy
  const basis: PriceBasis | null = batch.buy_basis_eur != null ? { price: batch.buy_basis_eur, week_from: batch.start_date, source: 'abrechnung', exact: true } : buyBaseAt(data, batch.start_date)
  const w = batch.start_weight_kg ?? null
  const lines: PriceLine[] = []
  lines.push({ label: `Basispreis ${kg(s.base_kg)}`, detail: basis ? basisText(basis) : 'kein Preis erfasst', eur: basis?.price ?? 0 })
  if (w != null && w < s.base_kg && s.below_per_kg) {
    const d = s.base_kg - w
    lines.push({ label: 'Gewichtsabzug', detail: `${kg(d)} unter ${kg(s.base_kg)} × ${eur(s.below_per_kg)}`, eur: -r2(d * s.below_per_kg) })
  } else if (w != null && w > s.base_kg && s.above_per_kg) {
    const d = w - s.base_kg
    lines.push({ label: 'Gewichtszuschlag', detail: `${kg(d)} über ${kg(s.base_kg)} × ${eur(s.above_per_kg)}`, eur: r2(d * s.above_per_kg) })
  }
  if (s.quality) lines.push({ label: 'Qualitätszuschlag', eur: s.quality })
  actualLine(lines, batch.buy_net_eur, batch.animal_count)
  return finish(basis, batch.animal_count, w, lines, data.prices.vat_pct)
}

/** Verkauf: VEZG 25 kg, Gewichtszuschlag gestaffelt, Qualitäts- und Tierwohlzuschlag, MwSt. */
/** priceDate: Notierung eines anderen Tages verwenden (z. B. der Einstallwoche) */
export function sellCalc(e: Pick<AnimalEvent, 'event_date' | 'count' | 'weight_kg' | 'price_net_eur' | 'basis_eur'>, data: Pick<FarmData, 'pigPrices' | 'prices'>, priceDate?: string): PigCalc {
  const s = data.prices.sell
  // Mit anderem Stichtag (Vergleich „gleiche Notierung“) gilt die Notierung dieses Tages und keine Abrechnung
  const actual = priceDate == null
  const basis: PriceBasis | null = actual && e.basis_eur != null ? { price: e.basis_eur, week_from: e.event_date, source: 'abrechnung', exact: true } : priceAt(data.pigPrices, 'kg25', priceDate ?? e.event_date)
  const w = e.weight_kg && e.count ? e.weight_kg / e.count : null
  const lines: PriceLine[] = []
  lines.push({ label: `VEZG-Notierung ${kg(s.base_kg)}`, detail: basis ? basisText(basis) : 'kein Preis erfasst', eur: basis?.price ?? 0 })
  if (w != null && w > s.base_kg) {
    const band = Math.min(w, s.band_to_kg) - s.base_kg
    if (band > 0 && s.band_per_kg) lines.push({ label: `Gewichtszuschlag ${num0(s.base_kg)}–${num0(s.band_to_kg)} kg`, detail: `${kg(r2(band))} × ${eur(s.band_per_kg)}`, eur: r4(band * s.band_per_kg) })
    const over = w - s.band_to_kg
    if (over > 0 && s.above_per_kg) lines.push({ label: `Gewichtszuschlag über ${num0(s.band_to_kg)} kg`, detail: `${kg(r2(over))} × ${eur(s.above_per_kg)}`, eur: r4(over * s.above_per_kg) })
  } else if (w != null && w < s.base_kg && s.below_per_kg) {
    const d = s.base_kg - w
    lines.push({ label: 'Gewichtsabzug', detail: `${kg(r2(d))} unter ${kg(s.base_kg)} × ${eur(s.below_per_kg)}`, eur: -r2(d * s.below_per_kg) })
  }
  if (s.quality) lines.push({ label: 'Qualitätszuschlag', eur: s.quality })
  if (actual) actualLine(lines, e.price_net_eur, e.count)
  if (s.welfare) lines.push({ label: 'Tierwohlzuschlag', eur: s.welfare })
  return finish(basis, e.count, w, lines, data.prices.vat_pct)
}

const num0 = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 1 })
const fmtD = (iso: string) => { const [y, m, d] = iso.split('-'); return `${d}.${m}.${y}` }
export function basisText(b: PriceBasis) {
  if (b.source === 'abrechnung') return 'laut Abrechnung (Import)'
  const src = b.source === 'vezg' ? 'VEZG' : b.source === 'rvv' ? 'VEZG über RVV' : b.source === 'hand' ? 'von Hand' : 'Beispiel'
  const der = b.derived ? ` · aus VEZG 25 kg ${eur(b.derived.from)} − ${eur(b.derived.diff)}` : ''
  return `Woche ab ${fmtD(b.week_from)} · ${src}${der}${b.exact ? '' : ' · letzter bekannter Preis'}`
}

// ───────────────────────── Futterkosten ─────────────────────────

/** Preis eines Silos zu einem Zeitpunkt: letzte Lieferung mit Preis bis dahin, sonst die erste mit Preis (€/dt netto). */
export function siloPriceAt(data: Pick<FarmData, 'deliveries'>, siloId: string, at: number): number | null {
  const ds = data.deliveries.filter((d) => d.silo_id === siloId && d.price_eur_dt != null && d.price_eur_dt > 0)
    .sort((a, b) => a.delivered_at.localeCompare(b.delivered_at))
  if (!ds.length) return null
  const hit = [...ds].reverse().find((d) => new Date(d.delivered_at).getTime() <= at) ?? ds[0]
  return hit.price_eur_dt!
}

export interface FeedCost {
  net: number
  vat: number
  gross: number
  /** € je dt im Mittel (netto) */
  avgEurDt: number | null
  bySilo: { siloId: string; name: string; kg: number; net: number; eurDt: number | null }[]
  /** Futtermenge ohne bekannten Preis */
  missingKg: number
}

/** Futterkosten aus den Futterbuchungen eines Durchgangs (anteilig an der ursprünglichen Mischung). */
export function feedCost(bookings: { mix: Mix; at: number; kg: number }[], data: Pick<FarmData, 'deliveries' | 'mixes' | 'silos' | 'prices'>): FeedCost {
  const by = new Map<string, { kg: number; net: number; priced: number }>()
  for (const b of bookings) {
    const root = (b.mix.parent_id && data.mixes.find((m) => m.id === b.mix.parent_id)) || b.mix
    const total = root.components.reduce((a, c) => a + c.kg, 0)
    const f = total > 0 ? b.kg / total : 0
    for (const c of root.components) {
      const k = c.kg * f
      const p = siloPriceAt(data, c.silo_id, b.at)
      const cur = by.get(c.silo_id) ?? { kg: 0, net: 0, priced: 0 }
      cur.kg += k
      if (p != null) { cur.net += k / 100 * p; cur.priced += k }
      by.set(c.silo_id, cur)
    }
  }
  const bySilo = [...by.entries()].map(([siloId, v]) => ({
    siloId, name: data.silos.find((s) => s.id === siloId)?.name ?? 'Silo', kg: v.kg, net: r2(v.net), eurDt: v.priced > 0 ? r2(v.net / v.priced * 100) : null,
  }))
  const net = r2(bySilo.reduce((a, s) => a + s.net, 0))
  const pricedKg = [...by.values()].reduce((a, v) => a + v.priced, 0)
  const allKg = [...by.values()].reduce((a, v) => a + v.kg, 0)
  const vat = r2(net * data.prices.vat_pct / 100)
  return { net, vat, gross: r2(net + vat), avgEurDt: pricedKg > 0 ? r2(net / pricedKg * 100) : null, bySilo, missingKg: allKg - pricedKg }
}

/** Futterkosten eines Durchgangs: Mischungen plus Futter laut Abrechnung (Import) */
export function batchFeedCost(r: { batch: Pick<Batch, 'feed_import'>; feed: { bookings: { mix: Mix; at: number; kg: number }[] } }, data: Pick<FarmData, 'deliveries' | 'mixes' | 'silos' | 'prices'>): FeedCost {
  const f = feedCost(r.feed.bookings, data)
  const imp = r.batch.feed_import ?? []
  if (!imp.length) return f
  const extra = imp.map((x) => ({ siloId: `import:${x.name}`, name: x.name, kg: x.kg, net: x.eur_dt != null ? r2(x.kg / 100 * x.eur_dt) : 0, eurDt: x.eur_dt }))
  const bySilo = [...f.bySilo, ...extra]
  const net = r2(bySilo.reduce((a, s) => a + s.net, 0))
  const priced = bySilo.filter((s) => s.eurDt != null).reduce((a, s) => a + s.kg, 0)
  const vat = r2(net * data.prices.vat_pct / 100)
  return { net, vat, gross: r2(net + vat), avgEurDt: priced > 0 ? r2(net / priced * 100) : null, bySilo, missingKg: f.missingKg + imp.filter((x) => x.eur_dt == null).reduce((a, x) => a + x.kg, 0) }
}

/** Kosten eines Durchgangs: Pauschalen je Ferkel, ersetzt durch Beträge laut Abrechnung, wenn vorhanden */
export function batchCosts(batch: Pick<Batch, 'animal_count' | 'cost_override'>, prices: Pick<PriceSettings, 'costs'>) {
  const c = costsOf(prices), o = batch.cost_override ?? {}, n = batch.animal_count
  const one = (v: number | null | undefined, per: number) => v != null ? { eur: r2(v), actual: true, per } : { eur: r2(n * per), actual: false, per }
  return { vet: one(o.vet, c.vet_per_pig), power: one(o.power, c.power_per_pig), gas: one(o.gas, c.gas_per_pig), other: one(o.other, c.other_per_pig) }
}

// ───────────────────────── Rechnung (Verkauf) ─────────────────────────

export const DEFAULT_INVOICE = { seller: '', tax_no: '', iban: '', bank: '', prefix: `RE-${new Date().getFullYear()}-`, next_no: 1 }

export interface InvoiceLine { pos: number; text: string; qty: number; unit: string; price: number; amount: number }
export interface Invoice { lines: InvoiceLine[]; net: number; vatPct: number; vat: number; gross: number; basis: PriceBasis | null; avgKg: number | null }

/** Rechnungspositionen eines Verkaufs: Basispreis, QS-Zuschlag, Gewichtszuschläge 25–30 kg und über 30 kg */
export function invoiceFor(e: Pick<AnimalEvent, 'event_date' | 'count' | 'weight_kg'>, data: Pick<FarmData, 'pigPrices' | 'prices'>): Invoice {
  const s = data.prices.sell
  const basis = priceAt(data.pigPrices, 'kg25', e.event_date)
  const n = e.count
  const w = e.weight_kg && n ? e.weight_kg / n : null
  const raw: Omit<InvoiceLine, 'pos' | 'amount'>[] = []
  raw.push({ text: `Ferkel, Basispreis VEZG ${num0(s.base_kg)} kg${basis ? ` (Woche ab ${fmtD(basis.week_from)})` : ''}`, qty: n, unit: 'Stück', price: basis?.price ?? 0 })
  if (s.quality) raw.push({ text: 'QS-Zuschlag', qty: n, unit: 'Stück', price: s.quality })
  // Tierwohlzuschlag kommt nicht auf die Rechnung (wird separat ausgezahlt), nur in der Auswertung
  if (w != null && w > s.base_kg) {
    const band = Math.min(w, s.band_to_kg) - s.base_kg
    if (band > 0 && s.band_per_kg) raw.push({ text: `Gewichtszuschlag ${num0(s.base_kg)}–${num0(s.band_to_kg)} kg`, qty: r2(band * n), unit: 'kg', price: s.band_per_kg })
    const over = w - s.band_to_kg
    if (over > 0 && s.above_per_kg) raw.push({ text: `Gewichtszuschlag > ${num0(s.band_to_kg)} kg`, qty: r2(over * n), unit: 'kg', price: s.above_per_kg })
  } else if (w != null && w < s.base_kg && s.below_per_kg) {
    raw.push({ text: `Gewichtsabzug < ${num0(s.base_kg)} kg`, qty: r2((s.base_kg - w) * n), unit: 'kg', price: -s.below_per_kg })
  }
  const lines = raw.map((l, i) => ({ ...l, pos: i + 1, amount: r2(l.qty * l.price) }))
  const net = r2(lines.reduce((a, l) => a + l.amount, 0))
  const vat = r2(net * data.prices.vat_pct / 100)
  return { lines, net, vatPct: data.prices.vat_pct, vat, gross: r2(net + vat), basis, avgKg: w }
}

/** Ergebnis eines Durchgangs (netto): Verkauf − Einkauf − Futter − Pauschalen */
export function batchResult(r: { batch: Batch; sales: AnimalEvent[]; feed: { bookings: { mix: Mix; at: number; kg: number }[] } }, data: Pick<FarmData, 'pigPrices' | 'prices' | 'deliveries' | 'mixes' | 'silos'>) {
  const buy = buyCalc(r.batch, data)
  const sell = r.sales.reduce((a, e) => a + sellCalc(e, data).netTotal, 0)
  const sold = r.sales.reduce((a, e) => a + e.count, 0)
  const feed = batchFeedCost(r, data)
  const k = batchCosts(r.batch, data.prices)
  const vet = k.vet.eur, other = k.other.eur, power = k.power.eur, gas = k.gas.eur
  const net = r2(sell - buy.netTotal - feed.net - vet - other - power - gas)
  return { sell: r2(sell), buy: buy.netTotal, feed: feed.net, vet, other, power, gas, net, sold, perSold: sold ? net / sold : null }
}

/** Was hätte der Durchgang erzielt, wenn beim Verkauf dieselbe VEZG-Notierung gegolten hätte wie bei der Einstallung?
 *  Zeigt das Ergebnis ohne Marktbewegung und den Markteffekt (tatsächlich − gleiche Notierung). */
export function sameNotationResult(r: { batch: Batch; sales: AnimalEvent[]; feed: { bookings: { mix: Mix; at: number; kg: number }[] } }, data: Pick<FarmData, 'pigPrices' | 'prices' | 'deliveries' | 'mixes' | 'silos'>) {
  const actual = batchResult(r, data)
  const startBasis = priceAt(data.pigPrices, 'kg25', r.batch.start_date)
  const sellSame = r2(r.sales.reduce((a, e) => a + sellCalc(e, data, r.batch.start_date).netTotal, 0))
  const sold = actual.sold
  const soldWeighted = sold ? r.sales.reduce((a, e) => a + (priceAt(data.pigPrices, 'kg25', e.event_date)?.price ?? 0) * e.count, 0) / sold : null
  const net = r2(actual.net - actual.sell + sellSame)
  return { startBasis, avgSalePrice: soldWeighted, sellActual: actual.sell, sellSame, net, actualNet: actual.net, market: r2(actual.net - net), perSold: sold ? net / sold : null }
}

/** Prognose: Ergebnis, wenn die noch nicht verkauften Ferkel heute mit dem aktuellen (geschätzten) Gewicht verkauft würden.
 *  Nur sinnvoll, wenn schon verkauft wurde und noch Tiere da sind. Futter und Pauschalen bleiben wie bisher. */
export function forecastResult(
  r: { batch: Batch; sales: AnimalEvent[]; feed: { bookings: { mix: Mix; at: number; kg: number }[] }; stock: { alive: number }; weightNowKg: number | null },
  data: Pick<FarmData, 'pigPrices' | 'prices' | 'deliveries' | 'mixes' | 'silos'>, today: string,
) {
  const actual = batchResult(r, data)
  const rest = r.stock.alive
  if (!actual.sold || rest <= 0 || !r.weightNowKg) return null
  const calc = sellCalc({ event_date: today, count: rest, weight_kg: r.weightNowKg * rest }, data)
  const sell = r2(actual.sell + calc.netTotal)
  const net = r2(actual.net + calc.netTotal)
  const total = actual.sold + rest
  return { rest, weightKg: r.weightNowKg, calc, restSell: calc.netTotal, sell, net, actualNet: actual.net, total, perPig: net / total }
}
