import { describe, expect, it } from 'vitest'
import { buyCalc, canSeePrices, defaultPrices, feedCost, priceAt, sellCalc } from './prices'
import type { PigPrice } from './types'

const pigPrices: PigPrice[] = [
  { id: '1', week_from: '2026-12-07', price_eur: 30, source: 'vezg' },
  { id: '2', week_from: '2026-12-14', price_eur: 31, source: 'vezg' },
  { id: '3', week_from: '2026-12-14', price_eur: 22, kind: 'kg8', source: 'hand' },
]
const data = { pigPrices, prices: defaultPrices('Thomas') }

describe('Ferkelpreise', () => {
  it('nimmt die Notierung der Woche, sonst die letzte davor', () => {
    expect(priceAt(pigPrices, 'kg25', '2026-12-16')?.price).toBe(31)
    expect(priceAt(pigPrices, 'kg25', '2026-12-10')?.price).toBe(30)
    expect(priceAt(pigPrices, 'kg25', '2026-12-30')?.exact).toBe(false)
    expect(priceAt(pigPrices, 'kg8', '2026-12-16')?.price).toBe(22)
  })
  it('Einkauf: 7,5 kg → 0,50 € Abzug, Qualitätszuschlag 17,25, 7 % MwSt.', () => {
    const c = buyCalc({ start_date: '2026-12-15', animal_count: 100, start_weight_kg: 7.5 }, data)
    expect(c.lines.map((l) => l.eur)).toEqual([22, -0.5, 17.25])
    expect(c.netPerPig).toBe(38.75)
    expect(c.vatPerPig).toBe(2.71)
    expect(c.grossPerPig).toBe(41.46)
    expect(c.netTotal).toBe(3875)
  })
  it('Einkauf aus dem 25-kg-Preis abgeleitet', () => {
    const d = { ...data, prices: { ...data.prices, buy: { ...data.prices.buy, source: 'derived' as const, derived_diff: 10 } } }
    expect(buyCalc({ start_date: '2026-12-15', animal_count: 1, start_weight_kg: 8 }, d).lines[0].eur).toBe(21)
  })
  it('Verkauf: 32 kg → 5 kg × 1,20 + 2 kg × 0,75, Qualität 17,50, Tierwohl 4,50', () => {
    const c = sellCalc({ event_date: '2026-12-16', count: 10, weight_kg: 320 }, data)
    expect(c.lines.map((l) => l.eur)).toEqual([31, 6, 1.5, 17.5, 4.5])
    expect(c.netPerPig).toBe(60.5)
    expect(c.grossPerPig).toBe(64.74)
    expect(c.grossTotal).toBe(647.35)
  })
  it('Verkauf: 27 kg nur Staffel bis 30 kg', () => {
    const c = sellCalc({ event_date: '2026-12-16', count: 1, weight_kg: 27 }, data)
    expect(c.lines.map((l) => l.eur)).toEqual([31, 2.4, 17.5, 4.5])
  })
  it('Preise nur für ausgewählte Personen', () => {
    expect(canSeePrices(data, 'Thomas')).toBe(true)
    expect(canSeePrices(data, 'Lukas')).toBe(false)
    expect(canSeePrices({ prices: defaultPrices() }, 'Lukas')).toBe(true)
  })
  it('Futterkosten aus dem Lieferpreis je Silo', () => {
    const mix = { id: 'm', mixed_at: '2026-12-10T06:00:00Z', components: [{ silo_id: 'a', kg: 900 }, { silo_id: 'b', kg: 100 }], additives: [] } as never
    const deliveries = [
      { id: 'd1', silo_id: 'a', delivered_at: '2026-12-01T10:00:00Z', price_eur_dt: 35 },
      { id: 'd2', silo_id: 'b', delivered_at: '2026-12-01T10:00:00Z', price_eur_dt: 50 },
    ] as never
    const c = feedCost([{ mix, at: Date.parse('2026-12-10T06:00:00Z'), kg: 500 }], { deliveries, mixes: [mix], silos: [], prices: data.prices })
    // 450 kg × 35 €/dt + 50 kg × 50 €/dt = 157,50 + 25 = 182,50
    expect(c.net).toBe(182.5)
    expect(c.gross).toBe(195.28)
    expect(c.missingKg).toBe(0)
  })
})

import { invoiceFor } from './prices'
describe('Rechnung Verkauf', () => {
  it('Positionen Basispreis, QS, 25–30 kg, über 30 kg (ohne Tierwohl)', () => {
    const inv = invoiceFor({ event_date: '2026-12-16', count: 10, weight_kg: 320 }, data)
    expect(inv.lines.map((l) => [l.qty, l.unit, l.price, l.amount])).toEqual([
      [10, 'Stück', 31, 310], [10, 'Stück', 17.5, 175], [50, 'kg', 1.2, 60], [20, 'kg', 0.75, 15],
    ])
    expect(inv.net).toBe(560)
    expect(inv.vat).toBe(39.2)
    expect(inv.gross).toBe(599.2)
  })
})

import { sameNotationResult } from './prices'
describe('Ergebnis bei gleicher Notierung', () => {
  it('rechnet den Verkauf mit der Notierung der Einstallwoche', () => {
    const batch = { id: 'b', stable: 'alt', start_date: '2026-12-08', animal_count: 10, start_weight_kg: 8, note: null } as never
    const sales = [{ id: 's', event_date: '2026-12-16', count: 10, weight_kg: 250 }] as never
    const d = { ...data, deliveries: [], mixes: [], silos: [] }
    const x = sameNotationResult({ batch, sales, feed: { bookings: [] } }, d)
    expect(x.startBasis?.price).toBe(30)
    expect(x.avgSalePrice).toBe(31)
    expect(x.sellActual - x.sellSame).toBe(10)
    expect(x.market).toBe(10)
  })
})

import { forecastResult } from './prices'
describe('Prognose Restferkel', () => {
  it('rechnet Restferkel mit aktuellem Gewicht zum heutigen Preis dazu', () => {
    const data = { pigPrices: [{ id: 'p', week_from: '2026-01-05', price_eur: 30, kind: 'kg25' as const, source: 'hand' as const }], prices: defaultPrices('T'), deliveries: [], mixes: [], silos: [] }
    data.prices.costs = { vet_per_pig: 0, other_per_pig: 0 }
    const batch = { id: 'b', stable: 'alt', start_date: '2026-01-05', animal_count: 10, start_weight_kg: null } as any
    const sale = { id: 's', stable: 'alt', event_date: '2026-02-20', kind: 'verkauf', count: 4, weight_kg: 120, created_by: 'T' } as any
    const r = { batch, sales: [sale], feed: { bookings: [] }, stock: { alive: 6 }, weightNowKg: 28 }
    const f = forecastResult(r, data, '2026-02-25')!
    // je Ferkel: 30 + 3 kg × 1,20 + 17,50 + 4,50 = 55,60 €
    expect(f.restSell).toBe(333.6)
    expect(f.net - f.actualNet).toBe(333.6)
    expect(f.total).toBe(10)
    expect(forecastResult({ ...r, sales: [] }, data, '2026-02-25')).toBeNull()
    expect(forecastResult({ ...r, stock: { alive: 0 } }, data, '2026-02-25')).toBeNull()
  })
})
