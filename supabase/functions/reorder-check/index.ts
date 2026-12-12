// Supabase Edge Function: prüft für jeden Betrieb die Silo-Prognose und schickt
// eine Web-Push-Mitteilung an alle Geräte, wenn bestellt werden muss.
// Secrets: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (z. B. mailto:adresse)
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3'
import { DEFAULT_GROWTH, growthForecast, kgText } from '../_shared/domain.ts'

const WINDOW_DAYS = 14

// Supabase liefert max. 1000 Zeilen pro Abfrage, daher seitenweise laden.
// deno-lint-ignore no-explicit-any
async function fetchAll(q: () => any): Promise<any[]> {
  const rows = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q().range(from, from + 999)
    if (error) throw error
    rows.push(...data)
    if (data.length < 1000) return rows
  }
}

Deno.serve(async () => {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT')!, Deno.env.get('VAPID_PUBLIC_KEY')!, Deno.env.get('VAPID_PRIVATE_KEY')!)

  const { data: farms } = await db.from('farms').select('id, growth')
  let sent = 0

  for (const farm of farms ?? []) {
    const [silos, deliveries, mixes, corrections, batches, events, subs] = await Promise.all([
      fetchAll(() => db.from('silos').select('*').eq('farm_id', farm.id)),
      fetchAll(() => db.from('deliveries').select('silo_id, delivered_at, amount_kg').eq('farm_id', farm.id).order('delivered_at')),
      fetchAll(() => db.from('mixes').select('mixed_at, components, feed_alt_kg, feed_neu_kg, feed_tenne_kg').eq('farm_id', farm.id).order('mixed_at')),
      fetchAll(() => db.from('stock_corrections').select('silo_id, measured_at, measured_kg').eq('farm_id', farm.id)),
      fetchAll(() => db.from('batches').select('id, stable, start_date, animal_count, start_weight_kg').eq('farm_id', farm.id)),
      fetchAll(() => db.from('animal_events').select('stable, event_date, kind, count, weight_kg, to_stable, batch_id').eq('farm_id', farm.id)),
      fetchAll(() => db.from('push_subscriptions').select('*').eq('farm_id', farm.id)),
    ])
    const data = { deliveries, mixes, corrections, events }

    for (const silo of silos) {
      const f = growthForecast(silo, silos.map((x) => x.id), data, batches, farm.growth ?? DEFAULT_GROWTH, WINDOW_DAYS)
      if (!f.needsOrderNow) continue
      const body = f.emptyDate
        ? `Bestand ${kgText(f.stockKg)}, voraussichtlich leer am ${f.emptyDate.toLocaleDateString('de-DE')}.`
        : `Bestand ${kgText(f.stockKg)} liegt unter dem Meldebestand.`
      const payload = JSON.stringify({ title: `Futter bestellen: ${silo.name}`, body, tag: `order-${silo.id}` })
      for (const s of subs) {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload)
          sent++
        } catch (e) {
          // Abgelaufene Abos entfernen
          if ((e as { statusCode?: number }).statusCode === 410 || (e as { statusCode?: number }).statusCode === 404) {
            await db.from('push_subscriptions').delete().eq('endpoint', s.endpoint)
          }
        }
      }
    }
  }
  return new Response(JSON.stringify({ sent }), { headers: { 'Content-Type': 'application/json' } })
})
