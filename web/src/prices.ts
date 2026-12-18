// Ferkelpreise (Einkauf 8 kg, Verkauf 25 kg) und Futterkosten, mit allen Zu- und Abschlägen und MwSt.
import type { AnimalEvent, Batch, FarmData, Mix, PigPrice, PigPriceKind, PriceSettings } from './types'

export function defaultPrices(viewer?: string): PriceSettings {
  return {
    viewers: viewer ? [viewer] : [],
    vat_pct: 7,
    buy: { base_kg: 8, below_per_kg: 1, above_per_kg: 0, quality: 17.25, source: 'hand', derived_diff: 0 },
    sell: { base_kg: 25, band_per_kg: 1.2, band_to_kg: 30, above_per_kg: 0.75, below_per_kg: 0, quality: 17.5, welfare: 4.5 },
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
const eur = (n: number) => n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €'
const kg = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 2 }) + ' kg'

function finish(basis: PriceBasis | null, count: number, weightKg: number | null, lines: PriceLine[], vatPct: number): PigCalc {
  const netPerPig = r2(lines.reduce((a, l) => a + l.eur, 0))
  const vatPerPig = r2(netPerPig * vatPct / 100)
  const grossPerPig = r2(netPerPig + vatPerPig)
  const netTotal = r2(netPerPig * count)
  const vatTotal = r2(netTotal * vatPct / 100)
  return { basis, count, weightKg, lines, netPerPig, vatPerPig, grossPerPig, netTotal, vatTotal, grossTotal: r2(netTotal + vatTotal) }
}

/** Einkauf eines Durchgangs: Basispreis 8 kg, Gewichtsab-/zuschlag, Qualitätszuschlag, MwSt. */
export function buyCalc(batch: Pick<Batch, 'start_date' | 'animal_count' | 'start_weight_kg'>, data: Pick<FarmData, 'pigPrices' | 'prices'>): PigCalc {
  const s = data.prices.buy
  const basis = buyBaseAt(data, batch.start_date)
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
  return finish(basis, batch.animal_count, w, lines, data.prices.vat_pct)
}

/** Verkauf: VEZG 25 kg, Gewichtszuschlag gestaffelt, Qualitäts- und Tierwohlzuschlag, MwSt. */
export function sellCalc(e: Pick<AnimalEvent, 'event_date' | 'count' | 'weight_kg'>, data: Pick<FarmData, 'pigPrices' | 'prices'>): PigCalc {
  const s = data.prices.sell
  const basis = priceAt(data.pigPrices, 'kg25', e.event_date)
  const w = e.weight_kg && e.count ? e.weight_kg / e.count : null
  const lines: PriceLine[] = []
  lines.push({ label: `VEZG-Notierung ${kg(s.base_kg)}`, detail: basis ? basisText(basis) : 'kein Preis erfasst', eur: basis?.price ?? 0 })
  if (w != null && w > s.base_kg) {
    const band = Math.min(w, s.band_to_kg) - s.base_kg
    if (band > 0 && s.band_per_kg) lines.push({ label: `Gewichtszuschlag ${num0(s.base_kg)}–${num0(s.band_to_kg)} kg`, detail: `${kg(r2(band))} × ${eur(s.band_per_kg)}`, eur: r2(band * s.band_per_kg) })
    const over = w - s.band_to_kg
    if (over > 0 && s.above_per_kg) lines.push({ label: `Gewichtszuschlag über ${num0(s.band_to_kg)} kg`, detail: `${kg(r2(over))} × ${eur(s.above_per_kg)}`, eur: r2(over * s.above_per_kg) })
  } else if (w != null && w < s.base_kg && s.below_per_kg) {
    const d = s.base_kg - w
    lines.push({ label: 'Gewichtsabzug', detail: `${kg(r2(d))} unter ${kg(s.base_kg)} × ${eur(s.below_per_kg)}`, eur: -r2(d * s.below_per_kg) })
  }
  if (s.quality) lines.push({ label: 'Qualitätszuschlag', eur: s.quality })
  if (s.welfare) lines.push({ label: 'Tierwohlzuschlag', eur: s.welfare })
  return finish(basis, e.count, w, lines, data.prices.vat_pct)
}

const num0 = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 1 })
const fmtD = (iso: string) => { const [y, m, d] = iso.split('-'); return `${d}.${m}.${y}` }
export function basisText(b: PriceBasis) {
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
