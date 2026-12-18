// Gülle: Lager mit festem Volumen, Füllstand aus Messungen, Umpumpen und Ausbringung
import type { ManureEntry } from './types'

export interface ManureStore { id: string; name: string; short: string; capacity_m3: number; group: string }

export const MANURE_STORES: ManureStore[] = [
  { id: 'behaelter', name: 'Güllebehälter', short: 'Behälter', capacity_m3: 250, group: 'Außen' },
  { id: 'alt12', name: 'Alter Stall unter Abteil 1 & 2', short: 'Alt 1&2', capacity_m3: 75, group: 'Alter Stall' },
  { id: 'alt34', name: 'Alter Stall unter Abteil 3 & 4', short: 'Alt 3&4', capacity_m3: 75, group: 'Alter Stall' },
  { id: 'neu12', name: 'Neuer Stall unter Abteil 1 & 2', short: 'Neu 1&2', capacity_m3: 150, group: 'Neuer Stall' },
  { id: 'neu34', name: 'Neuer Stall unter Abteil 3 & 4', short: 'Neu 3&4', capacity_m3: 150, group: 'Neuer Stall' },
]
export const storeById = (id: string | null | undefined) => MANURE_STORES.find((s) => s.id === id)
export const storeName = (id: string | null | undefined) => storeById(id)?.name ?? id ?? '–'

export const mSort = (a: ManureEntry, b: ManureEntry) => a.date.localeCompare(b.date) || (a.created_at ?? '').localeCompare(b.created_at ?? '')

export interface StoreLevel {
  store: ManureStore
  /** Rechnerischer Füllstand in m³ (letzte Messung ± Umpumpen/Ausbringung danach) */
  m3: number | null
  pct: number | null
  free: number | null
  /** Letzte Messung */
  measured: ManureEntry | null
  /** Seit der letzten Messung zu- bzw. abgepumpt */
  inSince: number
  outSince: number
}

/** Füllstand je Lager bis zum Stichtag (einschließlich), ohne den Eintrag `skip` (beim Bearbeiten) */
export function manureLevels(list: ManureEntry[], until?: string, skip?: string): Record<string, StoreLevel> {
  const out: Record<string, StoreLevel> = {}
  for (const s of MANURE_STORES) out[s.id] = { store: s, m3: null, pct: null, free: null, measured: null, inSince: 0, outSince: 0 }
  for (const x of [...list].sort(mSort)) {
    if (x.id === skip || (until && x.date > until)) continue
    if (x.kind === 'level') {
      const L = out[x.store]; if (!L) continue
      L.m3 = x.m3; L.measured = x; L.inSince = 0; L.outSince = 0
    } else {
      const src = out[x.store]
      if (src) { src.outSince += x.m3; if (src.m3 != null) src.m3 -= x.m3 }
      const dst = x.kind === 'pump' ? out[x.to_store ?? ''] : undefined
      if (dst) { dst.inSince += x.m3; if (dst.m3 != null) dst.m3 += x.m3 }
    }
  }
  for (const L of Object.values(out)) if (L.m3 != null) {
    L.pct = L.m3 / L.store.capacity_m3 * 100
    L.free = L.store.capacity_m3 - L.m3
  }
  return out
}

/** Ausbringung je Jahr und Fläche */
export function spreadByYear(list: ManureEntry[], year: string) {
  const s = list.filter((x) => x.kind === 'spread' && x.date.startsWith(year))
  const fields = new Map<string, { m3: number; ha: number; count: number }>()
  for (const x of s) {
    const k = x.field?.trim() || 'ohne Angabe'
    const f = fields.get(k) ?? { m3: 0, ha: 0, count: 0 }
    f.m3 += x.m3; f.count++
    f.ha = Math.max(f.ha, x.area_ha ?? 0)
    fields.set(k, f)
  }
  return { total: s.reduce((a, x) => a + x.m3, 0), count: s.length, fields: [...fields.entries()].sort((a, b) => b[1].m3 - a[1].m3) }
}

/** Beispieldaten für die Demo */
export function manureDemo(uid: () => string): ManureEntry[] {
  const d = (n: number) => { const t = new Date(); t.setDate(t.getDate() - n); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}` }
  const e = (days: number, x: Omit<ManureEntry, 'id' | 'date' | 'created_by'>, who = 'Thomas'): ManureEntry => ({ id: uid(), date: d(days), created_by: who, created_at: `${d(days)}T10:00:00Z`, ...x })
  return [
    e(60, { kind: 'level', store: 'behaelter', m3: 90 }),
    e(60, { kind: 'level', store: 'alt12', m3: 40 }),
    e(60, { kind: 'level', store: 'alt34', m3: 35 }),
    e(60, { kind: 'level', store: 'neu12', m3: 70 }),
    e(60, { kind: 'level', store: 'neu34', m3: 60 }),
    e(45, { kind: 'pump', store: 'neu12', to_store: 'behaelter', m3: 50 }, 'Lukas'),
    e(30, { kind: 'spread', store: 'behaelter', m3: 60, field: 'Acker am Wald', area_ha: 3.5, note: 'Schleppschuh' }),
    e(20, { kind: 'pump', store: 'alt12', to_store: 'behaelter', m3: 30 }, 'Lukas'),
    e(5, { kind: 'level', store: 'neu34', m3: 95 }),
  ]
}
