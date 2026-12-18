// Auswertung eines Durchgangs: Tiere, Futter (anteilig gebucht), Leistung, Behandlungen.
import type { AnimalEvent, Batch, FarmData, JournalEntry, Mix, SizeClass } from './types'
import { noteSpots } from './types'
import { assignEvents, batchStock, fedAt, fedBatch, fedComps, fedFor, feedShares, groupIntake, groupsAt, weightFor, type BatchStock, type StableId } from './domain'

const DAY = 86_400_000
const sod = (ms: number) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime() }
const dms = (s: string) => new Date(s.length === 10 ? `${s}T00:00:00` : s).getTime()
const days = (a: number, b: number) => Math.round((sod(a) - sod(b)) / DAY)

/** Notiz am Verkauf, den „Durchgang beenden“ für die restlichen Tiere bucht */
export const CLOSING_NOTE = 'Ausstallung bei Abschluss'

export interface FeedBooking { mix: Mix; at: number; kg: number; share: number; shared: boolean }
export interface BatchReport {
  batch: Batch
  /** Abschluss-Buchung (Durchgang beendet) und die dabei gebuchte Ausstallung */
  closing: AnimalEvent | null
  closingSales: AnimalEvent[]
  stock: BatchStock
  running: boolean
  /** Haltungstage bis heute bzw. bis zur letzten Ausstallung */
  dayCount: number
  endDate: number | null
  /** Abteile, die der Durchgang belegt (leer = ganzer Stall) */
  compartments: number[]
  feed: {
    kg: number
    /** Fütterung erst ab diesem Zeitpunkt erfasst (Daten unvollständig) */
    partialFrom: number | null
    /** Davon aus Förderungen, die mit einer anderen Gruppe im Stall geteilt wurden */
    sharedKg: number
    perAnimalKg: number
    perAnimalDayKg: number
    /** Soll laut Kurve im selben Zeitraum */
    expectedKg: number
    bySilo: { siloId: string; name: string; kg: number }[]
    additives: { name: string; unit: string; amount: number }[]
    bookings: FeedBooking[]
    weeks: { week: number; ist: number; soll: number }[]
  }
  sales: AnimalEvent[]
  soldAvgKg: number | null
  losses: AnimalEvent[]
  lossBySize: { size: SizeClass | null; count: number }[]
  lossByCompartment: { label: string; count: number }[]
  movedOut: AnimalEvent[]
  /** Geschätztes Gewicht je Tier heute (laufend) */
  weightNowKg: number | null
  /** Tageszunahme aus Verkäufen (g/Tag) */
  dailyGainG: number | null
  /** Futterverwertung: Futter ÷ Zuwachs; estimated = Zuwachs teilweise geschätzt */
  fcr: { value: number; estimated: boolean } | null
  treatments: JournalEntry[]
  notes: number
}

export function batchReport(batch: Batch, data: FarmData, now = Date.now()): BatchReport {
  const g = data.growth
  const st = batch.stable as StableId
  const assigned = assignEvents(st, data.batches, data.events, g)
  const i = assigned.list.findIndex((b) => b === batch || b.id === batch.id)
  const evs = i >= 0 ? assigned.out[i].filter((x) => x.date <= now) : []
  const stock = batchStock(st, batch, data, g, now)
  const start = dms(batch.start_date)
  const running = stock.alive > 0
  const lastOut = evs.length ? evs[evs.length - 1].date : null
  const endDate = running ? null : lastOut
  const until = endDate ?? now
  const dayCount = Math.max(1, days(until, start) + 1)

  // Futterbuchungen
  const bookings: FeedBooking[] = []
  for (const m of data.mixes) {
    const at = fedAt(m)
    if (at < start || at > now) continue
    const kg = fedFor(m, st)
    if (!kg) continue
    const sh = feedShares(st, at, kg, data, g, assigned, fedComps(m, st), fedBatch(m, st))
    const mine = sh.filter((x) => x.index === i)
    const myKg = mine.reduce((a, x) => a + x.kg, 0)
    if (myKg > 0) bookings.push({ mix: m, at, kg: myKg, share: myKg / kg, shared: sh.length > 1 })
  }
  bookings.sort((a, b) => a.at - b.at)
  // Futter laut Abrechnung (Import) zählt wie gebuchtes Futter
  const imported = batch.feed_import ?? []
  const feedKg = bookings.reduce((a, b) => a + b.kg, 0) + imported.reduce((a, x) => a + x.kg, 0)
  const sharedKg = bookings.filter((b) => b.shared).reduce((a, b) => a + b.kg, 0)
  const silo = new Map<string, number>()
  const add = new Map<string, { name: string; unit: string; amount: number }>()
  for (const b of bookings) {
    // Silos und Zusatzstoffe anteilig an der ursprünglichen Mischung (auch bei Teilentnahme / Rest im Mischer)
    const root = (b.mix.parent_id && data.mixes.find((m) => m.id === b.mix.parent_id)) || b.mix
    const total = root.components.reduce((a, c) => a + c.kg, 0)
    const f = total > 0 ? b.kg / total : 0
    for (const c of root.components) silo.set(c.silo_id, (silo.get(c.silo_id) ?? 0) + c.kg * f)
    const fa = f
    for (const a of root.additives) {
      const k = `${a.name}|${a.unit}`
      const cur = add.get(k) ?? { name: a.name, unit: a.unit, amount: 0 }
      cur.amount += a.amount * fa
      add.set(k, cur)
    }
  }

  const firstFeed = Math.min(...data.mixes.filter((m) => fedFor(m, st) > 0).map(fedAt))
  const partialFrom = imported.length ? null : !isFinite(firstFeed) || firstFeed > start + 2 * DAY ? (isFinite(firstFeed) ? firstFeed : now) : null
  // Soll laut Kurve und Wochen
  const weekCount = Math.max(1, Math.ceil(dayCount / 7))
  const weeks = Array.from({ length: weekCount }, (_, w) => ({ week: w + 1, ist: 0, soll: 0 }))
  let expectedKg = 0
  for (let d = 0; d < dayCount; d++) {
    const at = start + d * DAY + DAY / 2
    if (at > now) break
    const grp = groupsAt(st, data.batches, data.events, at, g, assigned).find((x) => x.index === i)
    const e = grp ? grp.alive * groupIntake(g, grp) : 0
    expectedKg += e
    weeks[Math.min(weekCount - 1, Math.floor(d / 7))].soll += e
  }
  for (const b of bookings) weeks[Math.max(0, Math.min(weekCount - 1, Math.floor(days(b.at, start) / 7)))].ist += b.kg

  // Tiere
  const ev = evs.map((x) => x.e as AnimalEvent)
  const sales = ev.filter((e) => e.kind === 'verkauf')
  const losses = ev.filter((e) => e.kind === 'verlust')
  const movedOut = ev.filter((e) => e.kind === 'umstallung' && e.stable === st)
  const soldKg = sales.reduce((a, e) => a + (e.weight_kg ?? 0), 0)
  const soldN = sales.filter((e) => e.weight_kg).reduce((a, e) => a + e.count, 0)
  const sizes: (SizeClass | null)[] = ['gross', 'mittel', 'klein', null]
  const lossBySize = sizes.map((size) => ({ size, count: losses.filter((e) => (e.size_class ?? null) === size).reduce((a, e) => a + e.count, 0) })).filter((x) => x.count > 0)
  const byComp = new Map<string, number>()
  for (const e of losses) {
    const label = e.compartment ? `Abteil ${e.compartment}${e.sick_bay ? ' (Krankenbucht)' : ''}` : 'ohne Abteil'
    byComp.set(label, (byComp.get(label) ?? 0) + e.count)
  }

  // Leistung
  const sw = batch.start_weight_kg ?? null
  const weightNowKg = running ? weightFor(g, days(now, start), sw) : null
  let dailyGainG: number | null = null
  if (sw && soldN > 0) {
    let gain = 0, animalDays = 0
    for (const e of sales) if (e.weight_kg) { gain += e.weight_kg - sw * e.count; animalDays += e.count * Math.max(1, days(dms(e.event_date), start)) }
    if (animalDays > 0) dailyGainG = gain / animalDays * 1000
  }
  let fcr: BatchReport['fcr'] = null
  if (sw && feedKg > 0 && !partialFrom) {
    let estimated = false
    let out = soldKg
    for (const e of sales) if (!e.weight_kg) { out += (weightFor(g, days(dms(e.event_date), start), sw) ?? 0) * e.count; estimated = true }
    for (const e of movedOut) {
      if (e.weight_kg) out += e.weight_kg
      else { out += (weightFor(g, days(dms(e.event_date), start), sw) ?? 0) * e.count; estimated = true }
    }
    if (stock.alive > 0) { out += (weightNowKg ?? 0) * stock.alive; estimated = true }
    const gain = out - sw * (stock.stocked + stock.movedIn)
    if (gain > 0) fcr = { value: feedKg / gain, estimated }
  }

  const journal = data.journal.filter((j) => j.stable === st && dms(j.entry_date) >= start && dms(j.entry_date) <= until + DAY
    && (!batch.compartments?.length || !noteSpots(j).some((s) => s.compartment) || noteSpots(j).some((s) => s.compartment && batch.compartments!.includes(s.compartment))))
  const treatments = journal.filter((j) => j.category === 'Behandlung' || j.category === 'Tierarzt')
    .sort((a, b) => a.entry_date.localeCompare(b.entry_date))

  return {
    batch, closing: ev.find((e) => e.kind === 'abschluss') ?? null, closingSales: sales.filter((e) => e.note === CLOSING_NOTE), stock, running, dayCount, endDate, compartments: batch.compartments ?? [],
    feed: {
      kg: feedKg, sharedKg, partialFrom,
      perAnimalKg: feedKg / Math.max(1, (stock.stocked + stock.alive) / 2),
      perAnimalDayKg: feedKg / Math.max(1, (stock.stocked + stock.alive) / 2) / dayCount,
      expectedKg,
      bySilo: [...[...silo].map(([siloId, kg]) => ({ siloId, kg, name: data.silos.find((s) => s.id === siloId)?.name ?? '?' })), ...imported.map((x) => ({ siloId: `import:${x.name}`, kg: x.kg, name: x.name }))].sort((a, b) => b.kg - a.kg),
      additives: [...add.values()].filter((a) => a.amount > 0),
      bookings, weeks,
    },
    sales, soldAvgKg: soldN > 0 ? soldKg / soldN : null,
    losses, lossBySize, lossByCompartment: [...byComp].map(([label, count]) => ({ label, count })).sort((a, b) => a.label.localeCompare(b.label)),
    movedOut, weightNowKg, dailyGainG, fcr, treatments, notes: journal.length,
  }
}

/** Welcher Durchgang belegt welches Abteil gerade? Der jüngste, der das Abteil belegt; ohne Angabe der ganze Stall. */
export function compartmentOwners(stable: StableId, data: FarmData, at = Date.now(), comps = 4) {
  const gs = groupsAt(stable, data.batches, data.events, at, data.growth).filter((x) => x.alive > 0)
  const owner = (c: number) => [...gs].reverse().find((x) => !x.batch?.compartments?.length || x.batch.compartments.includes(c)) ?? null
  return { groups: gs, owners: Array.from({ length: comps }, (_, k) => owner(k + 1)) }
}
