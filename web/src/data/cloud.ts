import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { FarmData, PigPrice, PriceSettings, EnergyEntry, ManureEntry } from '../types'
import { defaultPrices } from '../prices'
import { OPS } from './ops'
import { uid, type Api, type Member } from './api'
import { DEFAULT_GROWTH } from '../domain'
import { DEFAULT_MIX_PLAN } from '../mixplan'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
export const cloudConfigured = Boolean(url && key)
export const supabase: SupabaseClient | null = cloudConfigured ? createClient(url!, key!) : null

// Supabase liefert max. 1000 Zeilen pro Abfrage, daher seitenweise laden.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function fetchAll<T>(q: () => any): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q().range(from, from + 999)
    if (error) throw error
    rows.push(...data)
    if (data.length < 1000) return rows
  }
}

const num = <T extends Record<string, unknown>>(row: T, keys: (keyof T)[]) => {
  for (const k of keys) (row as Record<string, unknown>)[k as string] = Number(row[k] ?? 0)
  return row
}

/** Felder, die beim Bearbeiten nicht überschrieben werden */
const strip = <T extends object>(row: T) => {
  const { id: _i, created_at: _c, farm_id: _f, ...rest } = row as T & { id?: unknown; created_at?: unknown; farm_id?: unknown }
  return rest
}

export async function myFarm(): Promise<{ farmId: string; displayName: string } | null> {
  const { data } = await supabase!.from('farm_members').select('farm_id, display_name').limit(1).maybeSingle()
  return data ? { farmId: data.farm_id, displayName: data.display_name } : null
}

export function createCloudApi(farmId: string, userName: string): Api {
  const db = supabase!
  const check = ({ error }: { error: unknown }) => { if (error) throw error }
  /** Energie liegt als jsonb in farms.energy (Migration 023). Fehlt die Spalte, bleibt die Liste leer. */
  const readEnergy = async (strict = false): Promise<EnergyEntry[]> => {
    const { data, error } = await db.from('farms').select('energy').eq('id', farmId).single()
    if (error) { if (strict) throw new Error('In der Datenbank fehlt das Feld für Energie-Daten (Migration 023_energy.sql).'); return [] }
    return (data?.energy as EnergyEntry[] | null) ?? []
  }
  /** Gülle liegt als jsonb in farms.manure (Migration 026). */
  const readManure = async (strict = false): Promise<ManureEntry[]> => {
    const { data, error } = await db.from('farms').select('manure').eq('id', farmId).single()
    if (error) { if (strict) throw new Error('In der Datenbank fehlt das Feld für Gülle-Daten (Migration 026_manure.sql).'); return [] }
    return (data?.manure as ManureEntry[] | null) ?? []
  }
  return {
    mode: 'cloud',
    userName,
    async load(): Promise<FarmData> {
      const [silos, deliveries, mixes, corrections, batches, farm, members, events, journal, tasks] = await Promise.all([
        fetchAll<any>(() => db.from('silos').select('*').eq('farm_id', farmId).order('sort_index')),
        fetchAll<any>(() => db.from('deliveries').select('*').eq('farm_id', farmId).order('delivered_at')),
        fetchAll<any>(() => db.from('mixes').select('*').eq('farm_id', farmId).order('mixed_at')),
        fetchAll<any>(() => db.from('stock_corrections').select('*').eq('farm_id', farmId).order('measured_at')),
        fetchAll<any>(() => db.from('batches').select('*').eq('farm_id', farmId).order('start_date')),
        db.from('farms').select('growth, mix_plan, people, lock_minutes, feed_silos, pig_prices, prices').eq('id', farmId).single(),
        db.from('farm_members').select('display_name').eq('farm_id', farmId),
        fetchAll<any>(() => db.from('animal_events').select('*').eq('farm_id', farmId).order('event_date')),
        fetchAll<any>(() => db.from('journal_entries').select('*').eq('farm_id', farmId).order('entry_date')),
        fetchAll<any>(() => db.from('tasks').select('*').eq('farm_id', farmId).order('created_at')),
      ])
      return {
        silos: silos.map((s) => num(s, ['capacity_kg', 'reorder_threshold_kg', 'lead_time_days', 'sort_index'])),
        deliveries: deliveries.map((d) => num(d, ['amount_kg', 'price_eur_dt'])),
        mixes: mixes.map((m) => num(m, ['feed_alt_kg', 'feed_neu_kg', 'feed_tenne_kg'])),
        corrections: corrections.map((c) => num(c, ['measured_kg'])),
        batches: batches.map((b) => ({ ...num(b, ['animal_count']), start_weight_kg: b.start_weight_kg == null ? null : Number(b.start_weight_kg), buy_net_eur: b.buy_net_eur == null ? null : Number(b.buy_net_eur), buy_basis_eur: b.buy_basis_eur == null ? null : Number(b.buy_basis_eur) })),
        growth: farm.data?.growth ?? structuredClone(DEFAULT_GROWTH),
        mixPlan: farm.data?.mix_plan ?? structuredClone(DEFAULT_MIX_PLAN),
        people: [...new Set([...((farm.data?.people as string[] | null) ?? []), ...(members.data ?? []).map((m: { display_name: string }) => m.display_name)])],
        lockMinutes: farm.data?.lock_minutes ?? 30,
        feedSilos: farm.data?.feed_silos ?? { alt: 4000, neu: 4000 },
        pigPrices: (farm.data?.pig_prices as PigPrice[] | null) ?? [],
        prices: (farm.data?.prices as PriceSettings | null) ?? defaultPrices(),
        energy: await readEnergy(),
        manure: await readManure(),
        journal,
        tasks,
        events: events.map((e) => ({ ...num(e, ['count']), weight_kg: e.weight_kg == null ? null : Number(e.weight_kg), price_net_eur: e.price_net_eur == null ? null : Number(e.price_net_eur), basis_eur: e.basis_eur == null ? null : Number(e.basis_eur) })),
      }
    },
    subscribe(cb) {
      let timer: number | undefined
      const ping = () => { clearTimeout(timer); timer = window.setTimeout(cb, 300) }
      const ch = db.channel('farm-' + farmId)
      for (const table of ['silos', 'deliveries', 'mixes', 'stock_corrections', 'batches', 'animal_events', 'journal_entries', 'tasks'])
        ch.on('postgres_changes', { event: '*', schema: 'public', table, filter: `farm_id=eq.${farmId}` }, ping)
      ch.subscribe()
      return () => { db.removeChannel(ch) }
    },
    async updateSilo(s) {
      check(await db.from('silos').update({ name: s.name, capacity_kg: s.capacity_kg, reorder_threshold_kg: s.reorder_threshold_kg,
        lead_time_days: s.lead_time_days, feed_type: s.feed_type, note_silo_no: s.note_silo_no ?? null }).eq('id', s.id))
    },
    async addDelivery(d, scan) {
      const id = uid()
      let scan_path: string | null = null
      if (scan) {
        scan_path = `${farmId}/${id}.jpg`
        check(await db.storage.from('delivery-notes').upload(scan_path, scan, { contentType: 'image/jpeg' }))
      }
      check(await db.from('deliveries').insert({ ...d, id, scan_path, farm_id: farmId }))
    },
    async deleteDelivery(id) { check(await db.from('deliveries').delete().eq('id', id)) },
    async addMix(m) { check(await db.from('mixes').insert({ ...m, farm_id: farmId })) },
    async conveyMix(id, f, at) { check(await db.from('mixes').update({ ...f, conveyed_at: at }).eq('id', id)) },
    async updateFeedSilos(f) { check(await db.from('farms').update({ feed_silos: f }).eq('id', farmId)) },
    async saveEnergy(x) {
      const d = { energy: await readEnergy(true) } as FarmData
      OPS.saveEnergy(d, [x], uid)
      check(await db.from('farms').update({ energy: d.energy }).eq('id', farmId))
    },
    async deleteEnergy(id) {
      const d = { energy: await readEnergy(true) } as FarmData
      OPS.deleteEnergy(d, [id])
      check(await db.from('farms').update({ energy: d.energy }).eq('id', farmId))
    },
    async saveManure(x) {
      const d = { manure: await readManure(true) } as FarmData
      OPS.saveManure(d, [x], uid)
      check(await db.from('farms').update({ manure: d.manure }).eq('id', farmId))
    },
    async deleteManure(id) {
      const d = { manure: await readManure(true) } as FarmData
      OPS.deleteManure(d, [id])
      check(await db.from('farms').update({ manure: d.manure }).eq('id', farmId))
    },
    async updatePrices(p) { check(await db.from('farms').update({ prices: p }).eq('id', farmId)) },
    async deleteMix(id) { check(await db.from('mixes').delete().eq('parent_id', id)); check(await db.from('mixes').delete().eq('id', id)) },
    async addCorrection(c) { check(await db.from('stock_corrections').insert({ ...c, farm_id: farmId })) },
    async saveTask(t) {
      const { id, ...rest } = t
      check(id ? await db.from('tasks').update(rest).eq('id', id) : await db.from('tasks').insert({ ...rest, farm_id: farmId }))
    },
    async deleteTask(id) { check(await db.from('tasks').delete().eq('id', id)) },
    async addJournal(j) { check(await db.from('journal_entries').insert({ ...j, farm_id: farmId })) },
    async deleteJournal(id) { check(await db.from('journal_entries').delete().eq('id', id)) },
    async updateJournal(j) { check(await db.from('journal_entries').update({ stable: j.stable, entry_date: j.entry_date, category: j.category, text: j.text, compartment: j.compartment ?? null, pen: j.pen ?? null, spots: j.spots ?? null, edited_at: new Date().toISOString() }).eq('id', j.id)) },
    async addEvent(e) { check(await db.from('animal_events').insert({ ...e, farm_id: farmId })) },
    async deleteEvent(id) { check(await db.from('animal_events').delete().eq('id', id)) },
    async importBatches(items) {
      if (!items.length) return
      check(await db.from('batches').insert(items.map((x) => ({ ...x.batch, farm_id: farmId }))))
      const evs = items.flatMap((x) => x.events)
      if (evs.length) check(await db.from('animal_events').insert(evs.map((e) => ({ ...e, farm_id: farmId }))))
    },
    async addBatch(b) { check(await db.from('batches').insert({ ...b, farm_id: farmId })) },
    async updateBatch(b) { check(await db.from('batches').update({ start_date: b.start_date, animal_count: b.animal_count, start_weight_kg: b.start_weight_kg ?? null, supplier: b.supplier ?? null, compartments: b.compartments ?? null, note: b.note ?? null, buy_net_eur: b.buy_net_eur ?? null, buy_basis_eur: b.buy_basis_eur ?? null, edited_by: b.edited_by ?? null, edited_at: new Date().toISOString() }).eq('id', b.id)) },
    async updateDelivery(x) { check(await db.from('deliveries').update({ ...strip(x), edited_at: new Date().toISOString() }).eq('id', x.id)) },
    async updateMix(m) { check(await db.from('mixes').update({ ...strip(m), edited_at: new Date().toISOString() }).eq('id', m.id)) },
    async updateCorrection(c) { check(await db.from('stock_corrections').update({ ...strip(c), edited_at: new Date().toISOString() }).eq('id', c.id)) },
    async deleteCorrection(id) { check(await db.from('stock_corrections').delete().eq('id', id)) },
    async updateEvent(e) { check(await db.from('animal_events').update({ ...strip(e), edited_at: new Date().toISOString() }).eq('id', e.id)) },
    async deleteBatch(id) { check(await db.from('batches').delete().eq('id', id)) },
    async updateMixPlan(p) { check(await db.from('farms').update({ mix_plan: p }).eq('id', farmId)) },
    async savePigPrice(p) {
      const { data: f } = await db.from('farms').select('pig_prices').eq('id', farmId).single()
      const d = { pigPrices: (f?.pig_prices as PigPrice[] | null) ?? [] } as FarmData
      OPS.savePigPrice(d, [p], uid)
      check(await db.from('farms').update({ pig_prices: d.pigPrices }).eq('id', farmId))
    },
    async deletePigPrice(id) {
      const { data: f } = await db.from('farms').select('pig_prices').eq('id', farmId).single()
      check(await db.from('farms').update({ pig_prices: ((f?.pig_prices as PigPrice[] | null) ?? []).filter((x) => x.id !== id) }).eq('id', farmId))
    },
    async updatePeople(p, m) { check(await db.from('farms').update({ people: p, lock_minutes: m }).eq('id', farmId)) },
    async updateGrowth(g) { check(await db.from('farms').update({ growth: g }).eq('id', farmId)) },
    async scanUrl(path) {
      const { data } = await db.storage.from('delivery-notes').createSignedUrl(path, 3600)
      return data?.signedUrl ?? null
    },
    async farmInfo() {
      const [{ data: farm }, { data: members }, { data: user }] = await Promise.all([
        db.from('farms').select('name, invite_code').eq('id', farmId).single(),
        db.from('farm_members').select('user_id, display_name, role').eq('farm_id', farmId),
        db.auth.getUser(),
      ])
      const list = (members ?? []) as Member[]
      return { name: farm?.name ?? '', invite_code: farm?.invite_code ?? '', members: list,
               isOwner: list.some((m) => m.user_id === user.user?.id && m.role === 'owner') }
    },
    async savePushSubscription(sub) {
      check(await db.from('push_subscriptions').upsert({ endpoint: sub.endpoint, farm_id: farmId,
        p256dh: sub.keys?.p256dh, auth: sub.keys?.auth }))
    },
    async signOut() { await db.auth.signOut() },
  }
}
