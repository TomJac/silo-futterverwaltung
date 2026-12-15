import { describe, expect, it } from 'vitest'
import { mondayOf, parseVezg } from './vezg'

const page = `<div class="news">Ferkelpreis: 31,00 €/Stück (+1,00) (14.12.)</div>
<h1>Preisinfo Ferkel</h1><h2>Ferkel - Vereinigungspreis</h2>
<table><caption>Preisinfo der VEZG für den Zeitraum vom 14.12. bis 20.12.2026</caption>
<tr><td>Ferkelpreis (25kg/200er Gruppe)</td><td>31,00 &euro;/St&uuml;ck</td></tr>
<tr><td>Ferkelpreis Vorwoche</td><td>30,00 €/Stück</td></tr></table>`

describe('VEZG-Ferkelpreis', () => {
  it('liest Preis, Vorwoche und Woche', () => {
    expect(parseVezg(page)).toEqual({ week_from: '2026-12-14', week_to: '2026-12-20', price_eur: 31, prev_eur: 30 })
  })
  it('Jahreswechsel', () => {
    const p = parseVezg(page.replace('vom 14.12. bis 20.12.2026', 'vom 29.12. bis 04.01.2027'))
    expect(p?.week_from).toBe('2026-12-29')
  })
  it('ohne Preis: null', () => { expect(parseVezg('<p>Wartung</p>')).toBeNull() })
  it('Montag', () => { expect(mondayOf('2026-12-17')).toBe('2026-12-14'); expect(mondayOf('2026-12-14')).toBe('2026-12-14') })
})

import { isoWeek } from './vezg'
describe('Kalenderwoche', () => {
  it('ISO-Woche', () => {
    expect(isoWeek('2026-12-14')).toEqual({ week: 51, year: 2026 })
    expect(isoWeek('2026-12-28')).toEqual({ week: 53, year: 2026 })
    expect(isoWeek('2027-01-04')).toEqual({ week: 1, year: 2027 })
    expect(isoWeek('2021-01-01')).toEqual({ week: 53, year: 2020 })
    expect(isoWeek('2025-12-29')).toEqual({ week: 1, year: 2026 })
  })
})
