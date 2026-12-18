// Energie: Flüssiggas (Tank 4.800 l, Füllstand in %) und Stromzähler
import type { EnergyEntry } from './types'

export const EN_TANK = 4800
/** Befüllt wird bis höchstens 85 % */
export const EN_MAX = 85
/** Ab 20 % nachbestellen */
export const EN_WARN = 20
const DAY = 864e5

export function enToday() { const e = new Date(); return `${e.getFullYear()}-${String(e.getMonth() + 1).padStart(2, '0')}-${String(e.getDate()).padStart(2, '0')}` }
export function enDays(a: string, b: string) { return Math.round((new Date(`${b}T12:00:00Z`).getTime() - new Date(`${a}T12:00:00Z`).getTime()) / DAY) }
export function enAdd(a: string, n: number) { const t = new Date(`${a}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + Math.round(n)); return t.toISOString().slice(0, 10) }
export const enSort = (a: EnergyEntry, b: EnergyEntry) => a.date.localeCompare(b.date) || (a.created_at ?? '').localeCompare(b.created_at ?? '')

export interface EnInterval { from: string; to: string; days: number; used: number }

/** Verbrauch je Tag: Abschnitte der letzten 120 Tage, sonst alle */
function enPerDay(iv: EnInterval[], today: string) {
  const u = iv.filter((i) => i.days > 0), r = u.filter((i) => enDays(i.to, today) <= 120), p = r.length ? r : u
  const d = p.reduce((s, i) => s + i.days, 0), v = p.reduce((s, i) => s + Math.max(0, i.used), 0)
  return d > 0 ? v / d : null
}
/** Verbrauch seit 1.1. (anteilig aus den Abschnitten) */
function enYear(iv: EnInterval[], today: string) {
  const y0 = today.slice(0, 4) + '-01-01'
  let s = 0
  for (const i of iv) {
    if (i.days <= 0) continue
    const a = i.from > y0 ? i.from : y0, b = i.to < today ? i.to : today, o = enDays(a, b)
    if (o > 0) s += Math.max(0, i.used) * o / i.days
  }
  return s
}

export interface GasState {
  last: { date: string; pct: number } | null
  estL: number | null
  estPct: number | null
  perDay: number | null
  since: number
  delsSince: number
  byId: Record<string, EnInterval>
  daysLeft: number | null
  emptyDate: string | null
  toFill: number | null
  yearUsed: number
  yearLiters: number
  yearCost: number
}

/** Gastank: Verbrauch zwischen zwei Füllstands-Messungen (plus Lieferungen dazwischen) */
export function enGas(list: EnergyEntry[], today = enToday()): GasState {
  type It = { date: string; o: number; t: 'del' | 'lvl'; l?: number; pct?: number; x: EnergyEntry }
  const it: It[] = []
  for (const x of list) {
    if (x.kind === 'gas_delivery') {
      it.push({ date: x.date, o: 1, t: 'del', l: x.liters ?? 0, x })
      if (x.pct != null) it.push({ date: x.date, o: 2, t: 'lvl', pct: x.pct, x })
    } else if (x.kind === 'gas_level') it.push({ date: x.date, o: 0, t: 'lvl', pct: x.pct ?? 0, x })
  }
  it.sort((a, b) => a.date.localeCompare(b.date) || a.o - b.o || (a.x.created_at ?? '').localeCompare(b.x.created_at ?? ''))
  const iv: EnInterval[] = [], byId: Record<string, EnInterval> = {}
  let prev: It | null = null, dels = 0
  for (const i of it) {
    if (i.t === 'del') { if (prev) dels += i.l!; continue }
    if (prev) {
      const v = { from: prev.date, to: i.date, days: enDays(prev.date, i.date), used: prev.pct! / 100 * EN_TANK + dels - i.pct! / 100 * EN_TANK }
      iv.push(v); byId[i.x.id] = v
    }
    prev = i; dels = 0
  }
  const perDay = enPerDay(iv, today)
  let estL: number | null = null, since = 0
  if (prev) {
    since = Math.max(0, enDays(prev.date, today))
    estL = Math.max(0, Math.min(EN_TANK, prev.pct! / 100 * EN_TANK + dels - (perDay ?? 0) * since))
  }
  const daysLeft = estL != null && perDay != null && perDay > 0 ? Math.max(0, (estL - EN_WARN / 100 * EN_TANK) / perDay) : null
  const y = today.slice(0, 4), yd = list.filter((x) => x.kind === 'gas_delivery' && x.date.startsWith(y))
  return {
    last: prev ? { date: prev.date, pct: prev.pct! } : null, estL, estPct: estL != null ? estL / EN_TANK * 100 : null, perDay, since, delsSince: dels, byId, daysLeft,
    emptyDate: daysLeft != null ? enAdd(today, daysLeft) : null,
    toFill: estL != null ? Math.max(0, EN_MAX / 100 * EN_TANK - estL) : null,
    yearUsed: enYear(iv, today), yearLiters: yd.reduce((s, x) => s + (x.liters ?? 0), 0),
    yearCost: yd.reduce((s, x) => s + (x.price_eur != null ? x.price_eur * (x.liters ?? 0) : 0), 0),
  }
}

/** Strom: Verbrauch aus aufeinanderfolgenden Zählerständen */
export function enPower(list: EnergyEntry[], today = enToday()) {
  const r = list.filter((x) => x.kind === 'power').sort(enSort), iv: EnInterval[] = [], byId: Record<string, EnInterval> = {}
  for (let i = 1; i < r.length; i++) {
    const v = { from: r[i - 1].date, to: r[i].date, days: enDays(r[i - 1].date, r[i].date), used: (r[i].kwh ?? 0) - (r[i - 1].kwh ?? 0) }
    iv.push(v); byId[r[i].id] = v
  }
  return { last: r[r.length - 1] ?? null, perDay: enPerDay(iv, today), byId, yearUsed: enYear(iv, today), count: r.length }
}

/** Beispieldaten für die Demo */
export function enDemo(uid: () => string): EnergyEntry[] {
  const t = enToday(), e = (d: number, o: Partial<EnergyEntry> & Pick<EnergyEntry, 'kind'>): EnergyEntry =>
    ({ id: uid(), date: enAdd(t, -d), created_by: 'Thomas', created_at: new Date(Date.now() - d * DAY).toISOString(), ...o })
  return [
    e(84, { kind: 'gas_level', pct: 31 }), e(80, { kind: 'gas_delivery', liters: 2500, price_eur: 0.62, pct: 83 }),
    e(56, { kind: 'gas_level', pct: 69 }), e(28, { kind: 'gas_level', pct: 52 }), e(6, { kind: 'gas_level', pct: 40 }),
    e(84, { kind: 'power', kwh: 48210 }), e(56, { kind: 'power', kwh: 50590 }), e(28, { kind: 'power', kwh: 53120 }), e(6, { kind: 'power', kwh: 55240 }),
  ]
}
