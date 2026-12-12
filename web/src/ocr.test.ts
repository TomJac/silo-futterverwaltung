import { describe, it, expect } from 'vitest'
import { parseDeliveryNote } from './ocr'

describe('Lieferschein-Parser', () => {
  it('liest Menge, Datum, Nummer und Sorte', () => {
    const r = parseDeliveryNote(`Raiffeisen Warengenossenschaft
Lieferschein-Nr. 2026-04711
Datum: 10.12.2026
Artikel: Mastfutter MK 2 lose
Brutto 38.420 kg
Netto 24.880 kg`)
    expect(r.amountKg).toBe(24880)
    expect(r.date).toBe('2026-12-10')
    expect(r.noteNumber).toBe('2026-04711')
    expect(r.feedType).toBe('Artikel: Mastfutter MK 2 lose')
    expect(r.supplier).toBe('Raiffeisen Warengenossenschaft')
  })
  it('rechnet Tonnen in kg um', () => {
    expect(parseDeliveryNote('Menge 12,5 t').amountKg).toBe(12500)
  })
})
