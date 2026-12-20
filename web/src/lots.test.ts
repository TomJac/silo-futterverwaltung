import { describe, expect, it } from 'vitest'
import { siloLots } from './lots'

const d = (id: string, at: string, kg: number) => ({ id, silo_id: 's', delivered_at: at, feed_type: 'X', amount_kg: kg, supplier: null, note_number: null, scan_path: null, created_by: 'T' })
const m = (id: string, at: string, kg: number) => ({ id, mixed_at: at, components: [{ silo_id: 's', kg }], additives: [], feed_alt_kg: kg, feed_neu_kg: 0, note: null, created_by: 'T' })

describe('Lieferungen und Entnahmen (FIFO)', () => {
  it('Entnahme greift zuerst auf die älteste Lieferung zu', () => {
    const data = { deliveries: [d('a', '2026-01-01T08:00', 1000), d('b', '2026-01-05T08:00', 1000)], mixes: [m('1', '2026-01-02T08:00', 600), m('2', '2026-01-06T08:00', 600)], corrections: [] }
    const [a, b] = siloLots('s', data)
    expect(a.usedKg).toBe(1000)
    expect(a.uses.map((u) => u.kg)).toEqual([600, 400])
    expect(a.emptyAt).toBe('2026-01-06T08:00')
    expect(b.uses.map((u) => u.kg)).toEqual([200])
    expect(b.restKg).toBe(800)
  })
  it('Inventur: Fehlmenge geht von der ältesten Lieferung ab', () => {
    const data = { deliveries: [d('a', '2026-01-01T08:00', 1000)], mixes: [m('1', '2026-01-02T08:00', 300)], corrections: [{ id: 'c', silo_id: 's', measured_at: '2026-01-03T08:00', measured_kg: 600, note: null, created_by: 'T' }] }
    const [a] = siloLots('s', data)
    expect(a.correctedKg).toBe(100)
    expect(a.restKg).toBe(600)
  })
  it('Bestand vor der ersten Lieferung wird zuerst verbraucht', () => {
    const data = { deliveries: [d('a', '2026-01-02T08:00', 1000)], mixes: [m('1', '2026-01-03T08:00', 700)], corrections: [{ id: 'c', silo_id: 's', measured_at: '2026-01-01T08:00', measured_kg: 500, note: null, created_by: 'T' }] }
    const [a] = siloLots('s', data)
    expect(a.usedKg).toBe(200)
  })
})
