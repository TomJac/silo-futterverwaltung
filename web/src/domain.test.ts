import { describe, it, expect } from 'vitest'
import { stockAt, avgDailyUsage, forecast, dailyPerStable } from './domain'

const DAY = 86_400_000
const now = new Date('2026-12-12T12:00:00').getTime()
const iso = (ms: number) => new Date(ms).toISOString()
const silo = { id: 'a', capacity_kg: 30000, reorder_threshold_kg: 7500, lead_time_days: 2 }

// 20 t geliefert vor 10 Tagen, danach täglich 1 t entnommen
const data = {
  deliveries: [{ silo_id: 'a', delivered_at: iso(now - 10 * DAY - 1000), amount_kg: 20000 }],
  mixes: Array.from({ length: 10 }, (_, i) => ({
    mixed_at: iso(now - (10 - i) * DAY + 1000),
    components: [{ silo_id: 'a', kg: 1000 }, { silo_id: 'b', kg: 200 }],
    feed_alt_kg: 700, feed_neu_kg: 500,
  })),
  corrections: [] as { silo_id: string; measured_at: string; measured_kg: number }[],
}

describe('Bestand und Prognose', () => {
  it('berechnet den Bestand aus Lieferungen minus Entnahmen', () => {
    expect(stockAt('a', data, now)).toBe(10000)
  })
  it('setzt nach einer Inventur auf den gemessenen Wert', () => {
    const d = { ...data, corrections: [{ silo_id: 'a', measured_at: iso(now - 2 * DAY - 5000), measured_kg: 5000 }] }
    // Danach noch 2 Entnahmen à 1 t
    expect(stockAt('a', d, now)).toBe(3000)
  })
  it('mittelt den Tagesverbrauch', () => {
    expect(avgDailyUsage('a', data, 14, now)).toBeCloseTo(1000, -1)
  })
  it('liefert Leer-Datum und Bestelldatum', () => {
    const f = forecast(silo, data, 14, now)
    expect(f.daysLeft).toBeCloseTo(10, 0)
    // Meldebestand 7,5 t ist bei 1 t/Tag nach 2,5 Tagen erreicht, Lieferzeit-Grenze erst nach 8 Tagen
    expect((f.orderByDate!.getTime() - now) / DAY).toBeCloseTo(2.5, 0)
    expect(f.needsOrderNow).toBe(false)
  })
  it('meldet Bestellbedarf unter dem Meldebestand', () => {
    const f = forecast({ ...silo, reorder_threshold_kg: 12000 }, data, 14, now)
    expect(f.needsOrderNow).toBe(true)
  })
  it('ohne Verbrauch gibt es kein Leer-Datum', () => {
    expect(forecast(silo, { ...data, mixes: [] }, 14, now).emptyDate).toBeNull()
  })
  it('summiert Fütterung pro Stall und Tag', () => {
    const rows = dailyPerStable(data, 7, new Date(now))
    expect(rows).toHaveLength(7)
    expect(rows.reduce((s, r) => s + r.alt, 0)).toBe(700 * 6)
  })
})
