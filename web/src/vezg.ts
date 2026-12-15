/** VEZG-Ferkelpreis (25 kg, 200er Gruppe): von der öffentlichen Preisseite ablesen. */
export const VEZG_URL = 'https://www.vezg.de/preisinfo-ferkel.html'

export interface VezgParsed { week_from: string; week_to: string; price_eur: number; prev_eur: number | null }

const num = (s: string) => Number(s.replace(/\./g, '').replace(',', '.'))
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`

/** Liest Preis, Vorwoche und Zeitraum aus dem HTML der VEZG-Seite. Gibt null zurück, wenn etwas fehlt. */
export function parseVezg(html: string): VezgParsed | null {
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ').replace(/&euro;/g, '€').replace(/\s+/g, ' ')
  const period = text.match(/vom\s*(\d{1,2})\.(\d{1,2})\.(\d{4})?\s*bis\s*(\d{1,2})\.(\d{1,2})\.(\d{4})/)
  const price = text.match(/Ferkelpreis\s*\(\s*25\s*kg[^)]*\)\s*:?\s*(\d{1,3}(?:\.\d{3})*,\d{2})/i)
  if (!period || !price) return null
  const y2 = Number(period[6]), m1 = Number(period[2]), m2 = Number(period[5])
  const y1 = period[3] ? Number(period[3]) : m1 > m2 ? y2 - 1 : y2
  const prev = text.match(/Ferkelpreis\s*Vorwoche\s*:?\s*(\d{1,3}(?:\.\d{3})*,\d{2})/i)
  const p = num(price[1])
  if (!(p > 0 && p < 1000)) return null
  return { week_from: iso(y1, m1, Number(period[1])), week_to: iso(y2, m2, Number(period[4])), price_eur: p, prev_eur: prev ? num(prev[1]) : null }
}

/** Montag der Woche eines Datums (YYYY-MM-DD) */
export function mondayOf(isoDate: string): string {
  const d = new Date(`${isoDate}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}

/** ISO-Kalenderwoche und deren Jahr eines Datums (YYYY-MM-DD) */
export function isoWeek(isoDate: string): { week: number; year: number } {
  const d = new Date(`${isoDate}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7)) // Donnerstag derselben Woche
  const year = d.getUTCFullYear()
  const jan4 = new Date(Date.UTC(year, 0, 4, 12))
  return { week: 1 + Math.round((d.getTime() - jan4.getTime()) / 86_400_000 / 7 - 3 / 7 + ((jan4.getUTCDay() + 6) % 7) / 7), year }
}
