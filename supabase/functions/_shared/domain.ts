// Reine Rechenlogik ohne Abhängigkeiten. Wird per `npm run sync-shared` auch in die
// Supabase-Edge-Function kopiert, damit Server und App gleich rechnen.

export interface DSilo { id: string; capacity_kg: number; reorder_threshold_kg: number; lead_time_days: number }
export interface DData {
  deliveries: { silo_id: string; delivered_at: string; amount_kg: number }[]
  mixes: { mixed_at: string; components: { silo_id: string; kg: number }[]; feed_alt_kg: number; feed_neu_kg: number }[]
  corrections: { silo_id: string; measured_at: string; measured_kg: number }[]
}

const DAY = 86_400_000
const t = (iso: string) => new Date(iso).getTime()

/** Bestand = letzte Inventur + Lieferungen danach − Entnahmen in den Mischer danach. */
export function stockAt(siloId: string, data: DData, at: number = Date.now()): number {
  const corr = data.corrections
    .filter((c) => c.silo_id === siloId && t(c.measured_at) <= at)
    .sort((a, b) => t(a.measured_at) - t(b.measured_at))
    .pop()
  const start = corr ? t(corr.measured_at) : -Infinity
  const base = corr ? corr.measured_kg : 0
  const delivered = data.deliveries
    .filter((d) => d.silo_id === siloId && t(d.delivered_at) > start && t(d.delivered_at) <= at)
    .reduce((s, d) => s + d.amount_kg, 0)
  let used = 0
  for (const m of data.mixes) {
    const mt = t(m.mixed_at)
    if (mt <= start || mt > at) continue
    for (const c of m.components) if (c.silo_id === siloId) used += c.kg
  }
  return Math.max(0, base + delivered - used)
}

/** Ø Tagesverbrauch aus den Entnahmen der letzten `windowDays` Tage. Liegen erst weniger
 *  Tage Daten vor, wird nur über den vorhandenen Zeitraum gemittelt (mind. 1 Tag). */
export function avgDailyUsage(siloId: string, data: DData, windowDays: number, now: number = Date.now()): number {
  const from = now - windowDays * DAY
  let used = 0
  let first = Infinity
  for (const m of data.mixes) {
    const mt = t(m.mixed_at)
    if (mt < from || mt > now) continue
    for (const c of m.components) {
      if (c.silo_id !== siloId) continue
      used += c.kg
      first = Math.min(first, mt)
    }
  }
  if (used === 0) return 0
  const days = Math.max(1, (now - first) / DAY)
  return used / days
}

export interface Forecast {
  stockKg: number
  avgDailyKg: number
  daysLeft: number | null
  emptyDate: Date | null
  orderByDate: Date | null
  needsOrderNow: boolean
  belowThreshold: boolean
}

export function forecast(silo: DSilo, data: DData, windowDays: number, now: number = Date.now()): Forecast {
  const stock = stockAt(silo.id, data, now)
  const avg = avgDailyUsage(silo.id, data, windowDays, now)
  const belowThreshold = stock <= silo.reorder_threshold_kg
  if (avg <= 0) {
    return { stockKg: stock, avgDailyKg: 0, daysLeft: null, emptyDate: null,
             orderByDate: belowThreshold ? new Date(now) : null, needsOrderNow: belowThreshold, belowThreshold }
  }
  const daysLeft = stock / avg
  const empty = now + daysLeft * DAY
  const thresholdAt = now + (Math.max(0, stock - silo.reorder_threshold_kg) / avg) * DAY
  const leadAt = empty - silo.lead_time_days * DAY
  const orderBy = Math.min(thresholdAt, leadAt)
  return { stockKg: stock, avgDailyKg: avg, daysLeft, emptyDate: new Date(empty),
           orderByDate: new Date(orderBy), needsOrderNow: orderBy <= now, belowThreshold }
}

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Gefütterte Menge pro Tag und Stall der letzten `days` Tage (inkl. heute). */
export function dailyPerStable(data: DData, days: number, now: Date = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1))
  const rows: { day: string; label: string; alt: number; neu: number }[] = []
  const idx = new Map<string, number>()
  for (let i = 0; i < days; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
    idx.set(dayKey(d), rows.length)
    rows.push({ day: dayKey(d), label: `${d.getDate()}.${d.getMonth() + 1}.`, alt: 0, neu: 0 })
  }
  for (const m of data.mixes) {
    const i = idx.get(dayKey(new Date(m.mixed_at)))
    if (i === undefined) continue
    rows[i].alt += m.feed_alt_kg || 0
    rows[i].neu += m.feed_neu_kg || 0
  }
  return rows
}

export function kgText(kg: number): string {
  if (Math.abs(kg) >= 1000) return (kg / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + ' t'
  return Math.round(kg).toLocaleString('de-DE') + ' kg'
}
