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
    expect(r.feedType).toBe('Mastfutter MK 2 lose')
    expect(r.supplier).toBe('Raiffeisen Warengenossenschaft')
  })
  it('rechnet Tonnen in kg um', () => {
    expect(parseDeliveryNote('Menge 12,5 t').amountKg).toBe(12500)
  })
})

describe('Lieferschein Mischfutterwerk (Tabellen-Layout)', () => {
  // So liefert die Texterkennung den Lieferschein typischerweise: Etiketten und Werte in getrennten Zeilen
  const text = `Das Mischfutter
für Spitzenleistung
Mischfutterwerk GmbH · Postfach 1854 · 49708 Meppen
Kessel 2,4
Kunden-Nr.
Lieferdatum
06.06.2025
Lieferzeit
05:00 bis 23:00
Wiegekarte Lieferschein-Nr. 3252114
Bezugs-Nr. zur Partie = Lieferschein-Nr.
Für Silo 2 max. 3,5 t laden!
Bei Außensilo 3 Luftfilter einschalten!
Silo
3
1. Wägung
W1 24940kg H
2. Wägung 16:48 06.06.2025
W2 37000kg
Netto 12060kg E
Sorte/Artikel
0296030 Sprint-4 gran
Bestellmenge
12000 Kg
mind.Haltbar bis : 08.2025`
  const r = parseDeliveryNote(text)
  it('liest Netto-Menge, Lieferdatum, Nummer, Sorte, Silo', () => {
    expect(r.amountKg).toBe(12060)
    expect(r.date).toBe('2025-06-06')
    expect(r.noteNumber).toBe('3252114')
    expect(r.feedType).toBe('Sprint-4 gran')
    expect(r.siloNo).toBe(3)
    expect(r.supplier).toBe('Mischfutterwerk GmbH')
  })
  it('findet die Werte auch in einer Zeile', () => {
    const r2 = parseDeliveryNote('Lieferdatum 06.06.2025\nSilo 3\nNetto 12060kg E\nSorte/Artikel 0296030 Sprint-4 gran')
    expect(r2.date).toBe('2025-06-06')
    expect(r2.siloNo).toBe(3)
    expect(r2.feedType).toBe('Sprint-4 gran')
  })
})
