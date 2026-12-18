// Import abgeschlossener Durchgänge aus der bisherigen Excel-Auswertung.
// Format: Spalte A = Beschriftung, je Durchgang eine Spalte (eine „Vorlage“-Spalte ohne Einstalldatum wird übersprungen).
// In Excel die Spalten markieren, kopieren und einfügen: das ergibt Text mit Tabulatoren.
import type { AnimalEvent, Batch, BatchStable } from './types'

export interface ImportSale { date: string | null; partner: string | null; count: number | null; weightKg: number | null; netEur: number | null; basisEur: number | null }
export interface ImportBatch {
  column: number
  header: string
  quarter: string | null
  stable: BatchStable | null
  startDate: string | null
  count: number | null
  weightKg: number | null
  buyNetEur: number | null
  buyBasisEur: number | null
  losses: number | null
  rest: number | null
  sales: ImportSale[]
  feed: { name: string; kg: number; eur_dt: number | null }[]
  vet: number | null; gas: number | null; power: number | null; other: number | null
  warnings: string[]
}

const ERR = /^#|^\?$/
/** Deutsche Zahl aus Excel: "44.914,00 €", "5980,0 kg", " -   € ", "1,1%" */
export function deNum(raw: string | undefined): number | null {
  if (raw == null) return null
  let s = raw.replace(/\u00a0/g, ' ').trim()
  if (!s || ERR.test(s)) return null
  s = s.replace(/€|kg|%|dt|Stk\.?/gi, '').replace(/\s+/g, '')
  if (!s || s === '-') return null
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.')
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}
/** "27.04.2026" oder "27.04.26" → "2026-04-27"; Excel-Seriennummer (z. B. 46139) wird ebenfalls erkannt */
export function deDate(raw: string | undefined): string | null {
  const s = (raw ?? '').trim()
  const m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{2,4})$/)
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])
    const d = new Date(Date.UTC(y, Number(m[2]) - 1, Number(m[1])))
    if (d.getUTCDate() !== Number(m[1])) return null
    return d.toISOString().slice(0, 10)
  }
  if (/^\d{5}$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Number(s) * 864e5).toISOString().slice(0, 10)
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  return null
}

const norm = (s: string | undefined) => (s ?? '').replace(/\u00a0/g, ' ').trim().toLowerCase().replace(/\s+/g, ' ')

export function parseExcelBatches(text: string): ImportBatch[] {
  const sep = text.includes('\t') ? '\t' : ';'
  const rows = text.replace(/\r/g, '').split('\n').map((l) => l.split(sep))
  const labels = rows.map((r) => norm(r[0]))
  const dateRow = labels.findIndex((l) => l === 'einstalldatum')
  if (dateRow < 0) return []
  const width = Math.max(...rows.map((r) => r.length))
  const headerRow = labels[0].startsWith('spalte') ? rows[0] : null
  const out: ImportBatch[] = []
  for (let c = 1; c < width; c++) {
    const start = deDate(rows[dateRow][c])
    if (!start) continue
    const b: ImportBatch = {
      column: c, header: headerRow?.[c]?.trim() || `Spalte ${c + 1}`, quarter: null, stable: null, startDate: start, count: null, weightKg: null,
      buyNetEur: null, buyBasisEur: null, losses: null, rest: null, sales: [], feed: [], vet: null, gas: null, power: null, other: null, warnings: [],
    }
    let section: 'ek' | 'sale' | 'sum' = 'ek'
    let sale: ImportSale | null = null
    for (let i = 0; i < rows.length; i++) {
      const l = labels[i], v = rows[i][c]?.trim() ?? ''
      if (!l) continue
      if (/^verkauf \d+$/.test(l)) {
        section = 'sale'
        sale = { date: deDate(v), partner: null, count: null, weightKg: null, netEur: null, basisEur: null }
        b.sales.push(sale)
        if (!sale.date && v) sale.date = null
        continue
      }
      if (l === 'verkauft total') { section = 'sum'; sale = null; continue }
      if (section === 'ek') {
        if (l === 'quartal') b.quarter = v || null
        else if (l === 'stall') b.stable = /^neu/i.test(v) ? 'neu' : /^alt/i.test(v) ? 'alt' : null
        else if (l === 'stückzahl') b.count = deNum(v)
        else if (l === 'gewicht') b.weightKg = deNum(v)
        else if (l === 'ek-preis (netto)') b.buyNetEur = deNum(v)
        else if (l === 'notierung') b.buyBasisEur = deNum(v)
        else if (l === 'verluste' && b.losses == null) b.losses = deNum(v)
        else if (l === 'rest') b.rest = deNum(v)
      } else if (section === 'sale' && sale) {
        if (l === 'kunde') sale.partner = v || null
        else if (l === 'stückzahl') sale.count = deNum(v)
        else if (l === 'gewicht') sale.weightKg = deNum(v)
        else if (l === 'vk-preis (netto)') sale.netEur = deNum(v)
        else if (l === 'notierung') sale.basisEur = deNum(v)
      } else if (section === 'sum') {
        const next = labels[i + 1]
        if (next === 'preis pro dt' && l !== 'preis pro dt') {
          const kg = deNum(v)
          if (kg) b.feed.push({ name: rows[i][0].trim(), kg, eur_dt: deNum(rows[i + 1][c]) })
        } else if (l === 'tierarzt') b.vet = deNum(v)
        else if (l === 'gas') b.gas = deNum(v)
        else if (l === 'strom') b.power = deNum(v)
        else if (l === 'sonstiges') b.other = deNum(v)
        else if (l === 'verluste' && b.losses == null) b.losses = deNum(v)
        else if (l === 'rest' && b.rest == null) b.rest = deNum(v)
      }
    }
    // Leere Verkaufsblöcke (Vorlage) weglassen
    b.sales = b.sales.filter((s) => s.count || s.date || s.weightKg || s.netEur)
    if (!b.stable) b.warnings.push('Stall nicht erkannt (Neu/Alt)')
    if (!b.count) b.warnings.push('Stückzahl fehlt')
    if (b.weightKg == null) b.warnings.push('Einstallgewicht fehlt')
    b.sales.forEach((s, k) => {
      const miss = [!s.date && 'Datum', !s.count && 'Stückzahl', s.weightKg == null && 'Gewicht', s.netEur == null && 'Preis'].filter(Boolean)
      if (miss.length) b.warnings.push(`Verkauf ${k + 1}: ${miss.join(', ')} fehlt`)
    })
    const sold = b.sales.reduce((a, s) => a + (s.count ?? 0), 0)
    const diff = (b.count ?? 0) - sold - (b.losses ?? 0) - (b.rest ?? 0)
    if (b.count && diff !== 0) b.warnings.push(`Tierbilanz geht nicht auf: ${diff > 0 ? `${diff} Tiere fehlen` : `${-diff} Tiere zu viel`}`)
    out.push(b)
  }
  return out
}

const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

/** Ein eingelesener Durchgang als Datensätze: Durchgang, Verkäufe, Verluste und Abschluss */
export function toRecords(b: ImportBatch, uid: () => string, user: string): { batch: Batch; events: AnimalEvent[] } {
  const id = uid()
  const st = b.stable!
  const count = Math.round(b.count ?? 0)
  const batch: Batch = {
    id, stable: st, start_date: b.startDate!, animal_count: count,
    start_weight_kg: b.weightKg && count ? b.weightKg / count : null, supplier: null, compartments: null,
    note: `Import aus Excel${b.quarter ? ` (${b.quarter})` : ''}`,
    buy_net_eur: b.buyNetEur, buy_basis_eur: b.buyBasisEur,
    feed_import: b.feed.length ? b.feed : null,
    cost_override: [b.vet, b.power, b.gas, b.other].some((x) => x != null) ? { vet: b.vet, power: b.power, gas: b.gas, other: b.other } : null,
  }
  const ev = (x: Partial<AnimalEvent> & Pick<AnimalEvent, 'event_date' | 'kind' | 'count'>): AnimalEvent =>
    ({ id: uid(), stable: st, weight_kg: null, partner: null, note: null, created_by: user, batch_id: id, ...x })
  const events: AnimalEvent[] = []
  let last = addDays(b.startDate!, 1)
  for (const s of b.sales) {
    if (!s.count) continue
    const date = s.date ?? last
    if (s.date) last = s.date
    events.push(ev({ event_date: date, kind: 'verkauf', count: Math.round(s.count), weight_kg: s.weightKg, partner: s.partner,
      price_net_eur: s.netEur, basis_eur: s.basisEur, note: s.date ? null : 'Datum fehlte im Import' }))
  }
  const lost = Math.round(b.losses ?? 0)
  if (lost > 0) events.push(ev({ event_date: last, kind: 'verlust', count: lost, note: 'Import: Verluste gesamt, Datum unbekannt' }))
  // Abgeschlossen, wenn kein Rest mehr im Stall steht; Abweichung der Tierbilanz wird beim Abschluss vermerkt
  if (!b.rest) {
    const sold = events.filter((e) => e.kind === 'verkauf').reduce((a, e) => a + e.count, 0)
    events.push(ev({ event_date: last, kind: 'abschluss', count: count - sold - lost, note: 'Import aus Excel' }))
  }
  return { batch, events }
}
