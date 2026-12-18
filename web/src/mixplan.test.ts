import { defaultPrices } from './prices'
import { describe, it, expect } from 'vitest'
import { DEFAULT_MIX_PLAN, nextPlanStep, siloForFeed, stepTotal } from './mixplan'
import { DEFAULT_GROWTH } from './domain'
import type { FarmData } from './types'

const silos = [
  { id: 'a', name: 'Außensilo', sort_index: 1, capacity_kg: 30000, reorder_threshold_kg: 0, lead_time_days: 2, feed_type: null },
  { id: 'i', name: 'Innensilo', sort_index: 2, capacity_kg: 3500, reorder_threshold_kg: 0, lead_time_days: 2, feed_type: null },
]
const base: FarmData = { manure: [], energy: [], prices: defaultPrices(), pigPrices: [], feedSilos: { alt: 4000, neu: 4000 }, people: [], lockMinutes: 30, tasks: [], journal: [], events: [], silos, deliveries: [], mixes: [], corrections: [], growth: DEFAULT_GROWTH, mixPlan: DEFAULT_MIX_PLAN,
  batches: [{ id: 'b', stable: 'alt', start_date: '2026-12-10', animal_count: 840, note: null }] }
const mix = (step: string, at: string, alt: number, neu = 0) => ({ id: step + at, mixed_at: at, components: [], additives: [], feed_alt_kg: alt, feed_neu_kg: neu, note: null, created_by: 'T', plan_step: step })

describe('Mischplan', () => {
  it('entspricht der Excel-Datei', () => {
    expect(DEFAULT_MIX_PLAN.steps).toHaveLength(14)
    expect(DEFAULT_MIX_PLAN.steps[4]).toMatchObject({ no: 'M5', feeds: { 'Lento Start': 400, 'Lento Finish': 100 }, additives: { OC12: 2.7, Vitamine: 1.2 } })
    expect(DEFAULT_MIX_PLAN.steps.reduce((s, x) => s + stepTotal(x), 0)).toBe(9500)
  })
  it('ordnet Start dem kleinen und Finish dem großen Silo zu', () => {
    expect(siloForFeed('Lento Start', silos)?.id).toBe('i')
    expect(siloForFeed('Lento Finish', silos)?.id).toBe('a')
  })
  it('schlägt den nächsten Schritt pro Stall und Durchgang vor', () => {
    const now = new Date('2026-12-12T12:00').getTime()
    expect(nextPlanStep(base, 'alt', now)?.no).toBe('M1')
    const d = { ...base, mixes: [mix('M9', '2026-12-01T07:00:00', 500), mix('M1', '2026-12-10T07:00:00', 500), mix('M2', '2026-12-11T07:00:00', 500), mix('M1', '2026-12-11T08:00:00', 0, 500)] }
    expect(nextPlanStep(d, 'alt', now)?.no).toBe('M3')
  })
})
