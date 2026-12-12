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

// ───────────────────────── Wachstumsbasierte Prognose ─────────────────────────
// Jeder Stall wird in Durchgängen belegt (Einstalldatum + Tierzahl). Eine Futterkurve gibt je
// Haltungswoche die Aufnahme in kg pro Tier und Tag an. Ohne neuen Eintrag wird angenommen,
// dass alle `cycle_days` Tage ein neuer Durchgang mit gleicher Tierzahl kommt.
// Die Kurve wird mit dem tatsächlich gefütterten Verbrauch abgeglichen (Korrekturfaktor).

export type StableId = 'alt' | 'neu'
export interface DBatch { stable: StableId; start_date: string; animal_count: number }
export interface GrowthSettings {
  curve: number[]          // kg pro Tier und Tag, Index 0 = Woche 1
  duration_days: number    // Haltungsdauer pro Durchgang
  cycle_days: number       // Abstand zwischen zwei Einstallungen
}
// Ferkelaufzucht ab ca. 7 kg, 7,5 Wochen Haltung (ca. 7 → 30 kg, Futterverwertung ~1:1,6),
// danach 3 Tage Reinigung bis zur nächsten Einstallung im 8-Wochen-Rhythmus.
export const DEFAULT_GROWTH: GrowthSettings = {
  curve: [0.2, 0.35, 0.5, 0.65, 0.8, 0.95, 1.1, 1.2],
  duration_days: 53,
  cycle_days: 56,
}

const startOfDay = (ms: number) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime() }
const dateMs = (s: string) => new Date(s.length === 10 ? `${s}T00:00:00` : s).getTime()

/** Aufnahme pro Tier an Haltungstag `day` (0-basiert), linear zwischen den Wochenmitten. */
export function intakePerAnimal(curve: number[], day: number, durationDays: number): number {
  if (day < 0 || day >= durationDays || curve.length === 0) return 0
  const w = day / 7 - 0.5
  const i = Math.max(0, Math.min(curve.length - 1, Math.floor(w)))
  const j = Math.min(curve.length - 1, i + 1)
  const f = Math.max(0, Math.min(1, w - i))
  return curve[i] + (curve[j] - curve[i]) * (w < 0 ? 0 : f)
}

/** Aktiver Durchgang eines Stalls an einem Tag (eingetragen oder fortgeschrieben). */
export function activeBatch(stable: StableId, batches: DBatch[], day: number, g: GrowthSettings) {
  const list = batches.filter((b) => b.stable === stable).sort((a, b) => dateMs(a.start_date) - dateMs(b.start_date))
  const known = list.filter((b) => dateMs(b.start_date) <= day).pop()
  if (!known) return null
  let start = dateMs(known.start_date)
  let projected = false
  // Über den letzten bekannten Durchgang hinaus im Rhythmus fortschreiben
  const nextKnown = list.find((b) => dateMs(b.start_date) > start)
  while (start + g.cycle_days * DAY <= day && (!nextKnown || start + g.cycle_days * DAY < dateMs(nextKnown.start_date))) {
    start += g.cycle_days * DAY
    projected = true
  }
  const dayInBatch = Math.floor((startOfDay(day) - startOfDay(start)) / DAY)
  if (dayInBatch >= g.duration_days) return { start, dayInBatch, animals: 0, projected, empty: true }
  return { start, dayInBatch, animals: known.animal_count, projected, empty: false }
}

/** Erwarteter Tagesbedarf eines Stalls laut Kurve (ohne Korrekturfaktor). */
export function expectedStableDemand(stable: StableId, batches: DBatch[], day: number, g: GrowthSettings): number {
  const b = activeBatch(stable, batches, day, g)
  if (!b || b.empty) return 0
  return b.animals * intakePerAnimal(g.curve, b.dayInBatch, g.duration_days)
}

/** Verhältnis Ist-Fütterung zu Kurve der letzten `days` Tage, auf 0,6–1,6 begrenzt. */
export function calibrationFactor(stable: StableId, data: DData, batches: DBatch[], g: GrowthSettings, days: number, now = Date.now()): number {
  let actual = 0, expected = 0
  const today = startOfDay(now)
  for (let i = 1; i <= days; i++) {
    const day = today - i * DAY
    expected += expectedStableDemand(stable, batches, day, g)
  }
  const from = today - days * DAY
  for (const m of data.mixes) {
    const mt = t(m.mixed_at)
    if (mt < from || mt >= today) continue
    actual += stable === 'alt' ? m.feed_alt_kg || 0 : m.feed_neu_kg || 0
  }
  if (expected <= 0 || actual <= 0) return 1
  return Math.max(0.6, Math.min(1.6, actual / expected))
}

/** Anteil eines Silos an den Entnahmen der letzten `days` Tage (für die Aufteilung des Bedarfs). */
export function siloShare(siloId: string, siloIds: string[], data: DData, days: number, now = Date.now()): number {
  const from = now - days * DAY
  let mine = 0, all = 0
  for (const m of data.mixes) {
    if (t(m.mixed_at) < from || t(m.mixed_at) > now) continue
    for (const c of m.components) { all += c.kg; if (c.silo_id === siloId) mine += c.kg }
  }
  return all > 0 ? mine / all : 1 / Math.max(1, siloIds.length)
}

export interface GrowthForecast extends Forecast {
  method: 'wachstum' | 'durchschnitt'
  /** Tagesweise Prognose: Bestand am Ende des Tages, ab heute */
  series: { day: number; stockKg: number; demandKg: number }[]
}

/** Prognose per Tagessimulation mit Wachstumskurve. Ohne Durchgänge: Durchschnittsmethode. */
export function growthForecast(silo: DSilo, allSiloIds: string[], data: DData, batches: DBatch[], g: GrowthSettings,
                               windowDays: number, now = Date.now(), horizonDays = 120): GrowthForecast {
  const simple = forecast(silo, data, windowDays, now)
  if (batches.length === 0) {
    const series = []
    for (let i = 0; i <= Math.min(horizonDays, Math.ceil(simple.daysLeft ?? 0) + 1); i++)
      series.push({ day: startOfDay(now) + i * DAY, stockKg: Math.max(0, simple.stockKg - simple.avgDailyKg * i), demandKg: simple.avgDailyKg })
    return { ...simple, method: 'durchschnitt', series }
  }
  const stables: StableId[] = ['alt', 'neu']
  const factor = Object.fromEntries(stables.map((s) => [s, calibrationFactor(s, data, batches, g, Math.min(windowDays, 7), now)]))
  const share = siloShare(silo.id, allSiloIds, data, windowDays, now)
  let stock = simple.stockKg
  const today = startOfDay(now)
  const series: GrowthForecast['series'] = []
  let emptyAt: number | null = null
  let thresholdAt: number | null = stock <= silo.reorder_threshold_kg ? now : null
  // Heute anteilig (Rest des Tages), danach volle Tage
  for (let i = 0; i <= horizonDays; i++) {
    const day = today + i * DAY
    const demand = stables.reduce((s, st) => s + expectedStableDemand(st, batches, day, g) * factor[st], 0) * share
    const portion = i === 0 ? Math.max(0, (today + DAY - now) / DAY) : 1
    const use = demand * portion
    const before = stock
    stock = Math.max(0, stock - use)
    const dayStart = i === 0 ? now : day
    if (thresholdAt === null && stock <= silo.reorder_threshold_kg && use > 0)
      thresholdAt = dayStart + ((before - silo.reorder_threshold_kg) / use) * (portion * DAY)
    if (emptyAt === null && stock <= 0 && use > 0) emptyAt = dayStart + (before / use) * (portion * DAY)
    series.push({ day, stockKg: stock, demandKg: demand })
    if (emptyAt !== null && i > 0) break
  }
  const avgNext7 = series.slice(1, 8).reduce((s, r) => s + r.demandKg, 0) / Math.max(1, Math.min(7, series.length - 1))
  const leadAt = emptyAt !== null ? emptyAt - silo.lead_time_days * DAY : null
  const orderBy = [thresholdAt, leadAt].filter((x): x is number => x !== null)
  const orderByMs = orderBy.length ? Math.min(...orderBy) : null
  return {
    stockKg: simple.stockKg,
    avgDailyKg: avgNext7,
    daysLeft: emptyAt !== null ? (emptyAt - now) / DAY : null,
    emptyDate: emptyAt !== null ? new Date(emptyAt) : null,
    orderByDate: orderByMs !== null ? new Date(orderByMs) : null,
    needsOrderNow: orderByMs !== null && orderByMs <= now,
    belowThreshold: simple.belowThreshold,
    method: 'wachstum',
    series,
  }
}
