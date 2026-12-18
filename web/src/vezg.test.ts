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

import { parseRvv } from './vezg'
describe('RVV-Preistabelle Ferkel', () => {
  const html = `<h2>Notierungszeitraum 2026</h2><table><thead><tr><th>Nz.*</th><th>KW</th><th>Ferkel (25 kg)<br>VEZG</th><th>Babyferkel (8 kg)<br>VEZG</th><th>Ferkel (25 kg)<br>URS</th></tr></thead>
  <tbody><tr><td>21.12. – 10.01.</td><td>52</td><td>32,00 &euro;</td><td>18,60 &euro;</td><td>33,00 &euro;</td></tr>
  <tr><td>14.12. &ndash; 20.12.</td><td>51</td><td>31,00 €</td><td>18,00 €</td><td>32,00 €</td></tr>
  <tr><td>07.12. - 13.12.</td><td>50</td><td>30,00 €</td><td>17,40 €</td><td>31,00 €</td></tr></tbody></table>
  <h2>2025</h2><table><tr><td>29.12. – 04.01.</td><td>1</td><td>40,00 €</td><td>24,00 €</td><td>41,00 €</td></tr>
  <tr><td>15.12. – 21.12.</td><td>51</td><td>39,00 €</td><td>23,00 €</td><td>40,00 €</td></tr></table>`
  it('liest Woche, 25-kg- und 8-kg-Preis', () => {
    const r = parseRvv(html)
    expect(r[0]).toEqual({ week_from: '2026-12-21', kw: 52, kg25: 32, kg8: 18.6 })
    expect(r[1].kg8).toBe(18)
    expect(r[2].week_from).toBe('2026-12-07')
    expect(r.find((x) => x.kw === 1)?.week_from).toBe('2024-12-29')
    expect(r.find((x) => x.week_from === '2025-12-15')?.kg25).toBe(39)
  })
  it('leere Seite: keine Zeilen', () => expect(parseRvv('<p>nichts</p>')).toEqual([]))
})
