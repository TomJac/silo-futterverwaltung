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

import { growthForecast, intakePerAnimal, activeBatch, DEFAULT_GROWTH } from './domain'

describe('Wachstumsprognose', () => {
  const g = DEFAULT_GROWTH
  it('Futterkurve steigt mit dem Alter und ist außerhalb des Durchgangs 0', () => {
    expect(intakePerAnimal(g.curve, 0, 53)).toBeCloseTo(0.2)
    expect(intakePerAnimal(g.curve, 24, 53)).toBeGreaterThan(intakePerAnimal(g.curve, 10, 53))
    expect(intakePerAnimal(g.curve, 53, 53)).toBe(0)
  })
  it('schreibt Durchgänge im 8-Wochen-Rhythmus fort', () => {
    const b = activeBatch('alt', [{ stable: 'alt', start_date: '2026-10-01', animal_count: 840 }], new Date('2026-12-01T10:00').getTime(), g)
    expect(b?.projected).toBe(true)
    expect(b?.dayInBatch).toBe(5) // 01.10. + 56 Tage = 26.11.
    expect(b?.animals).toBe(840)
  })
  it('steigender Verbrauch: Leer-Datum früher als bei konstantem Durchschnitt', () => {
    // Durchgang gerade begonnen, bisher geringer Verbrauch – die Kurve sagt steigenden Bedarf voraus
    const now = new Date('2026-12-12T12:00').getTime()
    const s = { id: 'a', capacity_kg: 30000, reorder_threshold_kg: 7500, lead_time_days: 2 }
    const batches = [{ stable: 'alt' as const, start_date: '2026-12-05', animal_count: 840 }, { stable: 'neu' as const, start_date: '2026-12-05', animal_count: 840 }]
    const mixes = Array.from({ length: 7 }, (_, i) => {
      const kg = 2 * 840 * intakePerAnimal(g.curve, i, 53)
      return { mixed_at: new Date(new Date('2026-12-05T07:00').getTime() + i * DAY).toISOString(), components: [{ silo_id: 'a', kg }], feed_alt_kg: kg / 2, feed_neu_kg: kg / 2 }
    })
    const data = { deliveries: [{ silo_id: 'a', delivered_at: '2026-12-04T10:00:00Z', amount_kg: 25000 }], mixes, corrections: [] }
    const gf = growthForecast(s, ['a'], data, batches, g, 14, now)
    const simple = growthForecast(s, ['a'], data, [], g, 14, now)
    expect(gf.method).toBe('wachstum')
    expect(gf.emptyDate!.getTime()).toBeLessThan(simple.emptyDate!.getTime())
    expect(gf.series[10].demandKg).toBeGreaterThan(gf.series[1].demandKg)
  })
})

import { weightFor, intakeFor, curveDayForWeight } from './domain'
describe('Tageskurve und Gewicht', () => {
  const g = DEFAULT_GROWTH
  it('startet beim Einstallgewicht', () => {
    expect(curveDayForWeight(g, 7)).toBeCloseTo(9.7, 1)
    expect(weightFor(g, 0, 7)).toBeCloseTo(7, 1)
    expect(weightFor(g, 0, 6)).toBeCloseTo(6, 1)
  })
  it('liest Futteraufnahme und Gewicht aus der Kurve', () => {
    expect(intakeFor(g, 0, 6)).toBeCloseTo(0.21)
    expect(intakeFor({ ...g, exit_weight_kg: null }, 49, 6)).toBeCloseTo(1.69)
    expect(intakeFor(g, g.duration_days - 1, 7)).toBeCloseTo(1.7, 1)
    expect(weightFor({ ...g, exit_weight_kg: null }, 49, 6)).toBeCloseTo(30.51)
  })
  it('erreicht am Ende das Ausstallgewicht', () => {
    expect(weightFor(g, g.duration_days - 1, 7)).toBeCloseTo(31.5)
    expect(weightFor({ ...g, exit_weight_kg: 33 }, g.duration_days - 1, 7)).toBeCloseTo(33)
    expect(weightFor(g, 20, 7)!).toBeGreaterThan(12)
  })
  it('schreibt über das Kurvenende hinaus fort', () => {
    const w = weightFor({ ...g, exit_weight_kg: null }, 52, 7)!
    expect(w).toBeGreaterThan(30.51)
    expect(w).toBeLessThan(45)
  })
})

import { learnCurve, expectedStableDemand } from './domain'
describe('Selbstlernende Kurve', () => {
  const g = DEFAULT_GROWTH
  const DAYMS = 86_400_000
  const start = new Date('2026-09-01T00:00').getTime()
  const batches = [{ stable: 'alt' as const, start_date: '2026-09-01', animal_count: 840, start_weight_kg: 7 }]
  // Ein kompletter Durchgang, tatsächlich 20 % mehr als die Kurve, Mischung alle 2 Tage für 2 Tage
  const mixes = []
  for (let d = 0; d < 53; d += 2) {
    const kg = 1.2 * 840 * (intakeFor(g, d, 7) + intakeFor(g, d + 1, 7))
    mixes.push({ mixed_at: new Date(start + d * DAYMS + 7 * 3600_000).toISOString(), components: [], feed_alt_kg: kg, feed_neu_kg: 0 })
  }
  const data = { deliveries: [], mixes, corrections: [] }
  it('lernt den Mehrverbrauch je Haltungstag', () => {
    const now = new Date('2026-10-30T12:00').getTime()
    const l = learnCurve(data, batches, g, now)
    expect(l.days).toBeGreaterThan(50)
    expect(l.factors[20]).toBeGreaterThan(1.1)
    expect(l.factors[20]).toBeLessThan(1.25)
    // nächster Durchgang (fortgeschrieben) wird mit gelerntem Faktor vorhergesagt
    const day = new Date('2026-11-16T12:00').getTime() // Tag 20 des Folgedurchgangs
    expect(expectedStableDemand('alt', batches, day, g, l.factors) / expectedStableDemand('alt', batches, day, g)).toBeCloseTo(l.factors[20])
  })
  it('lässt sich abschalten', () => {
    expect(learnCurve(data, batches, { ...g, learning: false }).factors.every((f) => f === 1)).toBe(true)
  })
})

import { groupsAt, batchStock } from './domain'
describe('Ferkelbestand', () => {
  const g = DEFAULT_GROWTH
  const batch = { stable: 'alt' as const, start_date: '2026-11-01', animal_count: 840, start_weight_kg: 7 }
  const events = [
    { stable: 'alt' as const, event_date: '2026-11-10', kind: 'verlust' as const, count: 5 },
    { stable: 'alt' as const, event_date: '2026-12-20', kind: 'verkauf' as const, count: 835, weight_kg: 835 * 32 },
    { stable: 'neu' as const, event_date: '2026-11-10', kind: 'verlust' as const, count: 9 },
  ]
  const mixes = [{ mixed_at: '2026-11-15T07:00:00', components: [], feed_alt_kg: 37000, feed_neu_kg: 0 }]
  it('zieht Verluste und Verkäufe vom Bestand ab', () => {
    const alive = (d: string) => groupsAt('alt', [batch], events, new Date(d).getTime(), g).reduce((s, x) => s + x.alive, 0)
    expect(alive('2026-11-20')).toBe(835)
    expect(alive('2026-12-21')).toBe(0)
  })
  it('berechnet Verlustrate und Futterverwertung', () => {
    const s = batchStock('alt', batch, { deliveries: [], mixes, corrections: [], events }, g, new Date('2026-12-22').getTime())
    expect(s.lost).toBe(5)
    expect(s.sold).toBe(835)
    expect(s.alive).toBe(0)
    expect(s.lossRate).toBeCloseTo(5 / 840)
    expect(s.fcr).toBeCloseTo(37000 / (835 * 25))
  })
})

import { tenneState, stableDemand } from './domain'
describe('Tenne und Umstallung', () => {
  const g = DEFAULT_GROWTH
  const batches = [{ stable: 'neu' as const, start_date: '2026-10-20', animal_count: 840, start_weight_kg: 7 }]
  const events = [
    { stable: 'neu' as const, event_date: '2026-12-10', kind: 'umstallung' as const, to_stable: 'tenne' as const, count: 30, weight_kg: 30 * 25 },
    { stable: 'tenne' as const, event_date: '2026-12-11', kind: 'verlust' as const, count: 2 },
  ]
  const data = { deliveries: [], mixes: [], corrections: [], events }
  const day = new Date('2026-12-12T12:00').getTime()
  it('führt den Bestand der Tenne', () => {
    const t = tenneState(data, batches, g, day)
    expect(t.alive).toBe(28)
    expect(t.curveDay).toBeGreaterThan(43) // 25 kg ≙ Tag ~44 + 2 Tage
  })
  it('zieht Umgestallte im Herkunftsstall ab', () => {
    const withMove = stableDemand('neu', data, batches, new Date('2026-12-11T12:00').getTime(), g)
    const without = stableDemand('neu', { ...data, events: [] }, batches, new Date('2026-12-11T12:00').getTime(), g)
    expect(withMove / without).toBeCloseTo(810 / 840)
    expect(stableDemand('tenne', data, batches, day, g)).toBeGreaterThan(28 * 1.4)
  })
})

describe('Neue Ferkel und Restferkel im selben Stall', () => {
  const g = DEFAULT_GROWTH
  const batches = [
    { id: 'b1', stable: 'alt' as const, start_date: '2026-10-01', animal_count: 840, start_weight_kg: 7 },
    { id: 'b2', stable: 'alt' as const, start_date: '2026-11-26', animal_count: 840, start_weight_kg: 7 },
  ]
  const events = [
    { stable: 'alt' as const, event_date: '2026-11-20', kind: 'verkauf' as const, count: 780, weight_kg: 780 * 31 },
    { stable: 'alt' as const, event_date: '2026-12-01', kind: 'verlust' as const, count: 2 },
    { stable: 'alt' as const, event_date: '2026-12-02', kind: 'verlust' as const, count: 1, batch_id: 'b2' },
  ]
  const day = new Date('2026-12-05T12:00').getTime()
  it('führt beide Gruppen mit eigenem Alter', () => {
    const gs = groupsAt('alt', batches, events, day, g)
    expect(gs.map((x) => [x.batch?.id, x.alive, x.rest])).toEqual([['b1', 58, true], ['b2', 839, false]])
    expect(gs[0].dayInBatch).toBeGreaterThan(gs[1].dayInBatch)
  })
  it('Bedarf ist die Summe beider Gruppen', () => {
    const both = expectedStableDemand('alt', batches, day, g, undefined, events)
    const onlyNew = expectedStableDemand('alt', [batches[1]], day, g, undefined, [events[2]])
    expect(both).toBeGreaterThan(onlyNew + 58 * 1)
  })
  it('Restgruppe endet, wenn alle Tiere draußen sind', () => {
    const ev2 = [...events, { stable: 'alt' as const, event_date: '2026-12-08', kind: 'umstallung' as const, count: 58, to_stable: 'tenne' as const }]
    const gs = groupsAt('alt', batches, ev2, new Date('2026-12-09T12:00').getTime(), g)
    expect(gs.map((x) => x.batch?.id)).toEqual(['b2'])
    expect(batchStock('alt', batches[0], { deliveries: [], mixes: [], corrections: [], events: ev2, batches }, g, day + 5 * 86400000).alive).toBe(0)
  })
  it('ohne Verkauf endet der alte Durchgang nach der Haltungsdauer', () => {
    const gs = groupsAt('alt', batches, [], day, g)
    expect(gs.map((x) => x.batch?.id)).toEqual(['b2'])
  })
})

import { feedSiloLevel, inMixer, measuredFeedUse, calibrationFactor } from './domain'
describe('Fütterungssilo', () => {
  const g = { ...DEFAULT_GROWTH, learning: false }
  const batches = [{ stable: 'alt' as const, start_date: '2026-11-20', animal_count: 840, start_weight_kg: 7 }]
  const now = new Date('2026-12-10T18:00').getTime()
  const mix = (at: string, kg: number) => ({ mixed_at: at, conveyed_at: at, components: [{ silo_id: 'a', kg }], feed_alt_kg: kg, feed_neu_kg: 0 })
  it('zieht den Verbrauch seit der Förderung ab', () => {
    const data = { deliveries: [], corrections: [], mixes: [mix('2026-12-10T06:00', 2000)] }
    const l = feedSiloLevel('alt', 4000, data, batches, g, undefined, now)
    // 10 % Rest (400 kg) + 2000 kg Förderung, minus Verbrauch seit 6 Uhr
    expect(l.kg).toBeLessThan(2400)
    expect(l.kg).toBeGreaterThan(2400 - l.perDayKg)
    expect(l.ratio).toBeCloseTo(l.kg / 4000)
    expect(l.emptyAt).toBeGreaterThan(now)
  })
  it('nicht über das Fassungsvermögen und nicht unter 0', () => {
    const full = feedSiloLevel('alt', 1500, { deliveries: [], corrections: [], mixes: [mix('2026-12-10T17:00', 5000)] }, batches, g, undefined, now)
    expect(full.kg).toBeLessThanOrEqual(1500)
    const empty = feedSiloLevel('alt', 4000, { deliveries: [], corrections: [], mixes: [mix('2026-12-01T06:00', 100)] }, batches, g, undefined, now)
    expect(empty.kg).toBe(0)
  })
  it('setzt vor jeder Befüllung 10 % Rest an', () => {
    const data = { deliveries: [], corrections: [], mixes: [mix('2026-12-08T06:00', 3000), mix('2026-12-10T17:00', 1000), mix('2026-12-10T17:30', 500)] }
    const l = feedSiloLevel('alt', 4000, data, batches, g, undefined, now)
    // die zwei Förderungen am Abend zählen als eine Befüllung: 400 + 1500, eine Stunde Verbrauch
    expect(l.kg).toBeLessThan(1900)
    expect(l.kg).toBeGreaterThan(1900 - l.perDayKg / 12)
    expect(l.lastFill?.kg).toBe(1500)
  })
  it('lernt den Verbrauch aus den Befüllungen', () => {
    // alle 2 Tage 2000 kg: gemessen 1000 kg/Tag
    const mixes = ['2026-12-02', '2026-12-04', '2026-12-06', '2026-12-08', '2026-12-10'].map((d) => mix(d + 'T06:00', 2000))
    const parts = measuredFeedUse('alt', 4000, { deliveries: [], corrections: [], mixes }, now - 10 * 86400000, now)
    expect(parts).toHaveLength(4)
    expect(parts[0].kg).toBe(2000)
    const f = calibrationFactor('alt', { deliveries: [], corrections: [], mixes, feedSilos: { alt: 4000, neu: 4000 } }, batches, g, 7, now)
    const base = calibrationFactor('alt', { deliveries: [], corrections: [], mixes: [] }, batches, g, 7, now)
    expect(base).toBe(1)
    expect(f).not.toBe(1)
  })
  it('erkennt Mischungen, die noch im Mischer liegen', () => {
    expect(inMixer({ mixed_at: 'x', components: [], feed_alt_kg: 0, feed_neu_kg: 0 })).toBe(true)
    expect(inMixer(mix('2026-12-10T06:00', 10))).toBe(false)
  })
})

import { weightFromFeed } from './domain'
describe('Gewicht aus Futterverbrauch', () => {
  const g = DEFAULT_GROWTH
  const batch = { id: 'b', stable: 'alt' as const, start_date: '2026-11-20', animal_count: 100, start_weight_kg: 7 }
  const mk = (at: string, kg: number) => ({ mixed_at: at, conveyed_at: at, components: [], feed_alt_kg: kg, feed_neu_kg: 0 })
  it('Zuwachs = gefressenes Futter je Tier ÷ Futterverwertung', () => {
    const data = { deliveries: [], corrections: [], mixes: [mk('2026-11-20T08:00', 1000), mk('2026-11-30T08:00', 1000)], batches: [batch] }
    const w = weightFromFeed('alt', batch, data, g, 400, new Date('2026-12-05T12:00').getTime())!
    expect(w.eatenPerAnimalKg).toBeCloseTo(16)
    expect(w.weightKg).toBeCloseTo(7 + 16 / 1.58)
  })
  it('ohne Fütterungsdaten ab Einstallung keine Schätzung', () => {
    const data = { deliveries: [], corrections: [], mixes: [mk('2026-11-30T08:00', 1000)], batches: [batch] }
    expect(weightFromFeed('alt', batch, data, g, 0, new Date('2026-12-05T12:00').getTime())).toBeNull()
  })
})

import { feedShares } from './domain'
describe('Abteile und Futterbuchung je Durchgang', () => {
  const g = DEFAULT_GROWTH
  const batches = [
    { id: 'b1', stable: 'alt' as const, start_date: '2026-10-01', animal_count: 840, start_weight_kg: 7 },
    { id: 'b2', stable: 'alt' as const, start_date: '2026-11-26', animal_count: 630, start_weight_kg: 7, compartments: [1, 2, 3] },
  ]
  const sale = { stable: 'alt' as const, event_date: '2026-11-20', kind: 'verkauf' as const, count: 780, weight_kg: 780 * 31 }
  it('ordnet Verluste über das Abteil dem Durchgang zu', () => {
    const ev = [sale,
      { stable: 'alt' as const, event_date: '2026-12-01', kind: 'verlust' as const, count: 1, compartment: 2 },
      { stable: 'alt' as const, event_date: '2026-12-01', kind: 'verlust' as const, count: 1, compartment: 4 }]
    const gs = groupsAt('alt', batches, ev, new Date('2026-12-02T12:00').getTime(), g)
    expect(gs.map((x) => [x.batch?.id, x.alive])).toEqual([['b1', 59], ['b2', 629]])
  })
  it('teilt Futter nach Tierzahl und Aufnahme auf', () => {
    const data = { deliveries: [], mixes: [], corrections: [], events: [sale], batches }
    const sh = feedShares('alt', new Date('2026-12-02T08:00').getTime(), 1000, data, g)
    expect(sh.map((x) => x.batch?.id)).toEqual(['b1', 'b2'])
    expect(sh[0].kg + sh[1].kg).toBeCloseTo(1000)
    expect(sh[0].kg / 60).toBeGreaterThan(sh[1].kg / 630) // Restferkel fressen mehr je Tier
    const mixes = [{ mixed_at: '2026-12-02T08:00:00', components: [], feed_alt_kg: 1000, feed_neu_kg: 0 }]
    const now = new Date('2026-12-10').getTime()
    const a = batchStock('alt', batches[0], { ...data, mixes }, g, now).fedKg
    const b = batchStock('alt', batches[1], { ...data, mixes }, g, now).fedKg
    expect(a + b).toBeCloseTo(1000)
  })
  it('bucht gezielt geförderte Mengen auf den Durchgang des Abteils', () => {
    const data = { deliveries: [], mixes: [], corrections: [], events: [sale], batches }
    const at = new Date('2026-12-02T08:00').getTime()
    const only4 = feedShares('alt', at, 300, data, g, undefined, [4])
    expect(only4.map((x) => [x.batch?.id, Math.round(x.kg)])).toEqual([['b1', 300]])
    const only12 = feedShares('alt', at, 500, data, g, undefined, [1, 2])
    expect(only12.map((x) => [x.batch?.id, Math.round(x.kg)])).toEqual([['b2', 500]])
    const mixes = [{ mixed_at: '2026-12-02T08:00:00', components: [], feed_alt_kg: 300, feed_neu_kg: 0, feed_alt_comps: [4] }]
    expect(batchStock('alt', batches[0], { ...data, mixes }, g, new Date('2026-12-10').getTime()).fedKg).toBeCloseTo(300)
  })
})

describe('Durchgang beenden', () => {
  const g = DEFAULT_GROWTH
  const batch = { id: 'b1', stable: 'alt' as const, start_date: '2026-10-01', animal_count: 840, start_weight_kg: 7 }
  const base = [
    { stable: 'alt' as const, event_date: '2026-11-10', kind: 'verlust' as const, count: 5, batch_id: 'b1' },
    { stable: 'alt' as const, event_date: '2026-11-20', kind: 'verkauf' as const, count: 800, weight_kg: 800 * 31, batch_id: 'b1' },
  ]
  const now = new Date('2026-12-01').getTime()
  it('hält fehlende Tiere als Abweichung fest', () => {
    const ev = [...base, { stable: 'alt' as const, event_date: '2026-11-25', kind: 'verkauf' as const, count: 32, batch_id: 'b1' },
      { stable: 'alt' as const, event_date: '2026-11-25', kind: 'abschluss' as const, count: 3, batch_id: 'b1' }]
    const s = batchStock('alt', batch, { deliveries: [], mixes: [], corrections: [], events: ev, batches: [batch] }, g, now)
    expect([s.alive, s.diff, s.closed, s.movedIn]).toEqual([0, 3, true, 0])
  })
  it('zu viele Tiere: negative Abweichung zählt nicht als Zugang', () => {
    const ev = [...base, { stable: 'alt' as const, event_date: '2026-11-25', kind: 'verkauf' as const, count: 37, batch_id: 'b1' },
      { stable: 'alt' as const, event_date: '2026-11-25', kind: 'abschluss' as const, count: -2, batch_id: 'b1' }]
    const s = batchStock('alt', batch, { deliveries: [], mixes: [], corrections: [], events: ev, batches: [batch] }, g, now)
    expect([s.alive, s.diff, s.movedIn]).toEqual([0, -2, 0])
  })
})

describe('Förderung direkt auf einen Durchgang', () => {
  const g = DEFAULT_GROWTH
  const batches = [
    { id: 'b1', stable: 'alt' as const, start_date: '2026-10-01', animal_count: 840, start_weight_kg: 7 },
    { id: 'b2', stable: 'alt' as const, start_date: '2026-11-26', animal_count: 630, start_weight_kg: 7 },
  ]
  const events = [{ stable: 'alt' as const, event_date: '2026-11-20', kind: 'verkauf' as const, count: 780, weight_kg: 780 * 31 }]
  it('bucht die ganze Menge auf den gewählten Durchgang', () => {
    const mixes = [{ mixed_at: '2026-12-02T08:00:00', components: [], feed_alt_kg: 400, feed_neu_kg: 0, feed_alt_batch: 'b1' },
      { mixed_at: '2026-12-02T09:00:00', components: [], feed_alt_kg: 900, feed_neu_kg: 0, feed_alt_batch: 'b2' }]
    const data = { deliveries: [], mixes, corrections: [], events, batches }
    const now = new Date('2026-12-03T12:00').getTime()
    expect(batchStock('alt', batches[0], data, g, now).fedKg).toBeCloseTo(400)
    expect(batchStock('alt', batches[1], data, g, now).fedKg).toBeCloseTo(900)
  })
})

describe('Fütterungssilo nach Abschluss', () => {
  const g = { ...DEFAULT_GROWTH, learning: false }
  const batches = [{ id: 'b1', stable: 'alt' as const, start_date: '2026-11-20', animal_count: 840, start_weight_kg: 7 }]
  const now = new Date('2026-12-10T18:00').getTime()
  const mix = (at: string, kg: number) => ({ mixed_at: at, conveyed_at: at, components: [{ silo_id: 'a', kg }], feed_alt_kg: kg, feed_neu_kg: 0 })
  const closed = [
    { stable: 'alt' as const, event_date: '2026-12-09', kind: 'verkauf' as const, count: 840, batch_id: 'b1' },
    { stable: 'alt' as const, event_date: '2026-12-09', kind: 'abschluss' as const, count: 0, batch_id: 'b1' },
  ]
  it('Stall leer nach Abschluss: Inhalt der Fütterung auf null', () => {
    const data = { deliveries: [], corrections: [], mixes: [mix('2026-12-09T06:00', 3000)], events: closed }
    expect(feedSiloLevel('alt', 4000, data, batches, g, undefined, now).kg).toBe(0)
  })
  it('nächste Befüllung beginnt bei null statt beim 10-%-Rest', () => {
    const data = { deliveries: [], corrections: [], mixes: [mix('2026-12-09T06:00', 3000), mix('2026-12-10T17:59', 1000)], events: closed }
    expect(feedSiloLevel('alt', 4000, data, batches, g, undefined, now).kg).toBe(1000)
  })
})
