import { describe, expect, it } from 'vitest'
import { manureLevels, spreadByYear } from './manure'
import type { ManureEntry } from './types'

const e = (id: string, date: string, x: Partial<ManureEntry>): ManureEntry => ({ id, date, kind: 'level', store: 'behaelter', m3: 0, created_by: 'T', ...x })

describe('Gülle', () => {
  const l = [
    e('1', '2026-01-01', { kind: 'level', store: 'behaelter', m3: 100 }),
    e('2', '2026-01-02', { kind: 'level', store: 'neu12', m3: 80 }),
    e('3', '2026-01-05', { kind: 'pump', store: 'neu12', to_store: 'behaelter', m3: 50 }),
    e('4', '2026-02-01', { kind: 'spread', store: 'behaelter', m3: 60, field: 'Acker', area_ha: 3 }),
    e('5', '2026-02-10', { kind: 'pump', store: 'alt12', to_store: 'behaelter', m3: 20 }),
  ]
  it('Füllstand aus Messung, Umpumpen und Ausbringung', () => {
    const L = manureLevels(l)
    expect(L.behaelter.m3).toBe(110)
    expect(L.behaelter.free).toBe(140)
    expect(L.neu12.m3).toBe(30)
    expect(L.alt12.m3).toBeNull()
    expect(L.alt12.outSince).toBe(20)
  })
  it('neue Messung setzt den Stand zurück', () => {
    const L = manureLevels([...l, e('6', '2026-03-01', { kind: 'level', store: 'behaelter', m3: 200 })])
    expect(L.behaelter.m3).toBe(200)
    expect(L.behaelter.inSince).toBe(0)
  })
  it('Stichtag und ausgelassener Eintrag', () => {
    expect(manureLevels(l, '2026-01-31').behaelter.m3).toBe(150)
    expect(manureLevels(l, undefined, '4').behaelter.m3).toBe(170)
  })
  it('Ausbringung je Jahr', () => {
    const S = spreadByYear(l, '2026')
    expect(S.total).toBe(60)
    expect(S.fields[0]).toEqual(['Acker', { m3: 60, ha: 3, count: 1 }])
  })
})
