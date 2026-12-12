export type Stable = 'alt' | 'neu'
export const STABLES: { id: Stable; title: string }[] = [
  { id: 'alt', title: 'Alter Stall' },
  { id: 'neu', title: 'Neuer Stall' },
]

export interface Silo {
  id: string
  name: string
  sort_index: number
  capacity_kg: number
  reorder_threshold_kg: number
  lead_time_days: number
  feed_type: string | null
}

export interface Delivery {
  id: string
  silo_id: string
  delivered_at: string // ISO
  feed_type: string
  amount_kg: number
  supplier: string | null
  note_number: string | null
  scan_path: string | null
  created_by: string
  created_at?: string
}

export interface MixComponent { silo_id: string; kg: number }
export interface Additive { name: string; amount: number; unit: string; batch?: string }

export interface Mix {
  id: string
  mixed_at: string // ISO
  components: MixComponent[]
  additives: Additive[]
  feed_alt_kg: number
  feed_neu_kg: number
  note: string | null
  /** Schritt aus dem Mischplan, z. B. "M3" */
  plan_step?: string | null
  created_by: string
  created_at?: string
}

/** Mischplan je Durchgang: Schritt M1, M2 … mit kg je Futtersorte und Zusatzstoff */
export interface MixPlanStep { no: string; feeds: Record<string, number>; additives: Record<string, number> }
export interface MixPlan { feeds: string[]; additives: string[]; steps: MixPlanStep[] }

export interface StockCorrection {
  id: string
  silo_id: string
  measured_at: string
  measured_kg: number
  note: string | null
  created_by: string
}

export interface Batch {
  id: string
  stable: Stable
  start_date: string // yyyy-mm-dd
  animal_count: number
  /** Einstallgewicht in kg pro Tier */
  start_weight_kg?: number | null
  /** Herkunft der Ferkel */
  supplier?: string | null
  note: string | null
}

export type { GrowthSettings } from "./domain"
import type { GrowthSettings } from "./domain"

/** Abgang: Verkauf (mit Gesamtgewicht und Abnehmer) oder Verlust */
export interface AnimalEvent {
  id: string
  stable: Stable
  event_date: string // yyyy-mm-dd
  kind: 'verkauf' | 'verlust'
  count: number
  weight_kg: number | null // Gesamtgewicht beim Verkauf
  partner: string | null   // Abnehmer
  note: string | null      // z. B. Verlustursache
  created_by: string
}

export interface FarmData {
  events: AnimalEvent[]
  batches: Batch[]
  growth: GrowthSettings
  mixPlan: MixPlan
  silos: Silo[]
  deliveries: Delivery[]
  mixes: Mix[]
  corrections: StockCorrection[]
}
