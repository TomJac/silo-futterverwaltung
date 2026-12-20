// Lieferungen als Partien im Silo: Entnahmen werden der ältesten noch vorhandenen Lieferung zugeordnet (first in, first out).
import type { Delivery, FarmData, Mix } from './types'

export interface LotUse { mix: Mix; at: string; kg: number }
export interface Lot {
  delivery: Delivery
  uses: LotUse[]
  /** Abgang durch Inventur-Korrektur (Bestand niedriger als gerechnet) */
  correctedKg: number
  usedKg: number
  restKg: number
  /** Zeitpunkt, an dem die Lieferung aufgebraucht war */
  emptyAt: string | null
}

const T = (iso: string) => new Date(iso).getTime()
const EPS = 0.5

/** Alle Lieferungen eines Silos mit ihren Entnahmen */
export function siloLots(siloId: string, data: Pick<FarmData, 'deliveries' | 'mixes' | 'corrections'>): Lot[] {
  type Ev = { at: string; order: number; kind: 'd' | 'c' | 'm'; d?: Delivery; kg?: number; mix?: Mix }
  const evs: Ev[] = [
    ...data.deliveries.filter((d) => d.silo_id === siloId).map((d) => ({ at: d.delivered_at, order: 0, kind: 'd' as const, d })),
    ...data.corrections.filter((c) => c.silo_id === siloId).map((c) => ({ at: c.measured_at, order: 1, kind: 'c' as const, kg: c.measured_kg })),
    ...data.mixes.filter((m) => !m.parent_id).flatMap((m) => m.components.filter((c) => c.silo_id === siloId && c.kg > 0)
      .map((c) => ({ at: m.mixed_at, order: 2, kind: 'm' as const, kg: c.kg, mix: m }))),
  ].sort((a, b) => T(a.at) - T(b.at) || a.order - b.order)
  const lots: Lot[] = []
  // Bestand unbekannter Herkunft (vor der ersten Lieferung oder mehr laut Inventur)
  let loose = 0
  const open = () => lots.filter((l) => l.restKg > EPS)
  const take = (kg: number, at: string, mix?: Mix) => {
    let need = kg
    const fromLoose = Math.min(loose, need); loose -= fromLoose; need -= fromLoose
    for (const l of open()) {
      if (need <= EPS) break
      const k = Math.min(l.restKg, need)
      l.restKg -= k; need -= k
      if (mix) { l.uses.push({ mix, at, kg: k }); l.usedKg += k } else l.correctedKg += k
      if (l.restKg <= EPS) { l.restKg = 0; l.emptyAt = at }
    }
  }
  for (const e of evs) {
    if (e.kind === 'd') lots.push({ delivery: e.d!, uses: [], correctedKg: 0, usedKg: 0, restKg: e.d!.amount_kg, emptyAt: null })
    else if (e.kind === 'm') take(e.kg!, e.at, e.mix)
    else {
      const now = loose + open().reduce((a, l) => a + l.restKg, 0)
      const diff = e.kg! - now
      if (diff < 0) take(-diff, e.at)
      else loose += diff
    }
  }
  return lots
}

/** Partie zu einer Lieferung */
export function lotFor(delivery: Delivery, data: Pick<FarmData, 'deliveries' | 'mixes' | 'corrections'>): Lot | null {
  return siloLots(delivery.silo_id, data).find((l) => l.delivery.id === delivery.id) ?? null
}
