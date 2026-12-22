import type { AnimalEvent, JournalEntry, Task, Batch, Delivery, FarmData, GrowthSettings, Mix, MixPlan, PigPrice, PriceSettings, EnergyEntry, ManureEntry, Silo, StockCorrection } from '../types'

export type NewDelivery = Omit<Delivery, 'id' | 'scan_path' | 'created_at'>
export type NewMix = Omit<Mix, 'id' | 'created_at'> & { id?: string }
export type NewCorrection = Omit<StockCorrection, 'id'>

export interface Member { user_id: string; display_name: string; role: 'owner' | 'member' }

/** Gemeinsame Schnittstelle für Demo-Modus (Browser-Speicher) und Supabase. */
export interface Api {
  mode: 'demo' | 'cloud' | 'local'
  userName: string
  load(): Promise<FarmData>
  /** Ruft `cb` auf, wenn andere Geräte etwas geändert haben. Gibt eine Abmeldefunktion zurück. */
  subscribe(cb: () => void): () => void
  updateSilo(silo: Silo): Promise<void>
  addDelivery(d: NewDelivery, scan?: Blob): Promise<void>
  updateDelivery(d: Delivery): Promise<void>
  deleteDelivery(id: string): Promise<void>
  addMix(m: NewMix): Promise<void>
  updateMix(m: Mix): Promise<void>
  deleteMix(id: string): Promise<void>
  /** Mischung in die Fütterung fördern (Mengen je Stall + Zeitpunkt) */
  conveyMix(id: string, feeds: Pick<Mix, 'feed_alt_kg' | 'feed_neu_kg' | 'feed_tenne_kg' | 'feed_alt_comps' | 'feed_neu_comps' | 'feed_alt_batch' | 'feed_neu_batch'>, at: string): Promise<void>
  updateFeedSilos(f: { alt: number; neu: number }): Promise<void>
  updatePrices(p: PriceSettings): Promise<void>
  saveEnergy(x: Omit<EnergyEntry, 'id'> & { id?: string }): Promise<void>
  deleteEnergy(id: string): Promise<void>
  saveManure(x: Omit<ManureEntry, 'id'> & { id?: string }): Promise<void>
  deleteManure(id: string): Promise<void>
  addCorrection(c: NewCorrection): Promise<void>
  updateCorrection(c: StockCorrection): Promise<void>
  deleteCorrection(id: string): Promise<void>
  addBatch(b: Omit<Batch, 'id'>): Promise<void>
  importBatches(items: { batch: Batch; events: AnimalEvent[] }[]): Promise<void>
  /** Sicherungen (nur lokaler Server und Demo) */
  backups?: {
    list(): Promise<BackupInfo[]>
    url(name: string): string
    /** Stand aus einer Sicherung (Name) oder aus einer hochgeladenen Datei (Daten) übernehmen */
    restore(from: { backup: string } | { data: unknown }): Promise<void>
  }
  addEvent(e: Omit<AnimalEvent, 'id'>): Promise<void>
  addJournal(j: Omit<JournalEntry, 'id'>): Promise<void>
  saveTask(t: Omit<Task, 'id'> & { id?: string }): Promise<void>
  deleteTask(id: string): Promise<void>
  deleteJournal(id: string): Promise<void>
  /** Eigene Notiz ändern */
  updateJournal(j: JournalEntry): Promise<void>
  updateEvent(e: AnimalEvent): Promise<void>
  deleteEvent(id: string): Promise<void>
  updateBatch(b: Batch): Promise<void>
  deleteBatch(id: string): Promise<void>
  updateGrowth(g: GrowthSettings): Promise<void>
  updateMixPlan(p: MixPlan): Promise<void>
  updatePeople(people: string[], lockMinutes: number): Promise<void>
  savePigPrice(p: Omit<PigPrice, 'id' | 'created_at'>): Promise<void>
  deletePigPrice(id: string): Promise<void>
  scanUrl(path: string): Promise<string | null>
  // Mehrbenutzer (nur Cloud)
  farmInfo?(): Promise<{ name: string; invite_code: string; members: Member[]; isOwner: boolean }>
  savePushSubscription?(sub: PushSubscriptionJSON): Promise<void>
  signOut?(): Promise<void>
  /** Nur lokaler Server: offline? und wie viele Einträge warten auf Übertragung */
  offlineInfo?(): { offline: boolean; pending: number }
}

/** Eindeutige ID. crypto.randomUUID gibt es nur bei https/localhost; im Hof-Netz per http daher mit Ersatz. */
export const uid = (): string => {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export interface BackupInfo { name: string; size: number; at: string; safety?: boolean }
