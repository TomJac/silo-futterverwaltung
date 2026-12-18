import { useMemo, useState } from 'react'
import type { Ctx } from '../App'
import { parseExcelBatches, toRecords, type ImportBatch } from '../excelImport'
import { stableTitle } from '../types'
import { Sheet, fmtDate } from './ui'

const num = (n: number, d = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d })
const eur = (n: number) => `${num(n, 2)} €`
const uid = () => (crypto as Crypto & { randomUUID?: () => string }).randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`

/** Abgeschlossene Durchgänge aus der bisherigen Excel-Auswertung übernehmen */
export function BatchImportSheet({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const { api, data, reload } = ctx
  const [text, setText] = useState('')
  const [skip, setSkip] = useState<Record<number, boolean>>({})
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const list = useMemo(() => parseExcelBatches(text), [text])
  const dup = (b: ImportBatch) => data.batches.some((x) => x.stable === b.stable && x.start_date === b.startDate)
  const usable = (b: ImportBatch) => !!b.stable && !!b.count && !!b.startDate && !dup(b)
  const chosen = list.filter((b) => usable(b) && !skip[b.column])
  const run = async () => {
    setBusy(true); setErr(null)
    try {
      await api.importBatches(chosen.map((b) => toRecords(b, uid, api.userName)))
      await reload(); onClose()
    } catch (e) { setErr(String((e as Error).message ?? e)); setBusy(false) }
  }
  return (
    <Sheet title="Durchgänge aus Excel importieren" onClose={onClose} footer={
      <button className="primary wide" disabled={!chosen.length || busy} onClick={run}>{busy ? 'Importiert …' : chosen.length ? `${chosen.length} ${chosen.length === 1 ? 'Durchgang' : 'Durchgänge'} importieren` : 'Importieren'}</button>}>
      <p className="hint">In der Excel-Auswertung die Spalten markieren, und zwar die Beschriftung in Spalte A und alle Durchgänge daneben. Dann kopieren (Strg+C) und hier einfügen (Strg+V). Eine Spalte ohne Einstalldatum, etwa die Vorlage, wird übersprungen.</p>
      <label>Aus Excel einfügen<textarea rows={5} value={text} onChange={(e) => { setText(e.target.value); setSkip({}) }} placeholder={'Quartal\t\tQ2/26\nStall\tVorlage\tNeu\nEinstalldatum\t\t27.04.2026\n…'} /></label>
      <label className="small">oder Datei wählen (Text/CSV, mit Tab oder Semikolon getrennt)
        <input type="file" accept=".txt,.csv,.tsv,text/plain,text/csv" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { setText(await f.text()); setSkip({}) } }} />
      </label>
      {text.trim() && !list.length && <p className="warn-text">Keine Durchgänge erkannt. Es fehlt eine Zeile „Einstalldatum“ mit einem Datum wie 27.04.2026.</p>}
      {list.length > 0 && <h3>{list.length} {list.length === 1 ? 'Durchgang' : 'Durchgänge'} erkannt</h3>}
      <ul className="list import-list">
        {list.map((b) => {
          const ok = usable(b), on = ok && !skip[b.column]
          const sold = b.sales.reduce((a, s) => a + (s.count ?? 0), 0)
          const sellSum = b.sales.reduce((a, s) => a + (s.netEur ?? 0), 0)
          const feedKg = b.feed.reduce((a, f) => a + f.kg, 0)
          const feedEur = b.feed.reduce((a, f) => a + (f.eur_dt != null ? f.kg / 100 * f.eur_dt : 0), 0)
          return (
            <li key={b.column} className={`row import-row ${on ? '' : 'off'}`}>
              <label className="check">
                <input type="checkbox" checked={on} disabled={!ok} onChange={() => setSkip({ ...skip, [b.column]: !skip[b.column] })} />
                <div>
                  <div className="row-title">{b.stable ? stableTitle(b.stable) : 'Stall ?'} · Einstallung {b.startDate ? fmtDate(b.startDate) : '?'}{b.quarter ? ` · ${b.quarter}` : ''}</div>
                  <div className="muted small">
                    {b.count ? `${num(b.count)} Ferkel` : 'Stückzahl ?'}{b.weightKg && b.count ? ` · ${num(b.weightKg)} kg (Ø ${num(b.weightKg / b.count, 1)} kg)` : ''}
                    {b.buyNetEur != null ? ` · EK ${eur(b.buyNetEur)}` : ''}
                  </div>
                  <div className="muted small">
                    {b.sales.length} {b.sales.length === 1 ? 'Verkauf' : 'Verkäufe'} · {num(sold)} Ferkel{sellSum ? ` · ${eur(sellSum)}` : ''} · Verluste {num(b.losses ?? 0)}
                  </div>
                  {feedKg > 0 && <div className="muted small">Futter {b.feed.map((f) => f.name).join(', ')} · {num(feedKg / 1000, 1)} t · {eur(feedEur)}</div>}
                  {[b.vet, b.power, b.gas, b.other].some((x) => x != null) && <div className="muted small">Kosten: {[b.vet != null && `Tierarzt ${eur(b.vet)}`, b.power != null && `Strom ${eur(b.power)}`, b.gas != null && `Gas ${eur(b.gas)}`, b.other != null && `Sonstiges ${eur(b.other)}`].filter(Boolean).join(' · ')}</div>}
                  {dup(b) && <div className="warn-text small">Schon vorhanden (gleicher Stall und gleiches Einstalldatum): wird übersprungen.</div>}
                  {b.warnings.map((w) => <div key={w} className={ok ? 'hint small' : 'warn-text small'}>{w}</div>)}
                </div>
              </label>
            </li>
          )
        })}
      </ul>
      {list.length > 0 && <p className="hint">Übernommen werden die Beträge laut Abrechnung. In der Auswertung siehst du zusätzlich die Abweichung zur Rechnung nach Notierung. Verkäufe ohne Datum bekommen das Datum des vorigen Verkaufs. Verluste stehen gesammelt am letzten Verkaufstag. Alles lässt sich danach beim Durchgang bearbeiten.</p>}
      {err && <p className="notice">{err}</p>}
    </Sheet>
  )
}
