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

/** RVV-Preistabelle Ferkel: enthält je Woche VEZG 25 kg und VEZG-Babyferkel 8 kg (Basispreis Einkauf). */
export const RVV_URL = 'https://www.rvv-verbund.de/preisnotierungen/preistabelle-ferkel.html'

export interface RvvRow { week_from: string; kw: number; kg25: number | null; kg8: number | null }

/** Liest die Wochenzeilen aus der RVV-Tabelle (neueste zuerst). Erwartet je Zeile:
 *  „dd.mm. – dd.mm.  KW  25-kg-Preis  8-kg-Preis  …“, darüber eine Jahreszahl. */
export function parseRvv(html: string, max = 12): RvvRow[] {
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<\/(td|th)>/gi, ' | ').replace(/<\/tr>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ').replace(/&euro;/g, '€').replace(/&ndash;|&#8211;/g, '–').replace(/[ \t]+/g, ' ')
  const out: RvvRow[] = []
  const seen = new Set<string>()
  let year: number | null = null
  for (const line of text.split('\n')) {
    const y = line.match(/\b(20\d{2})\b/)
    const row = line.match(/(\d{1,2})\.(\d{1,2})\.?\s*(?:\d{4})?\s*\|?\s*[–\-—]\s*\|?\s*\d{1,2}\.\d{1,2}\.?(?:\s*\d{4})?\s*\|?\s*(\d{1,2})\s*\|\s*([\d.,]+|–|-)?\s*€?\s*\|\s*([\d.,]+|–|-)?\s*€?/)
    if (!row) { if (y) year = Number(y[1]); continue }
    const yBefore = line.slice(0, row.index).match(/\b(20\d{2})\b/g)
    if (yBefore) year = Number(yBefore[yBefore.length - 1])
    if (year == null) continue
    const m = Number(row[2]), d = Number(row[1]), kw = Number(row[3])
    const yy = m === 12 && kw <= 2 ? year - 1 : m === 1 && kw >= 52 ? year + 1 : year
    const week_from = iso(yy, m, d)
    if (seen.has(week_from)) continue
    const val = (s?: string) => { if (!s || !/\d/.test(s)) return null; const v = num(s); return v > 0 && v < 1000 ? v : null }
    const r = { week_from, kw, kg25: val(row[4]), kg8: val(row[5]) }
    if (r.kg25 == null && r.kg8 == null) continue
    seen.add(week_from); out.push(r)
  }
  return out.sort((a, b) => b.week_from.localeCompare(a.week_from)).slice(0, max)
}
