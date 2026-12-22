import { mondayOf } from '../vezg'
import { defaultPrices } from '../prices'
import { enDemo } from '../energy'
import { manureDemo } from '../manure'
import type { FarmData } from '../types'
import { DEFAULT_GROWTH, intakeFor } from '../domain'
import { DEFAULT_MIX_PLAN } from '../mixplan'
import { uid, type Api } from './api'
import { OPS, normalize, type OpName } from './ops'

const KEY = 'silo-demo-data-v16'
const DAY = 86_400_000

/** Beispieldaten: 3 Wochen Betrieb, damit Statistik und Prognose etwas zeigen. */
function seed(): FarmData {
  const a = uid(), b = uid()
  const now = Date.now()
  const silos = [
    { id: a, name: 'Außensilo', sort_index: 1, capacity_kg: 30000, reorder_threshold_kg: 7500, lead_time_days: 2, feed_type: 'Lento Finish', note_silo_no: 3 },
    { id: b, name: 'Innensilo', sort_index: 2, capacity_kg: 3500, reorder_threshold_kg: 875, lead_time_days: 2, feed_type: 'Lento Start', note_silo_no: 2 },
  ]
  const day = (n: number, h = 7) => { const d = new Date(now - n * DAY); d.setHours(h, 0, 0, 0); return d.toISOString() }
  const deliveries = [
    { id: uid(), silo_id: a, delivered_at: day(22, 10), feed_type: 'Lento Finish', amount_kg: 26000, supplier: 'Raiffeisen', note_number: '4711-201', scan_path: null, price_eur_dt: 34.5, created_by: 'Thomas' },
    { id: uid(), silo_id: b, delivered_at: day(22, 10), feed_type: 'Lento Start', amount_kg: 3400, supplier: 'Raiffeisen', note_number: '4711-202', scan_path: null, price_eur_dt: 52.8, created_by: 'Thomas' },
    { id: uid(), silo_id: a, delivered_at: day(8, 10), feed_type: 'Lento Finish', amount_kg: 25000, supplier: 'Raiffeisen', note_number: '4711-255', scan_path: null, price_eur_dt: 35.2, created_by: 'Thomas' },
    { id: uid(), silo_id: b, delivered_at: day(9, 11), feed_type: 'Lento Start', amount_kg: 2500, supplier: 'Raiffeisen', note_number: '4711-260', scan_path: null, price_eur_dt: 53.4, created_by: 'Thomas' },
  ]
  const mixes = []
  for (let n = 26; n >= 0; n--) {
    // Ställe versetzt belegt: Alter Stall vor 23 Tagen, Neuer Stall vor 51 Tagen eingestallt
    const g = DEFAULT_GROWTH
    const jitter = 1.03 + ((n * 37) % 10) / 100 // Betrieb frisst etwas mehr als die Lieferantenkurve
    // Im Alten Stall stehen noch 28 Restferkel vom vorherigen Durchgang neben den neuen Ferkeln
    const alt = Math.round((840 * intakeFor(g, 23 - n, 7) + 28 * 1.9) * jitter)
    const neu = Math.round(840 * intakeFor(g, 51 - n, 7.2) * jitter)
    // Restferkel in der Tenne seit 2 Tagen
    const tenneKg = n <= 1 ? 34 * 1.3 : 0
    const total = alt + neu + tenneKg
    const kb = Math.round(total * 0.1)
    const ka = total - kb
    mixes.push({
      id: uid(), mixed_at: day(n, 6), created_by: n % 3 ? 'Thomas' : 'Lukas', note: null,
      components: [{ silo_id: a, kg: ka }, { silo_id: b, kg: kb }],
      additives: n % 7 === 0 ? [{ name: 'OC12', amount: 3, unit: 'kg' }, { name: 'Vitamine', amount: 1.5, unit: 'kg' }] : [],
      feed_alt_kg: alt, feed_neu_kg: neu, feed_tenne_kg: tenneKg,
    })
  }
  const dateAgo = (n: number) => new Date(now - n * DAY).toISOString().slice(0, 10)
  const prevAlt = uid()
  const batches = [
    { id: prevAlt, stable: 'alt' as const, start_date: dateAgo(79), animal_count: 840, start_weight_kg: 7, supplier: 'Ferkelerzeuger Meyer', compartments: [4], note: null },
    { id: uid(), stable: 'alt' as const, start_date: dateAgo(23), animal_count: 840, start_weight_kg: 7, supplier: 'Ferkelerzeuger Meyer', compartments: [1, 2, 3], note: null },
    { id: uid(), stable: 'neu' as const, start_date: dateAgo(51), animal_count: 840, start_weight_kg: 7.2, supplier: 'Ferkelerzeuger Meyer', note: null },
  ]
  const events = [
    { id: uid(), stable: 'alt' as const, event_date: dateAgo(62), kind: 'verlust' as const, size_class: 'mittel' as const, count: 6, weight_kg: null, partner: null, note: null, created_by: 'Thomas', batch_id: prevAlt },
    { id: uid(), stable: 'alt' as const, event_date: dateAgo(25), kind: 'verkauf' as const, count: 806, weight_kg: 806 * 31.5, partner: 'Mäster Schulte', note: null, created_by: 'Thomas', batch_id: prevAlt },
    { id: uid(), stable: 'alt' as const, event_date: dateAgo(20), kind: 'verlust' as const, size_class: 'klein' as const, count: 1, weight_kg: null, compartment: 2, pen: 3, partner: null, note: 'Durchfall', created_by: 'Lukas' },
    { id: uid(), stable: 'alt' as const, event_date: dateAgo(14), kind: 'verlust' as const, size_class: 'mittel' as const, count: 1, weight_kg: null, compartment: 4, sick_bay: true, partner: null, note: null, created_by: 'Lukas' },
    { id: uid(), stable: 'alt' as const, event_date: dateAgo(9), kind: 'verlust' as const, size_class: 'klein' as const, count: 1, weight_kg: null, compartment: 1, pen: 2, partner: null, note: null, created_by: 'Thomas' },
    { id: uid(), stable: 'neu' as const, event_date: dateAgo(40), kind: 'verlust' as const, count: 4, weight_kg: null, partner: null, note: 'Kümmerer', created_by: 'Thomas' },
    { id: uid(), stable: 'neu' as const, event_date: dateAgo(2), kind: 'verkauf' as const, count: 420, weight_kg: 420 * 39.5, partner: 'Mäster Schulte', note: null, created_by: 'Thomas' },
    { id: uid(), stable: 'neu' as const, event_date: dateAgo(2), kind: 'umstallung' as const, to_stable: 'tenne' as const, count: 35, weight_kg: 35 * 27, partner: null, note: 'Restferkel', created_by: 'Thomas' },
    { id: uid(), stable: 'tenne' as const, event_date: dateAgo(1), kind: 'verlust' as const, size_class: 'klein' as const, count: 1, weight_kg: 18, partner: null, note: 'Kümmerer', created_by: 'Lukas' },
  ]
  const journal = [
    { id: uid(), stable: 'alt' as const, entry_date: dateAgo(21), category: 'Behandlung', compartment: 2, pen: 3, text: '12 Ferkel mit Durchfall behandelt.', created_by: 'Lukas' },
    { id: uid(), stable: 'alt' as const, entry_date: dateAgo(3), category: 'Futter/Wasser', compartment: 4, pen: 1, text: 'Tränke tropft, Nippel getauscht.', created_by: 'Lukas' },
    { id: uid(), stable: 'neu' as const, entry_date: dateAgo(2), category: 'Beobachtung', compartment: 1, pen: 2, text: 'Zwei Ferkel mit Husten, beobachten.', created_by: 'Thomas' },
    { id: uid(), stable: 'neu' as const, entry_date: dateAgo(5), category: 'Technik/Lüftung', text: 'Lüftung auf 24 °C nachgeregelt, Tiere liegen ruhig.', created_by: 'Thomas' },
    { id: uid(), stable: 'tenne' as const, entry_date: dateAgo(1), category: 'Beobachtung', pen: 2, text: 'Restferkel fressen gut, zwei Kümmerer separat beobachten.', created_by: 'Thomas' },
  ]
  const task = (title: string, area: string, priority: 'hoch' | 'normal' | 'niedrig', due: number | null, assignee: string | null, details: string | null = null) =>
    ({ id: uid(), title, details, area, priority, due_date: due == null ? null : dateAgo(-due), assignee, done: false, done_by: null, done_at: null, created_by: 'Thomas', created_at: new Date(now).toISOString() })
  const tasks = [
    task('Tränkenippel Bucht 5 tropft', 'Alter Stall', 'hoch', 1, 'Lukas'),
    task('Förderschnecke Innensilo abschmieren', 'Silos', 'normal', 5, null),
    task('Waage am Mischer kalibrieren lassen', 'Mischer', 'normal', 14, 'Thomas', 'Termin mit Service vereinbaren'),
    { ...task('Lampe Futtergang ersetzen', 'Tenne', 'niedrig', null, 'Lukas'), done: true, done_by: 'Lukas', done_at: new Date(now - 2 * DAY).toISOString() },
  ]
  // Eine frische Mischung liegt noch im Mischer
  mixes.push({ id: uid(), mixed_at: new Date(now - 25 * 60_000).toISOString(), created_by: 'Lukas', note: null, plan_step: null,
    components: [{ silo_id: a, kg: 1000 }], additives: [{ name: 'OC12', amount: 2, unit: 'kg' }, { name: 'Vitamine', amount: 1, unit: 'kg' }],
    feed_alt_kg: 0, feed_neu_kg: 0, feed_tenne_kg: 0 } as typeof mixes[number])
  // Beispiel-Ferkelpreise der letzten Wochen (keine echten Notierungen)
  const mon = mondayOf(new Date().toISOString().slice(0, 10))
  const weekAgo = (i: number) => { const d = new Date(`${mon}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 7 * i); return d.toISOString().slice(0, 10) }
  const p25 = [26, 26, 27, 27, 28, 28, 29, 30, 31]
  const pigPrices = [
    ...p25.map((p, i) => ({ id: uid(), week_from: weekAgo(p25.length - 1 - i), price_eur: p, kind: 'kg25' as const, source: 'demo' as const })),
    ...p25.map((p, i) => ({ id: uid(), week_from: weekAgo(p25.length - 1 - i), price_eur: p - 9, kind: 'kg8' as const, source: 'demo' as const })),
  ]
  return { manure: manureDemo(uid), energy: enDemo(uid), prices: { ...defaultPrices('Thomas'), invoice: { seller: 'Musterhof (Beispiel)\nHofstraße 1\n12345 Musterdorf', tax_no: '12/345/67890', bank: 'Beispielbank', iban: 'DE00 0000 0000 0000 0000 00', prefix: `RE-${new Date().getFullYear()}-`, next_no: 1 } }, pigPrices, feedSilos: { alt: 4000, neu: 4000 }, people: ['Thomas', 'Lukas'], lockMinutes: 30, tasks, journal, events, silos, deliveries, mixes, corrections: [], batches, growth: structuredClone(DEFAULT_GROWTH), mixPlan: structuredClone(DEFAULT_MIX_PLAN) }
}

export function createDemoApi(userName: string): Api {
  const stored = JSON.parse(localStorage.getItem(KEY) || 'null')
  // Ältere Demo-Daten ohne Gülle: Beispiel-Gülledaten ergänzen
  if (stored && !stored.manure) stored.manure = manureDemo(uid)
  const data: FarmData = normalize(stored ?? seed(), uid)
  data.people = data.people.length ? data.people : ['Thomas', 'Lukas']
  const scans = new Map<string, string>()
  const save = () => localStorage.setItem(KEY, JSON.stringify(data))
  save()
  const run = (op: OpName, ...a: unknown[]) => { OPS[op](data, a, uid); save() }
  return {
    mode: 'demo',
    userName,
    async load() { return structuredClone(data) },
    subscribe() { return () => {} },
    async addDelivery(d, scan) {
      let scan_path: string | null = null
      if (scan) { scan_path = uid(); scans.set(scan_path, URL.createObjectURL(scan)) }
      run('addDelivery', d, scan_path)
    },
    async updatePeople(...a: unknown[]) { run('updatePeople', ...a) },
    async savePigPrice(...a: unknown[]) { run('savePigPrice', ...a) },
    async deletePigPrice(...a: unknown[]) { run('deletePigPrice', ...a) },
    async updateSilo(...a: unknown[]) { run('updateSilo', ...a) },
    async deleteDelivery(...a: unknown[]) { run('deleteDelivery', ...a) },
    async addMix(...a: unknown[]) { run('addMix', ...a) },
    async conveyMix(...a: unknown[]) { run('conveyMix', ...a) },
    async updateFeedSilos(...a: unknown[]) { run('updateFeedSilos', ...a) },
    async updatePrices(...a: unknown[]) { run('updatePrices', ...a) },
    async saveEnergy(...a: unknown[]) { run('saveEnergy', ...a) },
    async deleteEnergy(...a: unknown[]) { run('deleteEnergy', ...a) },
    async importBatches(...a: unknown[]) { run('importBatches', ...a) },
    backups: {
      // Demo: keine Server-Sicherungen, nur der aktuelle Stand zum Herunterladen
      async list() { const json = JSON.stringify(data); return [{ name: `stallbuch-demo-${new Date().toLocaleDateString('sv-SE')}.json`, size: json.length, at: new Date().toISOString() }] },
      url: () => URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' })),
      async restore(from) {
        if (!('data' in from)) throw new Error('In der Demo gibt es keine Server-Sicherungen.')
        const next = from.data as FarmData
        if (!next || !Array.isArray(next.silos) || !Array.isArray(next.batches) || !Array.isArray(next.events)) throw new Error('Das ist keine Sicherung dieser App.')
        localStorage.setItem(KEY, JSON.stringify(normalize(next, uid)))
        location.reload()
      },
    },
    async saveManure(...a: unknown[]) { run('saveManure', ...a) },
    async deleteManure(...a: unknown[]) { run('deleteManure', ...a) },
    async deleteMix(...a: unknown[]) { run('deleteMix', ...a) },
    async addCorrection(...a: unknown[]) { run('addCorrection', ...a) },
    async saveTask(...a: unknown[]) { run('saveTask', ...a) },
    async deleteTask(...a: unknown[]) { run('deleteTask', ...a) },
    async addJournal(...a: unknown[]) { run('addJournal', ...a) },
    async deleteJournal(...a: unknown[]) { run('deleteJournal', ...a) },
    async updateJournal(...a: unknown[]) { run('updateJournal', ...a) },
    async updateBatch(...a: unknown[]) { run('updateBatch', ...a) },
    async updateDelivery(...a: unknown[]) { run('updateDelivery', ...a) },
    async updateMix(...a: unknown[]) { run('updateMix', ...a) },
    async updateCorrection(...a: unknown[]) { run('updateCorrection', ...a) },
    async deleteCorrection(...a: unknown[]) { run('deleteCorrection', ...a) },
    async updateEvent(...a: unknown[]) { run('updateEvent', ...a) },
    async addEvent(...a: unknown[]) { run('addEvent', ...a) },
    async deleteEvent(...a: unknown[]) { run('deleteEvent', ...a) },
    async addBatch(...a: unknown[]) { run('addBatch', ...a) },
    async deleteBatch(...a: unknown[]) { run('deleteBatch', ...a) },
    async updateGrowth(...a: unknown[]) { run('updateGrowth', ...a) },
    async updateMixPlan(...a: unknown[]) { run('updateMixPlan', ...a) },
    async scanUrl(path) { return scans.get(path) ?? null },
  }
}

export function resetDemo() { localStorage.removeItem(KEY) }
