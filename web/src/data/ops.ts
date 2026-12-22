import type { AnimalEvent, Batch, FarmData, PigPrice } from '../types'
import { defaultPrices } from '../prices'
import { DEFAULT_GROWTH } from '../domain'
import { DEFAULT_MIX_PLAN } from '../mixplan'

/**
 * Alle Änderungen an den Betriebsdaten als reine Funktionen.
 * Genutzt vom Demo-Modus (Browser-Speicher) und vom lokalen Server (Home Assistant / Docker),
 * damit beide genau gleich rechnen.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Args = any[]
const nowIso = () => new Date().toISOString()

export function normalize(data: FarmData, uid: () => string): FarmData {
  data.silos ??= []
  data.deliveries ??= []
  data.mixes ??= []
  data.corrections ??= []
  data.batches ??= []
  data.growth ??= structuredClone(DEFAULT_GROWTH)
  data.mixPlan ??= structuredClone(DEFAULT_MIX_PLAN)
  data.events ??= []
  data.journal ??= []
  data.tasks ??= []
  data.feedSilos ??= { alt: 4000, neu: 4000 }
  data.people ??= ['Thomas']
  data.lockMinutes ??= 30
  data.pigPrices ??= []
  data.prices ??= defaultPrices(data.people[0])
  data.prices.viewers ??= []
  data.energy ??= []
  data.manure ??= []
  if (!data.silos.length) {
    data.silos = [
      { id: uid(), name: 'Außensilo', sort_index: 1, capacity_kg: 30000, reorder_threshold_kg: 7500, lead_time_days: 2, feed_type: null, note_silo_no: 3 },
      { id: uid(), name: 'Innensilo', sort_index: 2, capacity_kg: 3500, reorder_threshold_kg: 875, lead_time_days: 2, feed_type: null, note_silo_no: 2 },
    ]
  }
  return data
}

export const OPS = {
  updatePeople(d: FarmData, [p, m]: Args) { d.people = p; d.lockMinutes = m },
  updateSilo(d: FarmData, [s]: Args) { d.silos = d.silos.map((x) => (x.id === s.id ? s : x)) },
  addDelivery(d: FarmData, [x, scan_path]: Args, uid: () => string) { d.deliveries.push({ ...x, id: uid(), scan_path: scan_path ?? null, created_at: nowIso() }) },
  updateDelivery(d: FarmData, [x]: Args) { d.deliveries = d.deliveries.map((o) => (o.id === x.id ? { ...o, ...x, id: o.id, created_at: o.created_at, edited_at: nowIso() } : o)) },
  deleteDelivery(d: FarmData, [id]: Args) { d.deliveries = d.deliveries.filter((x) => x.id !== id) },
  addMix(d: FarmData, [m]: Args, uid: () => string) { d.mixes.push({ ...m, id: m.id ?? uid(), created_at: nowIso() }) },
  conveyMix(d: FarmData, [id, f, at]: Args) { d.mixes = d.mixes.map((m) => (m.id === id ? { ...m, ...f, conveyed_at: at } : m)) },
  updateFeedSilos(d: FarmData, [f]: Args) { d.feedSilos = f },
  updatePrices(d: FarmData, [p]: Args) { d.prices = p },
  updateMix(d: FarmData, [m]: Args) { d.mixes = d.mixes.map((o) => (o.id === m.id ? { ...o, ...m, id: o.id, created_at: o.created_at, edited_at: nowIso() } : o)) },
  deleteMix(d: FarmData, [id]: Args) { d.mixes = d.mixes.filter((m) => m.id !== id && m.parent_id !== id) },
  addCorrection(d: FarmData, [c]: Args, uid: () => string) { d.corrections.push({ ...c, id: uid() }) },
  updateCorrection(d: FarmData, [c]: Args) { d.corrections = d.corrections.map((o) => (o.id === c.id ? { ...o, ...c, id: o.id, edited_at: nowIso() } : o)) },
  deleteCorrection(d: FarmData, [id]: Args) { d.corrections = d.corrections.filter((c) => c.id !== id) },
  saveTask(d: FarmData, [t]: Args, uid: () => string) {
    if (t.id) d.tasks = d.tasks.map((x) => (x.id === t.id ? { ...x, ...t } : x))
    else d.tasks.push({ ...t, id: uid(), created_at: nowIso() })
  },
  deleteTask(d: FarmData, [id]: Args) { d.tasks = d.tasks.filter((x) => x.id !== id) },
  addJournal(d: FarmData, [j]: Args, uid: () => string) { d.journal.push({ ...j, id: uid(), created_at: nowIso() }) },
  updateJournal(d: FarmData, [j]: Args) {
    d.journal = d.journal.map((x) => (x.id === j.id ? { ...x, stable: j.stable, entry_date: j.entry_date, category: j.category, text: j.text, compartment: j.compartment ?? null, pen: j.pen ?? null, spots: j.spots ?? null, edited_at: nowIso() } : x))
  },
  deleteJournal(d: FarmData, [id]: Args) { d.journal = d.journal.filter((j) => j.id !== id) },
  addEvent(d: FarmData, [e]: Args, uid: () => string) { d.events.push({ ...e, id: uid() }) },
  updateEvent(d: FarmData, [e]: Args) { d.events = d.events.map((o) => (o.id === e.id ? { ...o, ...e, id: o.id, edited_at: nowIso() } : o)) },
  deleteEvent(d: FarmData, [id]: Args) { d.events = d.events.filter((e) => e.id !== id) },
  addBatch(d: FarmData, [b]: Args, uid: () => string) { d.batches.push({ ...b, id: uid() }) },
  /** Abgeschlossene Durchgänge mit Verkäufen/Verlusten übernehmen (Import); IDs kommen fertig mit */
  importBatches(d: FarmData, [items]: Args) {
    for (const it of items as { batch: Batch; events: AnimalEvent[] }[]) {
      if (d.batches.some((b) => b.id === it.batch.id)) continue
      d.batches.push(it.batch)
      d.events.push(...it.events)
    }
  },
  updateBatch(d: FarmData, [b]: Args) {
    d.batches = d.batches.map((x) => (x.id === b.id ? { ...x, start_date: b.start_date, animal_count: b.animal_count, start_weight_kg: b.start_weight_kg ?? null, supplier: b.supplier ?? null, compartments: b.compartments ?? null, note: b.note ?? null, buy_net_eur: b.buy_net_eur ?? null, buy_basis_eur: b.buy_basis_eur ?? null, edited_by: b.edited_by ?? null, edited_at: nowIso() } : x))
  },
  deleteBatch(d: FarmData, [id]: Args) { d.batches = d.batches.filter((b) => b.id !== id) },
  updateGrowth(d: FarmData, [g]: Args) { d.growth = g },
  /** Ferkelpreis einer Woche setzen (eine Woche = ein Eintrag; von Hand Eingetragenes überschreibt das Abgelesene) */
  savePigPrice(d: FarmData, [p]: Args, uid: () => string) {
    const kind = p.kind ?? 'kg25'
    const same = (x: PigPrice) => x.week_from === p.week_from && (x.kind ?? 'kg25') === kind
    const old = d.pigPrices.find(same)
    if (old && old.source === 'hand' && p.source !== 'hand') return
    const rest = d.pigPrices.filter((x) => !same(x))
    const mine = [...rest.filter((x) => (x.kind ?? 'kg25') === kind), { ...p, kind, id: old?.id ?? uid(), created_at: nowIso() }]
      .sort((a, b) => a.week_from.localeCompare(b.week_from)).slice(-104)
    d.pigPrices = [...rest.filter((x) => (x.kind ?? 'kg25') !== kind), ...mine].sort((a, b) => a.week_from.localeCompare(b.week_from))
  },
  deletePigPrice(d: FarmData, [id]: Args) { d.pigPrices = d.pigPrices.filter((x) => x.id !== id) },
  saveEnergy(d: FarmData, [x]: Args, uid: () => string) {
    d.energy ??= []
    const old = d.energy.find((i) => i.id === x.id)
    d.energy = [...d.energy.filter((i) => i.id !== x.id), { ...x, id: old?.id ?? x.id ?? uid(), created_at: old?.created_at ?? x.created_at ?? nowIso() }]
  },
  deleteEnergy(d: FarmData, [id]: Args) { d.energy = (d.energy ?? []).filter((i) => i.id !== id) },
  saveManure(d: FarmData, [x]: Args, uid: () => string) {
    d.manure ??= []
    const old = d.manure.find((i) => i.id === x.id)
    d.manure = [...d.manure.filter((i) => i.id !== x.id), { ...x, id: old?.id ?? x.id ?? uid(), created_at: old?.created_at ?? x.created_at ?? nowIso() }]
  },
  deleteManure(d: FarmData, [id]: Args) { d.manure = (d.manure ?? []).filter((i) => i.id !== id) },
  updateMixPlan(d: FarmData, [p]: Args) { d.mixPlan = p },
} satisfies Record<string, (d: FarmData, a: Args, uid: () => string) => void>

export type OpName = keyof typeof OPS
export const isOp = (s: string): s is OpName => Object.prototype.hasOwnProperty.call(OPS, s)
