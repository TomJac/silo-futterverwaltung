import type { FarmData } from '../types'
import { uid, type Api } from './api'

const KEY = 'silo-demo-data'
const DAY = 86_400_000

/** Beispieldaten: 3 Wochen Betrieb, damit Statistik und Prognose etwas zeigen. */
function seed(): FarmData {
  const a = uid(), b = uid()
  const now = Date.now()
  const silos = [
    { id: a, name: 'Außensilo', sort_index: 1, capacity_kg: 30000, reorder_threshold_kg: 7500, lead_time_days: 2, feed_type: 'Mastfutter MK 2' },
    { id: b, name: 'Innensilo', sort_index: 2, capacity_kg: 3500, reorder_threshold_kg: 875, lead_time_days: 2, feed_type: 'Vormastfutter' },
  ]
  const day = (n: number, h = 7) => { const d = new Date(now - n * DAY); d.setHours(h, 0, 0, 0); return d.toISOString() }
  const deliveries = [
    { id: uid(), silo_id: a, delivered_at: day(22, 10), feed_type: 'Mastfutter MK 2', amount_kg: 26000, supplier: 'Raiffeisen', note_number: '4711-201', scan_path: null, created_by: 'Thomas' },
    { id: uid(), silo_id: b, delivered_at: day(22, 10), feed_type: 'Vormastfutter', amount_kg: 3400, supplier: 'Raiffeisen', note_number: '4711-202', scan_path: null, created_by: 'Thomas' },
    { id: uid(), silo_id: b, delivered_at: day(9, 11), feed_type: 'Vormastfutter', amount_kg: 2500, supplier: 'Raiffeisen', note_number: '4711-260', scan_path: null, created_by: 'Thomas' },
  ]
  const mixes = []
  for (let n = 21; n >= 0; n--) {
    const ka = 900 + ((n * 37) % 200)
    const kb = 180 + ((n * 13) % 60)
    const total = ka + kb
    mixes.push({
      id: uid(), mixed_at: day(n, 6), created_by: n % 3 ? 'Thomas' : 'Lukas', note: null,
      components: [{ silo_id: a, kg: ka }, { silo_id: b, kg: kb }],
      additives: n % 7 === 0 ? [{ name: 'Mineralfutter', amount: 12, unit: 'kg', batch: 'M-0912' }] : [],
      feed_alt_kg: Math.round(total * 0.45), feed_neu_kg: total - Math.round(total * 0.45),
    })
  }
  return { silos, deliveries, mixes, corrections: [] }
}

export function createDemoApi(userName: string): Api {
  let data: FarmData = JSON.parse(localStorage.getItem(KEY) || 'null') ?? seed()
  const scans = new Map<string, string>()
  const save = () => localStorage.setItem(KEY, JSON.stringify(data))
  save()
  return {
    mode: 'demo',
    userName,
    async load() { return structuredClone(data) },
    subscribe() { return () => {} },
    async updateSilo(s) { data.silos = data.silos.map((x) => (x.id === s.id ? s : x)); save() },
    async addDelivery(d, scan) {
      let scan_path: string | null = null
      if (scan) { scan_path = uid(); scans.set(scan_path, URL.createObjectURL(scan)) }
      data.deliveries.push({ ...d, id: uid(), scan_path, created_at: new Date().toISOString() }); save()
    },
    async deleteDelivery(id) { data.deliveries = data.deliveries.filter((d) => d.id !== id); save() },
    async addMix(m) { data.mixes.push({ ...m, id: uid(), created_at: new Date().toISOString() }); save() },
    async deleteMix(id) { data.mixes = data.mixes.filter((m) => m.id !== id); save() },
    async addCorrection(c) { data.corrections.push({ ...c, id: uid() }); save() },
    async scanUrl(path) { return scans.get(path) ?? null },
  }
}

export function resetDemo() { localStorage.removeItem(KEY) }
