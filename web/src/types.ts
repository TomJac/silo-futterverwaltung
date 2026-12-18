/** Alle Ställe, die gefüttert werden; die Tenne nimmt Restferkel auf. */
export type Stable = 'alt' | 'neu' | 'tenne'
export type BatchStable = 'alt' | 'neu'
export const STABLES: { id: Stable; title: string }[] = [
  { id: 'neu', title: 'Neuer Stall' },
  { id: 'alt', title: 'Alter Stall' },
  { id: 'tenne', title: 'Tenne' },
]
/** Ställe, die in Durchgängen belegt werden */
export const BATCH_STABLES = STABLES.filter((s): s is { id: BatchStable; title: string } => s.id !== 'tenne')
export const stableTitle = (id: string) => STABLES.find((s) => s.id === id)?.title ?? id
export type SizeClass = 'gross' | 'mittel' | 'klein'
export const SIZE_CLASSES: { id: SizeClass; title: string }[] = [
  { id: 'gross', title: 'Groß' }, { id: 'mittel', title: 'Mittel' }, { id: 'klein', title: 'Klein' },
]

/** Vermerk der letzten Korrektur */
export interface Edited { edited_at?: string | null; edited_by?: string | null }

export interface Silo {
  id: string
  name: string
  sort_index: number
  capacity_kg: number
  reorder_threshold_kg: number
  lead_time_days: number
  feed_type: string | null
  /** Silo-Nummer auf dem Lieferschein */
  note_silo_no?: number | null
}

export interface Delivery extends Edited {
  id: string
  silo_id: string
  delivered_at: string // ISO
  feed_type: string
  amount_kg: number
  supplier: string | null
  note_number: string | null
  scan_path: string | null
  /** Futterpreis netto in € je dt (100 kg) */
  price_eur_dt?: number | null
  created_by: string
  created_at?: string
}

export interface MixComponent { silo_id: string; kg: number }
export interface Additive { name: string; amount: number; unit: string; batch?: string }

export interface Mix extends Edited {
  id: string
  mixed_at: string // ISO
  components: MixComponent[]
  additives: Additive[]
  feed_alt_kg: number
  feed_neu_kg: number
  feed_tenne_kg?: number | null
  /** Gezielt in diese Abteile gefördert (leer = alle Abteile des Stalls) */
  feed_alt_comps?: number[] | null
  feed_neu_comps?: number[] | null
  /** Direkt auf diesen Durchgang gebucht (bei zwei Durchgängen im Stall) */
  feed_alt_batch?: string | null
  feed_neu_batch?: string | null
  /** Zeitpunkt der Förderung in die Fütterung; fehlt + keine Mengen = liegt noch im Mischer */
  conveyed_at?: string | null
  note: string | null
  /** Teilentnahme: Rest, der nach einer Förderung im Mischer blieb (ohne eigene Silo-Entnahme) */
  carry_kg?: number | null
  /** Ursprüngliche Mischung des Rests */
  parent_id?: string | null
  /** Schritt aus dem Mischplan, z. B. "M3" */
  plan_step?: string | null
  created_by: string
  created_at?: string
}

/** Mischplan je Durchgang: Schritt M1, M2 … mit kg je Futtersorte und Zusatzstoff */
export interface MixPlanStep { no: string; feeds: Record<string, number>; additives: Record<string, number> }
export interface MixPlan { feeds: string[]; additives: string[]; steps: MixPlanStep[] }

export interface StockCorrection extends Edited {
  id: string
  silo_id: string
  measured_at: string
  measured_kg: number
  note: string | null
  created_by: string
}

export interface Batch extends Edited {
  id: string
  stable: BatchStable
  start_date: string // yyyy-mm-dd
  animal_count: number
  /** Einstallgewicht in kg pro Tier */
  start_weight_kg?: number | null
  /** Herkunft der Ferkel */
  supplier?: string | null
  /** Belegte Abteile 1–4 (leer = ganzer Stall) */
  compartments?: number[] | null
  note: string | null
  /** Ist-Werte laut Abrechnung (z. B. aus dem Excel-Import): Einkauf netto gesamt und 8-kg-Notierung */
  buy_net_eur?: number | null
  buy_basis_eur?: number | null
  /** Futter laut Abrechnung, wenn nicht über Mischungen gebucht (Import) */
  feed_import?: { name: string; kg: number; eur_dt: number | null }[] | null
  /** Kosten laut Abrechnung in € (ersetzen die Pauschalen) */
  cost_override?: { vet?: number | null; power?: number | null; gas?: number | null; other?: number | null } | null
}

export type { GrowthSettings } from "./domain"
import type { GrowthSettings } from "./domain"

/** Abgang: Verkauf (mit Gesamtgewicht und Abnehmer) oder Verlust */
export interface AnimalEvent extends Edited {
  id: string
  stable: Stable
  event_date: string // yyyy-mm-dd
  /** abschluss: Durchgang beendet; count = Abweichung der Tierbilanz (positiv = Tiere fehlen, negativ = zu viele) */
  kind: 'verkauf' | 'verlust' | 'umstallung' | 'abschluss'
  count: number
  /** Gesamtgewicht (Verkauf, Verlust, optional Umstallung) */
  weight_kg: number | null
  /** Ziel bei Umstallung */
  to_stable?: Stable | null
  /** Größenklasse bei Verlusten */
  size_class?: SizeClass | null
  /** Ort eines Verlusts: Abteil 1–4 (Tenne: leer) */
  compartment?: number | null
  /** Bucht 1–4 (leer bei Krankenbucht) */
  pen?: number | null
  /** Verlust in der Krankenbucht des Abteils */
  sick_bay?: boolean | null
  /** Betroffener Durchgang, wenn im Stall mehrere Gruppen stehen (sonst automatisch: Restferkel zuerst) */
  batch_id?: string | null
  partner: string | null   // Abnehmer
  /** Rechnung zum Verkauf: Nummer, Datum und Anschrift des Käufers */
  invoice_no?: string | null
  invoice_date?: string | null
  invoice_address?: string | null
  /** Verkauf laut Abrechnung: Erlös netto gesamt ohne Tierwohl, und VEZG-Notierung */
  price_net_eur?: number | null
  basis_eur?: number | null
  note: string | null      // z. B. Verlustursache
  created_by: string
}

/** Eintrag im Bestandstagebuch */
/** Stelle einer Notiz: Abteil (leer in der Tenne) und Bucht (leer = ganzes Abteil) */
export interface NoteSpot { compartment: number | null; pen: number | null }
/** Alle Stellen einer Notiz (leer = ganzer Stall) */
export function noteSpots(j: { compartment?: number | null; pen?: number | null; spots?: NoteSpot[] | null }): NoteSpot[] {
  if (j.spots?.length) return j.spots
  if (j.compartment || j.pen) return [{ compartment: j.compartment ?? null, pen: j.pen ?? null }]
  return []
}
/** Trifft die Notiz Abteil c (und Bucht p, wenn angegeben)? */
export function noteAt(j: Parameters<typeof noteSpots>[0], c: number | null, p?: number | null) {
  return noteSpots(j).some((s) => (c == null || s.compartment === c) && (p == null || s.pen === p))
}
/** Text wie "Abteil 1 · Bucht 2, 3 / Abteil 4" bzw. "Bucht 1, 2" */
export function noteSpotsText(j: Parameters<typeof noteSpots>[0]) {
  const spots = noteSpots(j)
  const byComp = new Map<number | null, (number | null)[]>()
  for (const s of spots) byComp.set(s.compartment, [...(byComp.get(s.compartment) ?? []), s.pen])
  return [...byComp.entries()].sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0)).map(([c, pens]) => {
    const ps = pens.filter((p): p is number => p != null).sort((a, b) => a - b)
    const whole = pens.some((p) => p == null)
    const pt = !whole && ps.length ? `Bucht ${ps.join(', ')}` : ''
    return c ? `Abteil ${c}${pt ? ` · ${pt}` : ''}` : pt
  }).filter(Boolean).join(' / ')
}
export interface JournalEntry {
  id: string
  stable: Stable
  entry_date: string // yyyy-mm-dd
  category: string | null
  text: string
  /** Abteil 1–4 (leer = ganzer Stall) */
  compartment?: number | null
  /** Bucht 1–4 im Abteil */
  pen?: number | null
  /** Mehrere Stellen (Abteil/Bucht); wenn gesetzt, gilt diese Liste statt compartment/pen */
  spots?: NoteSpot[] | null
  created_by: string
  created_at?: string
  /** Zeitpunkt der letzten Bearbeitung */
  edited_at?: string | null
}
/** Aufbau der Ställe: Abteile je Stall und Buchten je Abteil */
export const COMPARTMENTS = 4
export const PENS = 4
/** Buchten in der Tenne */
export const TENNE_PENS = 4
/** Standard-Vorlagen für Notizen: Text und passende Kategorie */
export const NOTE_TEMPLATES: { text: string; category: string }[] = [
  { text: 'Stall gewaschen', category: 'Reinigung' },
  { text: 'Stall desinfiziert', category: 'Reinigung' },
  { text: 'Tröge gereinigt', category: 'Reinigung' },
  { text: 'Heizung ein', category: 'Technik/Lüftung' },
]
export const JOURNAL_CATEGORIES = ['Beobachtung', 'Behandlung', 'Tierarzt', 'Futter/Wasser', 'Technik/Lüftung', 'Reinigung']

/** Aufgabe auf der TODO-Liste */
export interface Task {
  id: string
  title: string
  details: string | null
  area: string | null
  priority: 'hoch' | 'normal' | 'niedrig'
  due_date: string | null
  assignee: string | null
  done: boolean
  done_by: string | null
  done_at: string | null
  created_by: string
  created_at?: string
}
export const TASK_AREAS = ['Allgemein', 'Alter Stall', 'Neuer Stall', 'Tenne', 'Silos', 'Mischer', 'Fütterung', 'Hof/Maschinen']

/** Ferkelpreis je Woche (VEZG-Vereinigungspreis, 25 kg / 200er Gruppe), automatisch abgelesen oder von Hand */
export interface PigPrice {
  id: string
  /** Montag der Notierungswoche */
  week_from: string
  price_eur: number
  /** Notierung: 25 kg (VEZG, Verkauf) oder 8 kg (Basispreis Einkauf). Fehlt = 25 kg */
  kind?: PigPriceKind | null
  source: 'vezg' | 'rvv' | 'hand' | 'demo'
  created_by?: string | null
  created_at?: string
}

export type PigPriceKind = 'kg25' | 'kg8'

/** Einstellungen für Ferkelpreise (Einkauf / Verkauf) */
export interface PriceSettings {
  /** Personen, die Preise sehen und bearbeiten dürfen */
  viewers: string[]
  vat_pct: number
  buy: {
    base_kg: number
    /** Abzug je kg unter dem Basisgewicht */
    below_per_kg: number
    /** Zuschlag je kg über dem Basisgewicht */
    above_per_kg: number
    quality: number
    /** 8-kg-Basispreis: von Hand je Woche oder aus dem VEZG-25-kg-Preis minus Abstand */
    source: 'hand' | 'derived'
    derived_diff: number
  }
  sell: {
    base_kg: number
    /** Zuschlag je kg von Basisgewicht bis band_to_kg */
    band_per_kg: number
    band_to_kg: number
    /** Zuschlag je kg über band_to_kg */
    above_per_kg: number
    /** Abzug je kg unter dem Basisgewicht */
    below_per_kg: number
    quality: number
    welfare: number
  }
  /** Angaben für Rechnungen (Verkauf) */
  invoice?: InvoiceSettings
  /** Pauschale Kosten je eingestalltem Ferkel (Ergebnis je Durchgang) */
  costs?: { vet_per_pig: number; other_per_pig: number; power_per_pig?: number; gas_per_pig?: number }
}

export interface InvoiceSettings {
  /** Absender: Name und Anschrift, mehrzeilig */
  seller: string
  tax_no: string
  iban: string
  bank: string
  prefix: string
  next_no: number
}

/** Energie: Flüssiggas-Lieferung, Gas-Füllstand (%) oder Stromzählerstand */
export interface EnergyEntry extends Edited {
  id: string
  kind: 'gas_delivery' | 'gas_level' | 'power'
  date: string // yyyy-mm-dd
  /** Füllstand Gastank in % (Messung oder nach Lieferung) */
  pct?: number | null
  liters?: number | null
  /** Gaspreis € je Liter */
  price_eur?: number | null
  kwh?: number | null
  note?: string | null
  created_by: string
  created_at?: string
}

/** Gülle: Füllstand gemessen, Umpumpen zwischen Lagern oder Ausbringung aufs Feld */
export interface ManureEntry extends Edited {
  id: string
  kind: 'level' | 'pump' | 'spread'
  date: string // yyyy-mm-dd
  /** Lager (Messung) bzw. Quelle (Umpumpen, Ausbringung) */
  store: string
  /** Ziel beim Umpumpen */
  to_store?: string | null
  m3: number
  /** Ausbringung: Fläche / Schlag und Größe */
  field?: string | null
  area_ha?: number | null
  note?: string | null
  created_by: string
  created_at?: string
}

export interface FarmData {
  /** Gülle-Lager: Messungen, Umpumpen, Ausbringung */
  manure: ManureEntry[]
  /** Flüssiggas und Strom */
  energy: EnergyEntry[]
  prices: PriceSettings
  /** Ferkelpreise je Woche, neueste zuletzt egal: wird nach week_from sortiert */
  pigPrices: PigPrice[]
  /** Benutzer, die auf dem Sperrbildschirm zur Auswahl stehen */
  people: string[]
  /** Fassungsvermögen der Fütterungssilos in kg */
  feedSilos: { alt: number; neu: number }
  /** Nach so vielen Minuten ohne Bedienung erscheint der Sperrbildschirm (0 = nie) */
  lockMinutes: number
  tasks: Task[]
  journal: JournalEntry[]
  events: AnimalEvent[]
  batches: Batch[]
  growth: GrowthSettings
  mixPlan: MixPlan
  silos: Silo[]
  deliveries: Delivery[]
  mixes: Mix[]
  corrections: StockCorrection[]
}
