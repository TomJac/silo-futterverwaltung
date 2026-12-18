import { describe, expect, it } from 'vitest'
import { deDate, deNum, parseExcelBatches, toRecords } from './excelImport'
import { batchResult, buyCalc, defaultPrices, sellCalc } from './prices'

import text from './excelImport.fixture.txt?raw'

describe('Excel-Import', () => {
  it('Zahlen und Daten', () => {
    expect(deNum(' 44.914,00 € ')).toBe(44914)
    expect(deNum('5980,0 kg')).toBe(5980)
    expect(deNum(' -   € ')).toBeNull()
    expect(deNum('#DIV/0!')).toBeNull()
    expect(deNum('-6.498,45 €')).toBe(-6498.45)
    expect(deDate('27.04.2026')).toBe('2026-04-27')
    expect(deDate('?')).toBeNull()
  })
  const [b] = parseExcelBatches(text)
  it('liest den Durchgang (Vorlage-Spalte übersprungen)', () => {
    expect(parseExcelBatches(text)).toHaveLength(1)
    expect(b).toMatchObject({ stable: 'neu', startDate: '2026-04-27', count: 840, weightKg: 5980, buyNetEur: 44914, buyBasisEur: 37.1, losses: 9, quarter: 'Q2/26', vet: 199, gas: 336, power: 336, other: 840 })
    expect(b.sales).toHaveLength(4)
    expect(b.sales[0]).toEqual({ date: '2026-06-17', partner: 'Abnehmer A', count: 490, weightKg: 18120, netEur: 33435, basisEur: 40 })
    expect(b.sales[3]).toMatchObject({ date: null, count: 77, weightKg: null, netEur: null })
    expect(b.feed).toEqual([{ name: 'Sprint Plus', kg: 3000, eur_dt: 52.9 }, { name: 'Sprint 4', kg: 36100, eur_dt: 38.95 }])
    expect(b.warnings.join(' | ')).toContain('Verkauf 4: Datum, Gewicht, Preis fehlt')
  })
  it('Datensätze und Auswertung mit Ist-Werten', () => {
    let n = 0
    const { batch, events } = toRecords(b, () => `id${n++}`, 'Thomas')
    expect(batch.start_weight_kg).toBeCloseTo(5980 / 840)
    expect(events.filter((e) => e.kind === 'verkauf').map((e) => e.count)).toEqual([490, 132, 132, 77])
    expect(events.find((e) => e.kind === 'verlust')?.count).toBe(9)
    expect(events.find((e) => e.kind === 'abschluss')?.count).toBe(0)
    expect(events.every((e) => e.batch_id === batch.id)).toBe(true)
    const data = { pigPrices: [], prices: defaultPrices('T'), deliveries: [], mixes: [], silos: [] }
    // Einkauf: Abrechnung gilt, Notierung 37,10 aus dem Import
    const buy = buyCalc(batch, data)
    expect(buy.basis?.price).toBe(37.1)
    expect(buy.netTotal).toBe(44914)
    // Verkauf 1: 33.435 € laut Abrechnung + Tierwohl 490 × 4,50
    const s1 = sellCalc(events[0], data)
    expect(s1.netTotal).toBe(33435 + 490 * 4.5)
    expect(s1.lines.some((l) => l.label === 'Abweichung laut Abrechnung')).toBe(true)
    const sales = events.filter((e) => e.kind === 'verkauf')
    const res = batchResult({ batch, sales, feed: { bookings: [] } }, data)
    expect(res.feed).toBe(15647.95)
    expect(res.vet).toBe(199)
    expect(res.gas + res.power + res.other).toBe(1512)
  })
})
