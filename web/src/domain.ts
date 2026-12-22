// Reine Rechenlogik ohne Abhängigkeiten. Wird per `npm run sync-shared` auch in die
// Supabase-Edge-Function kopiert, damit Server und App gleich rechnen.

export interface DSilo { id: string; capacity_kg: number; reorder_threshold_kg: number; lead_time_days: number }
/** Abgang aus einem Stall: Verkauf oder Verlust */
/** Abgang/Zugang: Verkauf, Verlust oder Umstallung (von `stable` nach `to_stable`, z. B. Restferkel in die Tenne) */
export interface DEvent { stable: StableId; event_date: string; kind: 'verkauf' | 'verlust' | 'umstallung' | 'abschluss'; count: number; weight_kg?: number | null; to_stable?: StableId | null; batch_id?: string | null; compartment?: number | null }

export interface DData {
  events?: DEvent[]
  batches?: DBatch[]
  deliveries: { silo_id: string; delivered_at: string; amount_kg: number }[]
  mixes: { mixed_at: string; conveyed_at?: string | null; components: { silo_id: string; kg: number }[]; feed_alt_kg: number; feed_neu_kg: number; feed_tenne_kg?: number | null; feed_alt_comps?: number[] | null; feed_neu_comps?: number[] | null; feed_alt_batch?: string | null; feed_neu_batch?: string | null }[]
  corrections: { silo_id: string; measured_at: string; measured_kg: number }[]
  /** Fassungsvermögen der Fütterungssilos (kg) */
  feedSilos?: { alt: number; neu: number }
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
  const rows: { day: string; label: string; alt: number; neu: number; tenne: number }[] = []
  const idx = new Map<string, number>()
  for (let i = 0; i < days; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
    idx.set(dayKey(d), rows.length)
    rows.push({ day: dayKey(d), label: `${d.getDate()}.${d.getMonth() + 1}.`, alt: 0, neu: 0, tenne: 0 })
  }
  for (const m of data.mixes) {
    const i = idx.get(dayKey(new Date(m.conveyed_at ?? m.mixed_at)))
    if (i === undefined) continue
    rows[i].alt += m.feed_alt_kg || 0
    rows[i].neu += m.feed_neu_kg || 0
    rows[i].tenne += m.feed_tenne_kg || 0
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

/** Alter und Neuer Stall werden in Durchgängen belegt; die Tenne nimmt Restferkel per Umstallung auf. */
export type StableId = 'alt' | 'neu' | 'tenne'
export type BatchStableId = 'alt' | 'neu'
export const BATCH_STABLE_IDS: BatchStableId[] = ['alt', 'neu']
export const ALL_STABLE_IDS: StableId[] = ['alt', 'neu', 'tenne']
/** Gefütterte Menge einer Mischung für einen Stall */
/** Zeitpunkt, an dem eine Mischung in die Fütterung gefördert wurde (ältere Einträge: Mischzeitpunkt). */
export const fedAt = (m: DData['mixes'][number]) => t(m.conveyed_at ?? m.mixed_at)
/** Mischung liegt noch im Mischer (noch keiner Fütterung zugeordnet). */
export const inMixer = (m: DData['mixes'][number]) =>
  !m.conveyed_at && (m.feed_alt_kg || 0) + (m.feed_neu_kg || 0) + (m.feed_tenne_kg || 0) <= 0
export const fedFor = (m: DData['mixes'][number], st: StableId) =>
  (st === 'alt' ? m.feed_alt_kg : st === 'neu' ? m.feed_neu_kg : m.feed_tenne_kg) || 0
/** Durchgang, auf den eine Förderung direkt gebucht wurde */
export const fedBatch = (m: DData['mixes'][number], st: StableId) =>
  (st === 'alt' ? m.feed_alt_batch : st === 'neu' ? m.feed_neu_batch : null) ?? null
/** Abteile, in die eine Förderung gezielt lief (leer = ganzer Stall) */
export const fedComps = (m: DData['mixes'][number], st: StableId) =>
  (st === 'alt' ? m.feed_alt_comps : st === 'neu' ? m.feed_neu_comps : null) ?? null
export interface DBatch { id?: string; stable: StableId; start_date: string; animal_count: number; start_weight_kg?: number | null
  /** Belegte Abteile (leer = ganzer Stall) */
  compartments?: number[] | null }
/** Liegt das Abteil im Bereich des Durchgangs? (ohne Angabe: ganzer Stall) */
export const coversCompartment = (b: DBatch, c: number | null | undefined) => !c || !b.compartments?.length || b.compartments.includes(c)
export interface GrowthSettings {
  /** Tageskurve des Futterlieferanten: kg pro Tier und Tag, Index = Aufzuchttag */
  daily?: number[]
  /** Lebendmasse in kg je Aufzuchttag (nur zur Anzeige) */
  weight?: number[]
  /** Aufzuchttag der Kurve, der dem Einstalltag entspricht (z. B. 10 ≙ 7 kg) */
  start_day?: number
  /** Selbstlernend: Kurve je Haltungstag an den tatsächlichen Verbrauch früherer Tage anpassen (Standard: an) */
  learning?: boolean
  /** Ausstallgewicht in kg am Ende der Haltungsdauer: die Gewichtskurve wird darauf gestaucht (Standard 31,5; null = Kurve unverändert) */
  exit_weight_kg?: number | null
  /** Futterverwertung (kg Futter je kg Zuwachs) für die Gewichtsschätzung aus dem Verbrauch; Standard 1,58 laut Lieferant */
  fcr?: number | null
  curve: number[]          // Wochenwerte, nur ohne Tageskurve: kg pro Tier und Tag, Index 0 = Woche 1
  duration_days: number    // Haltungsdauer pro Durchgang
  cycle_days: number       // Abstand zwischen zwei Einstallungen
}
// Futterkurve Ferkel des Futterlieferanten (Startgewicht 6 kg, 500 g/Tag, FuV 1,58), Aufzuchttag 0–49.
// Die Ferkel kommen mit ca. 7 kg (≙ Aufzuchttag 10) und bleiben 7,5 Wochen (53 Tage);
// über Tag 49 hinaus wird die Kurve mit ihrer letzten Steigung fortgeschrieben.
// Danach 3 Tage Reinigung bis zur nächsten Einstallung im 8-Wochen-Rhythmus.
export const DEFAULT_GROWTH: GrowthSettings = {
  daily: [0.21, 0.21, 0.22, 0.22, 0.23, 0.23, 0.24, 0.25, 0.27, 0.28, 0.29, 0.31, 0.32, 0.34, 0.35, 0.38, 0.40, 0.43, 0.45, 0.48,
    0.51, 0.55, 0.58, 0.62, 0.66, 0.69, 0.73, 0.77, 0.80, 0.85, 0.88, 0.93, 0.97, 1.02, 1.06, 1.10, 1.14, 1.19, 1.22, 1.27,
    1.31, 1.34, 1.38, 1.43, 1.47, 1.51, 1.56, 1.60, 1.64, 1.69],
  weight: [6.00, 6.08, 6.15, 6.23, 6.31, 6.40, 6.51, 6.62, 6.75, 6.89, 7.05, 7.24, 7.44, 7.67, 7.92, 8.19, 8.50, 8.82, 9.18, 9.56,
    9.96, 10.39, 10.85, 11.33, 11.84, 12.37, 12.93, 13.51, 14.11, 14.74, 15.38, 16.05, 16.74, 17.44, 18.17, 18.91, 19.66, 20.44, 21.22, 22.02,
    22.83, 23.65, 24.49, 25.33, 26.18, 27.03, 27.89, 28.76, 29.63, 30.51],
  start_day: 10,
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

// Kalendertage addieren (sommer-/winterzeitfest)
const addDays = (ms: number, n: number) => startOfDay(ms + n * DAY + DAY / 2)
const dayDiff = (a: number, b: number) => Math.round((startOfDay(a) - startOfDay(b)) / DAY)

/** Eine Tiergruppe im Stall: ein eingetragener oder fortgeschriebener Durchgang. */
export interface Group {
  /** Index in der nach Datum sortierten Durchgangsliste des Stalls (fortgeschriebene: -1) */
  index: number
  batch: DBatch | null
  start: number
  dayInBatch: number
  startWeight: number | null
  stocked: number
  alive: number
  projected: boolean
  /** Restferkel: Haltungsdauer überschritten, aber noch nicht alle verkauft/umgestallt */
  rest: boolean
}

const sortedBatches = (stable: StableId, batches: DBatch[]) =>
  batches.filter((b) => b.stable === stable).sort((a, b) => dateMs(a.start_date) - dateMs(b.start_date))

/** Ordnet die Tierbewegungen eines Stalls den eingetragenen Durchgängen zu.
 *  Abgänge ohne Angabe zählen zur ältesten Gruppe, die noch Tiere hat (Restferkel gehen zuerst),
 *  Zugänge per Umstallung zur jüngsten. Ergebnis: je Durchgang die Veränderungen mit Datum. */
export function assignEvents(stable: StableId, batches: DBatch[], events: DEvent[] | undefined, g: GrowthSettings) {
  const list = sortedBatches(stable, batches)
  const out = list.map(() => [] as { date: number; delta: number; e: DEvent }[])
  if (!events?.length || !list.length) return { list, out }
  const alive = list.map((b) => b.animal_count)
  const rel = events
    .filter((e) => e.stable === stable || (e.kind === 'umstallung' && e.to_stable === stable && e.stable !== stable))
    .map((e) => ({ e, d: dateMs(e.event_date) }))
    .sort((x, y) => x.d - y.d)
  for (const { e, d } of rel) {
    const cand = list.map((b, i) => i).filter((i) => dateMs(list[i].start_date) <= d)
    if (!cand.length) continue
    const incoming = e.stable !== stable
    let i = e.batch_id ? list.findIndex((b) => b.id === e.batch_id) : -1
    if (i < 0 || dateMs(list[i].start_date) > d) {
      const present = cand.filter((k) => alive[k] > 0 && dayDiff(d, dateMs(list[k].start_date)) < 2 * g.cycle_days)
      // Mit Abteil: der jüngste Durchgang, der dieses Abteil belegt
      const inComp = e.compartment ? present.filter((k) => coversCompartment(list[k], e.compartment)) : []
      if (incoming) i = cand[cand.length - 1]
      else if (inComp.length) i = inComp[inComp.length - 1]
      else i = present[0] ?? cand[cand.length - 1]
    }
    const delta = incoming ? e.count : -e.count
    alive[i] += delta
    out[i].push({ date: d, delta, e })
  }
  return { list, out }
}

/** Alle Gruppen eines Stalls an einem Tag – z. B. neue Ferkel und Restferkel des vorherigen Durchgangs. */
export function groupsAt(stable: StableId, batches: DBatch[], events: DEvent[] | undefined, day: number, g: GrowthSettings,
                         assigned = assignEvents(stable, batches, events, g)): Group[] {
  const { list, out } = assigned
  const groups: Group[] = []
  list.forEach((b, i) => {
    const start = dateMs(b.start_date)
    if (start > startOfDay(day) + DAY - 1) return
    const ev = out[i].filter((x) => x.date <= day)
    const alive = Math.max(0, b.animal_count + ev.reduce((s, x) => s + x.delta, 0))
    const dib = dayDiff(day, start)
    const startWeight = b.start_weight_kg ?? null
    const next = list[i + 1] ? dateMs(list[i + 1].start_date) : Infinity
    if (dib < g.duration_days) groups.push({ index: i, batch: b, start, dayInBatch: dib, startWeight, stocked: b.animal_count, alive, projected: false, rest: false })
    else {
      // Über die Haltungsdauer hinaus bleibt eine Gruppe nur, wenn schon ausgestallt wurde und Tiere übrig sind
      const left = ev.some((x) => x.delta < 0 && x.e.kind !== 'verlust')
      if (left && alive > 0 && dib < 2 * g.cycle_days)
        groups.push({ index: i, batch: b, start, dayInBatch: dib, startWeight, stocked: b.animal_count, alive, projected: false, rest: true })
    }
    // Im Rhythmus fortschreiben bis zum nächsten eingetragenen Durchgang
    let ps = addDays(start, g.cycle_days)
    while (ps <= day && ps < next) {
      const pd = dayDiff(day, ps)
      const following = addDays(ps, g.cycle_days)
      if (pd < g.duration_days && !(following <= day && following < next))
        groups.push({ index: -1, batch: null, start: ps, dayInBatch: pd, startWeight, stocked: b.animal_count, alive: b.animal_count, projected: true, rest: false })
      ps = following
    }
  })
  return groups.sort((a, b) => a.start - b.start)
}

/** Neueste Gruppe eines Stalls (für Anzeige und Mischplan), mit Summe aller Tiere im Stall. */
export function activeBatch(stable: StableId, batches: DBatch[], day: number, g: GrowthSettings, events?: DEvent[]) {
  const gs = groupsAt(stable, batches, events, day, g)
  const total = gs.reduce((s, x) => s + x.alive, 0)
  const main = [...gs].reverse().find((x) => !x.rest)
  if (main) return { start: main.start, dayInBatch: main.dayInBatch, animals: main.stocked, alive: main.alive, totalAlive: total,
                     projected: main.projected, empty: false, startWeight: main.startWeight, groups: gs }
  const last = sortedBatches(stable, batches).filter((b) => dateMs(b.start_date) <= day).pop()
  if (!last) return gs.length ? { start: gs[0].start, dayInBatch: gs[0].dayInBatch, animals: 0, alive: 0, totalAlive: total, projected: false, empty: true, startWeight: null, groups: gs } : null
  const start = dateMs(last.start_date)
  return { start, dayInBatch: dayDiff(day, start), animals: 0, alive: 0, totalAlive: total, projected: false, empty: true,
           startWeight: last.start_weight_kg ?? null, groups: gs }
}

/** Wert einer Tageskurve; jenseits des Endes mit der Steigung der letzten 5 Tage fortgeschrieben. */
function fromDaily(arr: number[], i: number): number {
  if (i < 0 || arr.length === 0) return 0
  if (i < arr.length) return arr[i]
  const n = arr.length - 1, k = Math.min(5, n)
  const slope = k > 0 ? (arr[n] - arr[n - k]) / k : 0
  return arr[n] + slope * (i - n)
}

/** Aufzuchttag der Kurve, an dem die Ferkel das Einstallgewicht haben (gebrochen, interpoliert). */
export function curveDayForWeight(g: GrowthSettings, kg: number | null | undefined): number {
  const w = g.weight
  if (!w?.length || !kg) return g.start_day ?? 0
  if (kg <= w[0]) return 0
  for (let i = 1; i < w.length; i++) if (w[i] >= kg) return i - 1 + (kg - w[i - 1]) / (w[i] - w[i - 1])
  const slope = (w[w.length - 1] - w[w.length - 6]) / 5
  return w.length - 1 + (kg - w[w.length - 1]) / slope
}

const atFrac = (arr: number[], x: number) => {
  const i = Math.floor(x), f = x - i
  return fromDaily(arr, i) * (1 - f) + fromDaily(arr, i + 1) * f
}

/** Aufnahme pro Tier an Haltungstag `day` – aus der Tageskurve (ab dem Einstallgewicht), sonst aus den Wochenwerten. */
export function intakeFor(g: GrowthSettings, day: number, startWeight?: number | null): number {
  if (day < 0 || day >= g.duration_days) return 0
  if (g.daily?.length) {
    // Futteraufnahme nach dem Gewicht der Tiere (bei langsamerem Wachstum als in der Lieferantenkurve entsprechend weniger)
    if (g.weight?.length && startWeight) {
      const w = weightFor(g, day, startWeight)
      if (w != null) return atFrac(g.daily, curveDayForWeight(g, w))
    }
    return atFrac(g.daily, curveDayForWeight(g, startWeight) + day)
  }
  return intakePerAnimal(g.curve, day, g.duration_days)
}

/** Aufnahme pro Tier einer Gruppe; Restferkel über die Haltungsdauer hinaus fressen weiter (Kurve fortgeschrieben). */
export function groupIntake(g: GrowthSettings, x: { dayInBatch: number; startWeight: number | null; rest?: boolean }): number {
  if (!x.rest || x.dayInBatch < g.duration_days) return intakeFor(g, x.dayInBatch, x.startWeight)
  if (g.daily?.length) {
    const w = g.weight?.length && x.startWeight ? weightFor(g, x.dayInBatch, x.startWeight) : null
    return atFrac(g.daily, w != null ? curveDayForWeight(g, w) : curveDayForWeight(g, x.startWeight) + x.dayInBatch)
  }
  return intakePerAnimal(g.curve, g.duration_days - 1, g.duration_days)
}

/** Geschätztes Gewicht pro Tier an Haltungstag `day`: laut Gewichtskurve ab Einstallgewicht. */
export const DEFAULT_EXIT_WEIGHT = 31.5
export function weightFor(g: GrowthSettings, day: number, startWeight?: number | null): number | null {
  if (g.weight?.length) {
    const p0 = curveDayForWeight(g, startWeight)
    const raw = atFrac(g.weight, p0 + day)
    // Zunahme so skalieren, dass am letzten Haltungstag das Ausstallgewicht erreicht wird
    const exit = g.exit_weight_kg === undefined ? DEFAULT_EXIT_WEIGHT : g.exit_weight_kg
    if (!exit || !startWeight) return raw
    const rawEnd = atFrac(g.weight, p0 + g.duration_days - 1)
    if (rawEnd <= startWeight || exit <= startWeight) return raw
    return startWeight + (raw - startWeight) * (exit - startWeight) / (rawEnd - startWeight)
  }
  return startWeight ? startWeight + 0.5 * day : null
}

/** Erwarteter Tagesbedarf eines Stalls laut Kurve (Summe aller Gruppen), optional mit gelernten Faktoren je Haltungstag. */
export function expectedStableDemand(stable: StableId, batches: DBatch[], day: number, g: GrowthSettings, factors?: number[], events?: DEvent[]): number {
  return groupsAt(stable, batches, events, day, g)
      .reduce((s, b) => s + b.alive * groupIntake(g, b) * (factors?.[Math.min(b.dayInBatch, g.duration_days - 1)] ?? 1), 0)
}

export interface LearnedCurve {
  /** Faktor je Haltungstag (1 = wie Lieferantenkurve) */
  factors: number[]
  /** Anzahl Stall-Tage mit Fütterungsdaten, aus denen gelernt wurde */
  days: number
}

/** Selbstlernende Kurve: vergleicht für alle vergangenen Tage (alle Durchgänge, beide Ställe) die gefütterte
 *  Menge mit der Kurve und bildet je Haltungstag einen Faktor. Weil eine Mischung oft für mehrere Tage reicht,
 *  wird über ±3 Tage gemittelt; wenige Daten werden zur Lieferantenkurve hin gewichtet (Faktor 0,5–1,8). */
export function learnCurve(data: DData, batches: DBatch[], g: GrowthSettings, now = Date.now()): LearnedCurve {
  const n = g.duration_days
  const ones = { factors: Array(n).fill(1), days: 0 }
  if (g.learning === false || batches.length === 0 || data.mixes.length === 0) return ones
  // Eine Mischung reicht oft mehrere Tage: Menge gleichmäßig bis zur nächsten Mischung des Stalls verteilen (max. 4 Tage).
  const fed: Record<StableId, Map<number, number>> = { alt: new Map(), neu: new Map(), tenne: new Map() }
  let first = Infinity
  for (const st of BATCH_STABLE_IDS) {
    const byDay = new Map<number, number>()
    for (const m of data.mixes) {
      const kg = fedFor(m, st)
      if (!kg) continue
      const d = startOfDay(fedAt(m))
      byDay.set(d, (byDay.get(d) ?? 0) + kg)
    }
    const daysList = [...byDay.keys()].sort((x, y) => x - y)
    daysList.forEach((d, i) => {
      first = Math.min(first, d)
      const prevGap = i > 0 ? Math.round((d - daysList[i - 1]) / DAY) : 1
      const gap = Math.max(1, Math.min(4, i + 1 < daysList.length ? Math.round((daysList[i + 1] - d) / DAY) : prevGap))
      const share = byDay.get(d)! / gap
      for (let k = 0; k < gap; k++) { const dk = startOfDay(d + k * DAY + DAY / 2); fed[st].set(dk, (fed[st].get(dk) ?? 0) + share) }
    })
  }
  if (first === Infinity) return ones
  const A = Array(n).fill(0), E = Array(n).fill(0)
  let days = 0
  const today = startOfDay(now)
  for (const st of BATCH_STABLE_IDS) {
    const assigned = assignEvents(st, batches, data.events, g)
    for (let d = first; d < today; d = startOfDay(d + DAY + DAY / 2)) {
      // Gefüttertes nach erwartetem Anteil auf die Gruppen aufteilen (neue Ferkel + Restferkel)
      const gs = groupsAt(st, batches, data.events, d, g, assigned)
        .map((b) => ({ b, exp: b.alive * groupIntake(g, b) }))
        .filter((x) => x.exp > 0)
      const total = gs.reduce((s, x) => s + x.exp, 0)
      if (total <= 0) continue
      const f = fed[st].get(d) ?? 0
      for (const { b, exp } of gs) {
        const k = Math.min(b.dayInBatch, n - 1)
        A[k] += f * exp / total
        E[k] += exp
      }
      days++
    }
  }
  if (days === 0) return ones
  const factors = Array.from({ length: n }, (_, d) => {
    let a = 0, e = 0
    for (let k = Math.max(0, d - 3); k <= Math.min(n - 1, d + 3); k++) { a += A[k]; e += E[k] }
    if (e <= 0) return 1
    const prior = e / 7 * 3 // entspricht 3 Tagen „wie Kurve“
    return Math.max(0.5, Math.min(1.8, (a + prior) / (e + prior)))
  })
  return { factors, days }
}

/** Tenne (Restferkel): Bestand aus Umstallungen hinein minus Abgänge, dazu die mittlere Position auf der Kurve.
 *  Jede umgestallte Gruppe bringt ihr Alter mit (aus dem Herkunfts-Durchgang oder dem Ø-Gewicht). */
export function tenneState(data: DData, batches: DBatch[], g: GrowthSettings, day: number) {
  let alive = 0, posSum = 0, posCount = 0
  for (const e of data.events ?? []) {
    const d = dateMs(e.event_date)
    if (d > day) continue
    if (e.kind === 'umstallung' && e.to_stable === 'tenne' && e.stable !== 'tenne') {
      alive += e.count
      let pos: number
      if (e.weight_kg && e.count) pos = curveDayForWeight(g, e.weight_kg / e.count)
      else {
        // Herkunft: angegebener Durchgang, sonst die älteste Gruppe (Restferkel)
        const gs = e.stable === 'alt' || e.stable === 'neu' ? groupsAt(e.stable, batches, data.events, d - 1, g) : []
        const b = gs.find((x) => e.batch_id && x.batch?.id === e.batch_id) ?? gs[0]
        pos = b ? curveDayForWeight(g, b.startWeight) + b.dayInBatch : (g.start_day ?? 0) + g.duration_days
      }
      pos += Math.round((startOfDay(day) - startOfDay(d)) / DAY)
      posSum += pos * e.count; posCount += e.count
    } else if (e.stable === 'tenne') alive -= e.count
  }
  alive = Math.max(0, alive)
  return { alive, curveDay: posCount ? posSum / posCount : null }
}

/** Tagesbedarf eines Stalls: Durchgangsställe nach Kurve, Tenne nach Bestand und mittlerem Alter. */
export function stableDemand(st: StableId, data: DData, batches: DBatch[], day: number, g: GrowthSettings, factors?: number[]): number {
  if (st !== 'tenne') return expectedStableDemand(st, batches, day, g, factors, data.events)
  const t = tenneState(data, batches, g, day)
  if (!t.alive || t.curveDay === null) return 0
  const perAnimal = g.daily?.length ? atFrac(g.daily, t.curveDay) : intakePerAnimal(g.curve, Math.min(g.duration_days - 1, t.curveDay - (g.start_day ?? 0)), g.duration_days)
  return t.alive * perAnimal
}

/** Verhältnis Ist-Fütterung zu Kurve der letzten `days` Tage, auf 0,6–1,6 begrenzt. */
/** Annahme: Wird neues Futter in ein Fütterungssilo gefördert, ist es zu 90 % leer (10 % Rest). */
export const FEED_SILO_REST = 0.1
/** Förderungen, die so kurz nacheinander kommen, zählen als eine Befüllung. */
const FILL_MERGE_MS = 4 * 3600_000

/** Befüllungen eines Fütterungssilos (zeitlich nahe Förderungen zusammengefasst). */
export function feedSiloFills(stable: StableId, data: DData, now = Date.now()): { at: number; kg: number }[] {
  const raw = data.mixes.map((m) => ({ at: fedAt(m), kg: fedFor(m, stable) }))
    .filter((f) => f.kg > 0 && f.at <= now).sort((a, b) => a.at - b.at)
  const out: { at: number; kg: number; lastAt: number }[] = []
  for (const f of raw) {
    const prev = out[out.length - 1]
    if (prev && f.at - prev.lastAt <= FILL_MERGE_MS) { prev.kg += f.kg; prev.lastAt = f.at }
    else out.push({ ...f, lastAt: f.at })
  }
  return out.map(({ at, kg }) => ({ at, kg }))
}

/** Gemessener Verbrauch zwischen zwei Befüllungen: Inhalt nach der Befüllung (10 % Rest + Fördermenge)
 *  minus 10 % Rest vor der nächsten Befüllung. Nur Abschnitte, die zwischen `from` und `to` enden. */
export function measuredFeedUse(stable: StableId, capacityKg: number, data: DData, from: number, to: number) {
  const fills = feedSiloFills(stable, data, to)
  const rest = capacityKg * FEED_SILO_REST
  const parts: { from: number; to: number; kg: number }[] = []
  for (let i = 1; i < fills.length; i++) {
    const a = fills[i - 1], b = fills[i]
    if (b.at < from || b.at > to) continue
    if (b.at - a.at > 14 * DAY) continue // zu lange Lücke: keine verlässliche Messung
    parts.push({ from: a.at, to: b.at, kg: Math.min(capacityKg, rest + a.kg) - rest })
  }
  return parts
}

export function calibrationFactor(stable: StableId, data: DData, batches: DBatch[], g: GrowthSettings, days: number, now = Date.now(), factors?: number[]): number {
  let actual = 0, expected = 0
  const today = startOfDay(now)
  // Bevorzugt: Verbrauch aus den Befüllungen des Fütterungssilos (vor jeder Förderung zu 90 % leer)
  const cap = stable !== 'tenne' ? data.feedSilos?.[stable as 'alt' | 'neu'] : undefined
  if (cap) {
    const parts = measuredFeedUse(stable, cap, data, now - Math.max(days, 10) * DAY, now)
    for (const p of parts) {
      let x = p.from
      while (x < p.to) {
        const d = startOfDay(x), end = Math.min(p.to, d + DAY)
        expected += stableDemand(stable, data, batches, d, g, factors) * (end - x) / DAY
        x = end
      }
      actual += p.kg
    }
    if (expected > 0 && actual > 0) return Math.max(0.6, Math.min(1.6, actual / expected))
    actual = 0; expected = 0
  }
  for (let i = 1; i <= days; i++) {
    const day = today - i * DAY
    expected += stableDemand(stable, data, batches, day, g, factors)
  }
  const from = today - days * DAY
  for (const m of data.mixes) {
    const mt = fedAt(m)
    if (mt < from || mt >= today) continue
    actual += fedFor(m, stable)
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
  const stables = ALL_STABLE_IDS
  const learned = learnCurve(data, batches, g, now).factors
  const factor = Object.fromEntries(stables.map((s) => [s, calibrationFactor(s, data, batches, g, Math.min(windowDays, 7), now, learned)]))
  const share = siloShare(silo.id, allSiloIds, data, windowDays, now)
  let stock = simple.stockKg
  const today = startOfDay(now)
  const series: GrowthForecast['series'] = []
  let emptyAt: number | null = null
  let thresholdAt: number | null = stock <= silo.reorder_threshold_kg ? now : null
  // Heute anteilig (Rest des Tages), danach volle Tage
  for (let i = 0; i <= horizonDays; i++) {
    const day = today + i * DAY
    const demand = stables.reduce((s, st) => s + stableDemand(st, data, batches, day, g, learned) * factor[st], 0) * share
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

// ───────────────────────── Ferkelbestand je Durchgang ─────────────────────────

export interface BatchStock {
  start: number
  end: number
  stocked: number
  sold: number
  soldWeightKg: number
  lost: number
  /** In andere Ställe umgestallt (z. B. Restferkel in die Tenne) */
  movedOut: number
  movedIn: number
  alive: number
  /** Durchgang beendet (Abschluss gebucht) */
  closed: boolean
  /** Abweichung der Tierbilanz beim Abschluss */
  diff: number
  lossRate: number
  /** Gefüttert im Durchgang (kg) */
  fedKg: number
  /** Futterverwertung: Futter / Zuwachs (nur wenn Gewichte bekannt) */
  fcr: number | null
}

/** Futterbuchung je Durchgang: Eine in einen Stall geförderte Menge wird auf die Gruppen verteilt, die zu diesem
 *  Zeitpunkt im Stall stehen, nach Tierzahl × Futteraufnahme laut Kurve (ältere Restferkel fressen mehr je Tier).
 *  Steht keine Gruppe im Stall, geht die Menge an den zuletzt eingestallten Durchgang. */
export interface FeedShare { index: number; batch: DBatch | null; kg: number; share: number; alive: number; rest: boolean }
export function feedShares(stable: StableId, at: number, kg: number, data: DData, g: GrowthSettings,
                           assigned = assignEvents(stable, data.batches ?? [], data.events, g), comps?: number[] | null, batchId?: string | null): FeedShare[] {
  // Direkt auf einen Durchgang gebucht: ganze Menge dorthin
  if (batchId) {
    const k = assigned.list.findIndex((b) => b.id === batchId)
    if (k >= 0) {
      const grp = groupsAt(stable, data.batches ?? [], data.events, at, g, assigned).find((x) => x.index === k)
      return [{ index: k, batch: assigned.list[k], kg, share: 1, alive: grp?.alive ?? 0, rest: grp?.rest ?? false }]
    }
  }
  const gs = groupsAt(stable, data.batches ?? [], data.events, at, g, assigned).filter((x) => x.alive > 0)
  let w = gs.map((x) => x.alive * Math.max(0.1, groupIntake(g, x)))
  // Gezielt in Abteile gefördert: nur die Gruppen, die diese Abteile belegen (anteilig nach belegten Abteilen)
  if (comps?.length && comps.length < 4 && gs.length) {
    const owner = (c: number) => [...gs].reverse().find((x) => !x.batch || coversCompartment(x.batch, c))
    const owners = [1, 2, 3, 4].map(owner)
    const tw = gs.map((x, k) => {
      const owned = owners.filter((o) => o === x).length
      const hit = comps.filter((c) => owners[c - 1] === x).length
      return owned ? w[k] * hit / owned : 0
    })
    if (tw.some((v) => v > 0)) w = tw
  }
  const total = w.reduce((a, b) => a + b, 0)
  if (total > 0) return gs.map((x, k) => ({ index: x.index, batch: x.batch, kg: kg * w[k] / total, share: w[k] / total, alive: x.alive, rest: x.rest })).filter((x) => x.kg > 0)
  const list = assigned.list
  let last = -1
  list.forEach((b, k) => { if (dateMs(b.start_date) <= at) last = k })
  return last >= 0 ? [{ index: last, batch: list[last], kg, share: 1, alive: 0, rest: false }] : []
}

/** Kennzahlen eines Durchgangs aus Einstallung, Verkäufen, Verlusten und Fütterung. */
export function batchStock(stable: StableId, batch: DBatch, data: DData, g: GrowthSettings, now = Date.now()): BatchStock {
  const start = dateMs(batch.start_date)
  const assigned = assignEvents(stable, data.batches ?? [batch], data.events, g)
  const { list, out } = assigned
  let i = list.findIndex((b) => b === batch || (batch.id && b.id === batch.id))
  if (i < 0) i = list.findIndex((b) => b.start_date === batch.start_date)
  const ev = i >= 0 ? out[i].filter((x) => x.date <= now) : []
  const sum = (f: (x: typeof ev[number]) => boolean, v: (x: typeof ev[number]) => number = (x) => Math.abs(x.delta)) => ev.filter(f).reduce((s, x) => s + v(x), 0)
  const movedOut = sum((x) => x.delta < 0 && x.e.kind === 'umstallung')
  const movedIn = sum((x) => x.delta > 0 && x.e.kind !== 'abschluss')
  const sold = sum((x) => x.e.kind === 'verkauf')
  const soldWeightKg = sum((x) => x.e.kind === 'verkauf', (x) => x.e.weight_kg ?? 0)
  const lost = sum((x) => x.e.kind === 'verlust')
  // Abschluss: nicht aufgehende Tierbilanz (positiv = Tiere fehlen, negativ = zu viele verbucht)
  const diff = sum((x) => x.e.kind === 'abschluss', (x) => x.e.count ?? 0)
  const closed = ev.some((x) => x.e.kind === 'abschluss')
  const alive = Math.max(0, batch.animal_count - sold - lost - movedOut + movedIn - diff)
  // Ende: letzte Ausstallung, wenn leer; sonst Haltungsdauer bzw. Beginn des nächsten Durchgangs
  const next = i >= 0 && list[i + 1] ? dateMs(list[i + 1].start_date) : Infinity
  const lastOut = ev.length ? ev[ev.length - 1].date + DAY : 0
  const end = alive === 0 && lastOut ? lastOut : Math.max(Math.min(addDays(start, g.cycle_days), next), lastOut)
  // Futter: jede Förderung in den Stall anteilig auf die Gruppen gebucht, die gerade im Stall stehen
  let fedKg = 0
  const dataB = data.batches ? data : { ...data, batches: [batch] }
  for (const m of data.mixes) {
    const mt = fedAt(m)
    if (mt < start || mt > now) continue
    const kg = fedFor(m, stable)
    if (!kg) continue
    fedKg += feedShares(stable, mt, kg, dataB, g, assigned, fedComps(m, stable), fedBatch(m, stable)).filter((x) => x.index === i).reduce((a, x) => a + x.kg, 0)
  }
  let fcr: number | null = null
  if (batch.start_weight_kg && sold > 0 && alive === 0 && soldWeightKg > 0) {
    const gain = soldWeightKg - batch.start_weight_kg * sold
    if (gain > 0) fcr = fedKg / gain
  }
  return { start, end, stocked: batch.animal_count, sold, soldWeightKg, lost, movedOut, movedIn, alive, closed, diff, lossRate: batch.animal_count ? lost / batch.animal_count : 0, fedKg, fcr }
}

// ───────────────────────── Fütterungssilos (Vorrat je Stall) ─────────────────────────

export interface FeedSiloLevel {
  kg: number
  capacityKg: number
  ratio: number
  /** Geschätzter Verbrauch pro Tag (jetzt) */
  perDayKg: number
  /** Wann das Fütterungssilo voraussichtlich leer ist */
  emptyAt: number | null
  /** Letzte Förderung in dieses Silo */
  lastFill: { at: number; kg: number } | null
}

/** Füllstand eines Fütterungssilos: Förderungen aus dem Mischer minus geschätzter Verbrauch der Tiere
 *  (Kurve × gelernte Faktoren × Abgleich der letzten 7 Tage). Gerechnet ab den letzten `days` Tagen,
 *  begrenzt auf 0 bis Fassungsvermögen. */
export function feedSiloLevel(stable: StableId, capacityKg: number, data: DData, batches: DBatch[], g: GrowthSettings,
                              factors?: number[], now = Date.now(), days = 21, part?: number): FeedSiloLevel {
  const from = startOfDay(now) - days * DAY
  // part: Index eines Durchgangs, wenn der Inhalt je Durchgang gerechnet wird (zwei Durchgänge im Stall)
  const dataB = { ...data, batches }
  const assigned = part != null ? assignEvents(stable, batches, data.events, g) : null
  const raw = data.mixes.map((m) => {
    const total = fedFor(m, stable)
    const at = fedAt(m)
    if (part == null || !total) return { at, kg: total, total }
    return { at, total, kg: feedShares(stable, at, total, dataB, g, assigned!, fedComps(m, stable), fedBatch(m, stable)).filter((x) => x.index === part).reduce((a, x) => a + x.kg, 0) }
  }).filter((f) => f.total > 0 && f.at <= now).sort((a, b) => a.at - b.at)
  // Förderungen kurz hintereinander zählen als eine Befüllung
  const fills: { at: number; kg: number; total: number; lastAt: number }[] = []
  for (const f of raw) {
    const prev = fills[fills.length - 1]
    if (prev && f.at - prev.lastAt <= FILL_MERGE_MS) { prev.kg += f.kg; prev.total += f.total; prev.lastAt = f.at }
    else fills.push({ ...f, lastAt: f.at })
  }
  const calib = calibrationFactor(stable, data, batches, g, 7, now, factors)
  const nextDay = (ms: number) => startOfDay(startOfDay(ms) + DAY + DAY / 2)
  const demandCache = new Map<number, number>()
  const groupDemand = (d: number) => groupsAt(stable, batches, data.events, d, g, assigned!).filter((x) => x.index === part)
    .reduce((s, x) => s + x.alive * groupIntake(g, x) * (factors?.[Math.min(x.dayInBatch, g.duration_days - 1)] ?? 1), 0)
  const perDay = (ms: number) => {
    const d = startOfDay(ms)
    if (!demandCache.has(d)) demandCache.set(d, (part == null ? stableDemand(stable, data, batches, d, g, factors) : groupDemand(d)) * calib)
    return demandCache.get(d)!
  }
  // Verbrauch zwischen zwei Zeitpunkten, tageweise integriert
  const use = (a: number, b: number) => {
    let kg = 0, x = a
    while (x < b) {
      const dayStart = startOfDay(x), dayEnd = nextDay(x)
      const next = Math.min(b, dayEnd)
      kg += perDay(x) * (next - x) / (dayEnd - dayStart)
      x = next
    }
    return kg
  }
  // Durchgang beendet und der Stall danach leer: Futter in der Fütterung gilt als verbraucht (Silo auf null)
  const resets = feedSiloResets(stable, data, batches, g, from, now)
  const resetIn = (a: number, b: number) => resets.some((r) => r > a && r <= b)
  // Vor jeder Befüllung ist das Silo zu 90 % leer: der Rest (10 %) wird angesetzt, je Durchgang anteilig.
  // Nach einem Leer-Setzen beginnt die nächste Befüllung bei null.
  let level = 0, at = from, emptied = false
  for (const f of fills.filter((f) => f.at >= from)) {
    if (!f.kg) continue
    if (resetIn(at, f.at)) { level = 0; emptied = true }
    const share = part == null ? 1 : f.kg / f.total
    const cap = capacityKg ? capacityKg * share : Infinity
    const before = emptied ? 0 : capacityKg ? capacityKg * FEED_SILO_REST * share : Math.max(0, level - use(at, f.at))
    level = Math.min(cap, before + f.kg)
    emptied = false
    at = f.at
  }
  level = resetIn(at, now) ? 0 : Math.max(0, level - use(at, now))
  // Vorausschau: wann leer?
  let emptyAt: number | null = null
  if (level > 0) {
    let rest = level, x = now
    for (let i = 0; i < 30 && emptyAt === null; i++) {
      const next = nextDay(x)
      const u = perDay(x) * (next - x) / (next - startOfDay(x))
      if (u >= rest && u > 0) emptyAt = x + (rest / u) * (next - x)
      rest -= u; x = next
    }
  } else if (perDay(now) > 0) emptyAt = now
  const lf = fills.filter((f) => f.kg > 0).pop()
  const last = lf ? { at: lf.at, kg: lf.kg } : null
  return { kg: level, capacityKg, ratio: capacityKg ? Math.min(1, level / capacityKg) : 0, perDayKg: perDay(now), emptyAt, lastFill: last }
}

/** Zeitpunkte, an denen ein Durchgang beendet wurde und danach keine Tiere mehr im Stall standen */
export function feedSiloResets(stable: StableId, data: DData, batches: DBatch[], g: GrowthSettings, from = -Infinity, now = Date.now()): number[] {
  const out: number[] = []
  for (const e of data.events ?? []) {
    if (e.kind !== 'abschluss' || e.stable !== stable) continue
    const created = (e as { created_at?: string | null }).created_at
    const at = created && created.slice(0, 10) === e.event_date ? new Date(created).getTime() : dateMs(e.event_date) + DAY / 2
    if (at < from || at > now) continue
    const alive = groupsAt(stable, batches, data.events, at + 1, g).filter((x) => x.alive > 0 && (x.batch || !x.projected))
    if (!alive.length) out.push(at)
  }
  return out.sort((a, b) => a - b)
}

/** Inhalt des Fütterungssilos je Durchgang, wenn zwei (oder mehr) Durchgänge im Stall stehen; sonst null. */
export interface FeedSiloPart { index: number; batch: DBatch; rest: boolean; alive: number; level: FeedSiloLevel }
export function feedSiloParts(stable: StableId, capacityKg: number, data: DData, batches: DBatch[], g: GrowthSettings,
                              factors?: number[], now = Date.now()): FeedSiloPart[] | null {
  const gs = groupsAt(stable, batches, data.events, now, g).filter((x) => x.alive > 0 && x.batch && x.index >= 0)
  if (gs.length < 2) return null
  return gs.map((x) => ({ index: x.index, batch: x.batch!, rest: x.rest, alive: x.alive, level: feedSiloLevel(stable, capacityKg, data, batches, g, factors, now, 21, x.index) }))
}

export const DEFAULT_FCR = 1.58

/** Gewicht aus dem tatsächlichen Verbrauch: gefressenes Futter je Tier ÷ Futterverwertung + Einstallgewicht.
 *  Gefressen = in die Fütterung gefördert (Anteil dieses Durchgangs) minus was noch im Fütterungssilo liegt.
 *  Nur wenn Fütterungsdaten ab der Einstallung vorliegen. */
export function weightFromFeed(stable: StableId, batch: DBatch, data: DData, g: GrowthSettings, feedSiloKg = 0, now = Date.now(), ownSiloKg?: number | null) {
  if (!batch.start_weight_kg) return null
  const start = dateMs(batch.start_date)
  const firstFeed = Math.min(...data.mixes.filter((m) => fedFor(m, stable) > 0).map(fedAt))
  if (!isFinite(firstFeed) || firstFeed > start + 2 * DAY) return null
  const s = batchStock(stable, batch, data, g, now)
  if (s.alive <= 0) return null
  // Anteil dieses Durchgangs am Inhalt des Fütterungssilos (bei Restferkeln im selben Stall)
  const gs = groupsAt(stable, data.batches ?? [batch], data.events, now, g)
  const all = gs.reduce((a, x) => a + x.alive * groupIntake(g, x), 0)
  const mine = gs.filter((x) => x.batch === batch || (batch.id && x.batch?.id === batch.id)).reduce((a, x) => a + x.alive * groupIntake(g, x), 0)
  // ownSiloKg: Inhalt des Fütterungssilos, der diesem Durchgang gehört (bei direkter Buchung je Durchgang)
  const eaten = Math.max(0, s.fedKg - (ownSiloKg != null ? ownSiloKg : feedSiloKg * (all > 0 ? mine / all : 1)))
  // Tiere im Mittel über die Zeit (Verluste/Verkäufe grob linear)
  const avgAnimals = (s.stocked + s.alive) / 2
  const perAnimal = eaten / Math.max(1, avgAnimals)
  const fcr = g.fcr || DEFAULT_FCR
  return { weightKg: batch.start_weight_kg + perAnimal / fcr, eatenPerAnimalKg: perAnimal, fcr }
}

/** Faktor je Größe eines Verlusts: Mittel = aktuelles Ø-Gewicht, Klein −20 %, Groß +20 % */
export const SIZE_FACTOR: Record<'gross' | 'mittel' | 'klein', number> = { gross: 1.2, mittel: 1, klein: 0.8 }

/** Aktuelles Ø-Gewicht (laut Kurve) der Tiere an einem Verlustort: Durchgang, der das Abteil belegt */
export function lossBaseWeight(stable: StableId | 'tenne', compartment: number | null | undefined, data: DData, g: GrowthSettings, day = Date.now()): number | null {
  if (stable === 'tenne') {
    const tn = tenneState(data, data.batches ?? [], g, day)
    return tn.curveDay != null && g.weight?.length ? weightFor({ ...g, start_day: tn.curveDay }, 0) : null
  }
  const gs = groupsAt(stable, data.batches ?? [], data.events, day, g).filter((x) => x.batch && x.alive > 0)
  const inComp = compartment ? gs.filter((x) => coversCompartment(x.batch!, compartment)) : []
  const grp = inComp[inComp.length - 1] ?? gs[gs.length - 1]
  return grp ? weightFor(g, grp.dayInBatch, grp.startWeight) : null
}

/** Vorschlag Gewicht eines Verlusts in kg (eine Nachkommastelle) */
export function lossWeight(size: 'gross' | 'mittel' | 'klein' | null | undefined, base: number | null): number | null {
  return base == null ? null : Math.round(base * SIZE_FACTOR[size ?? 'mittel'] * 10) / 10
}
