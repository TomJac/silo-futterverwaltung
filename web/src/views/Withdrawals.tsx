import { useState } from 'react'
import type { Ctx } from '../App'
import type { Silo } from '../types'
import { kgText } from '../domain'

const pad = (n: number) => String(n).padStart(2, '0')
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/** Entnahme je Silo und Tag (aus den Mischungen), umschaltbar 7 / 14 / 30 Tage */
export function Withdrawals({ ctx, silos }: { ctx: Ctx; silos: Silo[] }) {
  const [days, setDays] = useState(7)
  const rows: { key: string; label: string; kg: Record<string, number> }[] = []
  const today = new Date(); today.setHours(12, 0, 0, 0)
  for (let i = 0; i < days; i++) {
    const d = new Date(today.getTime() - i * 86_400_000)
    rows.push({ key: dayKey(d), label: d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' }), kg: {} })
  }
  const byKey = new Map(rows.map((r) => [r.key, r]))
  for (const m of ctx.data.mixes) {
    const r = byKey.get(dayKey(new Date(m.mixed_at)))
    if (!r) continue
    for (const c of m.components) r.kg[c.silo_id] = (r.kg[c.silo_id] ?? 0) + c.kg
  }
  const total = (id: string) => rows.reduce((s, r) => s + (r.kg[id] ?? 0), 0)
  // Balken je Silo auf das eigene Maximum skaliert, damit auch das kleine Innensilo lesbar ist
  const max = (id: string) => Math.max(1, ...rows.map((r) => r.kg[id] ?? 0))
  return (
    <div className="withdrawals">
      <div className="page-head small-head">
        <h3 style={{ margin: 0 }}>Entnahme je Silo</h3>
        <div className="segmented">{[7, 14, 30].map((n) => <button key={n} className={days === n ? 'active' : ''} onClick={() => setDays(n)}>{n} Tage</button>)}</div>
      </div>
      <table className="wd-table">
        <thead><tr><th></th>{silos.map((s) => <th key={s.id}>{s.name}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <td className="muted small">{r.label}</td>
              {silos.map((s, i) => {
                const v = r.kg[s.id] ?? 0
                return <td key={s.id}><div className="wd-cell"><span className={`wd-bar wd-${i}`} style={{ width: `${(v / max(s.id)) * 100}%` }} /><span className="wd-val">{v ? kgText(v) : '–'}</span></div></td>
              })}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr><td>Summe</td>{silos.map((s) => <td key={s.id}><strong>{kgText(total(s.id))}</strong></td>)}</tr>
          <tr><td className="muted small">Ø pro Tag</td>{silos.map((s) => <td key={s.id} className="muted small">{kgText(total(s.id) / days)}</td>)}</tr>
        </tfoot>
      </table>
    </div>
  )
}
