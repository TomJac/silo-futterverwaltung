import type { FarmData, MixPlan, MixPlanStep, Silo, Stable } from './types'
import { activeBatch } from './domain'

/** Futterplan Ferkel (aus „Futterplan - Ferkelv2.xlsx“): erste Mischungen eines Durchgangs */
export const DEFAULT_MIX_PLAN: MixPlan = {
  feeds: ['Lento Start', 'Lento Finish'],
  additives: ['OC12', 'Vitamine'],
  steps: [
    ['M1', 500, 0, 3, 1.5], ['M2', 500, 0, 3, 1.5], ['M3', 500, 0, 2.9, 1.4], ['M4', 500, 0, 2.8, 1.3],
    ['M5', 400, 100, 2.7, 1.2], ['M6', 300, 200, 2.6, 1.1], ['M7', 200, 300, 2.5, 0.9], ['M8', 100, 400, 2.4, 0.6],
    ['M9', 0, 500, 2.3, 0.5], ['M10', 0, 1000, 4.3, 0.7], ['M11', 0, 1000, 3.9, 0.4], ['M12', 0, 1000, 3, 0],
    ['M13', 0, 1000, 0, 0], ['M14', 0, 1000, 0, 0],
  ].map(([no, s, f, oc, vit]) => ({
    no: no as string,
    feeds: { 'Lento Start': s as number, 'Lento Finish': f as number },
    additives: { OC12: oc as number, Vitamine: vit as number },
  })),
}

/** Silo, in dem eine Futtersorte liegt: über die eingetragene Sorte, sonst Start → kleines Silo, Finish → großes. */
export function siloForFeed(feed: string, silos: Silo[]): Silo | undefined {
  const f = feed.toLowerCase()
  const byType = silos.find((s) => s.feed_type && (s.feed_type.toLowerCase().includes(f) || f.includes(s.feed_type.toLowerCase())))
  if (byType) return byType
  const bySize = [...silos].sort((a, b) => a.capacity_kg - b.capacity_kg)
  return /start/i.test(feed) ? bySize[0] : bySize[bySize.length - 1]
}

/** Nächster Planschritt für einen Stall: zählt die Plan-Mischungen seit Beginn des aktuellen Durchgangs. */
export function nextPlanStep(data: FarmData, stable: Stable, now = Date.now()): MixPlanStep | null {
  const plan = data.mixPlan
  const b = activeBatch(stable, data.batches, now, data.growth)
  const since = b ? b.start : -Infinity
  let last = -1
  for (const m of data.mixes) {
    if (!m.plan_step || new Date(m.mixed_at).getTime() < since) continue
    const fed = stable === 'alt' ? m.feed_alt_kg : m.feed_neu_kg
    if (!(fed > 0)) continue
    last = Math.max(last, plan.steps.findIndex((s) => s.no === m.plan_step))
  }
  return plan.steps[last + 1] ?? null
}

export const stepTotal = (s: MixPlanStep) => Object.values(s.feeds).reduce((a, b) => a + (b || 0), 0)
