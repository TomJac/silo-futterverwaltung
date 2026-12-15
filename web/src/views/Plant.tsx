import type { Ctx } from '../App'
import type { Silo } from '../types'
import { useState } from 'react'
import { inMixer, kgText, type FeedSiloLevel, type FeedSiloPart } from '../domain'
import { ConveySheet, mixTotal } from './Convey'
import { ConfirmButton, fmtDate } from './ui'
import SiloStrip from './SiloStrip'

/** Kennzeichnung einer Leermeldung (Bestand auf 0 gesetzt) */
export const EMPTY_NOTE = 'Silo leer gemeldet'
import { byNewest } from './Mixes'
import { Withdrawals } from './Withdrawals'

const tons = (kg: number) => kg >= 1000 ? `${(kg / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 })} t` : `${Math.round(kg)} kg`

/** Schema der Siloanlage (wie im Futterraum, von links):
 *  Außensilo draußen → Trogschnecke über den Silos → Mischer mit Waage; Innensilo → direkt in den Mischer;
 *  Mischer → Steigschnecke → Fütterungssilos Alter Stall / Neuer Stall. */
export default function Plant({ ctx, compact = false }: { ctx: Ctx; compact?: boolean }) {
  const { data, forecasts } = ctx
  const bySize = [...data.silos].sort((a, b) => b.capacity_kg - a.capacity_kg)
  const outer = data.silos.find((s) => s.note_silo_no === 3) ?? bySize[0]
  const inner = data.silos.find((s) => s.note_silo_no === 2) ?? bySize.find((s) => s !== outer)
  const level = (s?: Silo) => {
    if (!s) return { ratio: 0, stock: 0, warn: false }
    const f = forecasts[s.id]
    const stock = f?.stockKg ?? 0
    return { ratio: s.capacity_kg ? Math.max(0, Math.min(1, stock / s.capacity_kg)) : 0, stock, warn: !!f?.needsOrderNow }
  }
  const o = level(outer), i = level(inner)
  const today = new Date(); today.setHours(0, 0, 0, 0)
  const todays = data.mixes.filter((m) => new Date(m.mixed_at) >= today)
  const fedToday = (k: 'feed_alt_kg' | 'feed_neu_kg' | 'feed_tenne_kg') => todays.reduce((s, m) => s + (m[k] ?? 0), 0)
  const last = [...data.mixes].filter((m) => !m.parent_id).sort(byNewest)[0]
  const lastKg = last ? last.components.reduce((s, c) => s + c.kg, 0) : 0
  const lastTime = last ? new Date(last.mixed_at).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : ''
  const tenneToday = fedToday('feed_tenne_kg')
  const pending = data.mixes.filter(inMixer).sort(byNewest)
  const inMix = pending.reduce((s, m) => s + mixTotal(m), 0)
  const [convey, setConvey] = useState<typeof pending[number] | null>(null)
  const [showWd, setShowWd] = useState(false)
  const fl = ctx.feedLevels
  const silos = [outer, inner].filter((x): x is Silo => !!x)
  const goDelivery = (s?: Silo) => ctx.go('feed', s ? `new-delivery:${s.id}` : 'new-delivery')
  const goMixer = () => (pending.length ? setConvey(pending[pending.length - 1]) : ctx.go('feed', 'new-mix'))

  // Füllstand in einem Behälter: Rechteck von unten (Konus vereinfacht mitgezählt)
  const fill = (d: string, top: number, bottom: number, x: number, w: number, ratio: number, id: string, warn: boolean) => (
    <>
      <clipPath id={id}><rect x={x} y={bottom - (bottom - top) * ratio} width={w} height={(bottom - top) * ratio + 2} /></clipPath>
      <g clipPath={`url(#${id})`}><path className={`p-fill ${warn ? 'warn' : ''}`} d={d} /></g>
    </>
  )

  return (
    <section className="card plant">
      <div className="page-head small-head">
        <h2 style={{ margin: 0 }}>Siloanlage</h2>
        <button className={'chip' + (showWd ? ' active' : '')} onClick={() => setShowWd(!showWd)}>{showWd ? 'Entnahme ausblenden' : 'Entnahme je Silo'}</button>
      </div>
      <SiloStrip items={[
        { id: 'out', label: 'Außen', ratio: o.ratio, value: tons(o.stock), warn: o.warn, onClick: () => goDelivery(outer) },
        { id: 'in', label: 'Innen', ratio: i.ratio, value: tons(i.stock), warn: i.warn, onClick: () => goDelivery(inner) },
        { id: 'mix', label: 'Mischer', ratio: Math.min(1, inMix / 3000), value: inMix > 0 ? tons(inMix) : 'leer', warn: false, onClick: goMixer },
        { id: 'neu', label: 'Neu', ratio: fl.neu.ratio, value: tons(fl.neu.kg), warn: runsLow(fl.neu), onClick: () => ctx.go('neu') },
        { id: 'alt', label: 'Alt', ratio: fl.alt.ratio, value: tons(fl.alt.kg), warn: runsLow(fl.alt), onClick: () => ctx.go('alt') },
      ]} />
      {compact && pending.length > 0 && <button className="mix-go" onClick={goMixer}>{tons(inMix)} im Mischer, jetzt fördern</button>}
      {compact && (
        <ul className="silo-range">
          {silos.map((s) => {
            const f = forecasts[s.id]
            if (!f?.emptyDate) return null
            const left = Math.floor(f.daysLeft!)
            return (
              <li key={s.id}>
                <span>{s.name}<br /><b>reicht noch {left} {left === 1 ? 'Tag' : 'Tage'}</b></span>
                <span><span className="muted">bestellen bis</span><br />{f.needsOrderNow ? <span className="now">jetzt bestellen</span> : <b>{f.orderByDate ? fmtDate(f.orderByDate) : '–'}</b>}</span>
              </li>
            )
          })}
        </ul>
      )}
      <svg viewBox="0 0 1000 470" role="img" aria-label="Schema der Siloanlage">
        <defs>
          <pattern id="screw" width="14" height="20" patternUnits="userSpaceOnUse"><path d="M0 20 L14 0" className="p-screw" /></pattern>
          <marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="3" markerHeight="3" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" className="p-arrowhead" /></marker>
        </defs>

        {/* Außenbereich und Gebäudewand */}
        <rect x="0" y="0" width="165" height="470" className="p-outside" />
        <text x="12" y="24" className="p-zone">Außen</text>
        <text x="240" y="24" className="p-zone">Futterraum</text>
        <rect x="165" y="95" width="12" height="335" className="p-wall" />
        <line x1="0" y1="430" x2="1000" y2="430" className="p-ground" />

        {/* Außensilo → Steigförderer → Trogschnecke */}
        <path d="M82 66 L82 38 L205 38 L205 50" className="p-pipe flow" markerEnd="url(#arr)" />
        <g className="p-click" onClick={() => goDelivery(outer)}>
          <path className="p-body" d={cylPath(35, 70, 94, 240, 50)} />
          {fill(cylPath(35, 70, 94, 240, 50), 62, 370, 35, 94, o.ratio, 'clip-out', o.warn)}
          <path className="p-outline" d={cylPath(35, 70, 94, 240, 50)} />
          <line x1="45" y1="360" x2="45" y2="430" className="p-leg" /><line x1="119" y1="360" x2="119" y2="430" className="p-leg" />
          <text x="82" y="198" className="p-pct">{tons(o.stock)}</text><text x="82" y="220" className="p-sub">{Math.round(o.ratio * 100)} %</text>
          {o.warn && <><rect x="40" y="100" width="84" height="24" rx="12" className="p-order" /><text x="82" y="117" className="p-btn-t">Bestellen</text></>}
          <text x="82" y="448" className="p-label">{outer?.name ?? 'Außensilo'}</text>
          <text x="82" y="464" className="p-sub">{tons(o.stock)}</text>
        </g>

        {/* Trogschnecke über den Silos */}
        <rect x="190" y="52" width="740" height="20" rx="4" className="p-trough" />
        <rect x="190" y="52" width="740" height="20" rx="4" fill="url(#screw)" />
        <text x="560" y="45" className="p-sub">Trogschnecke</text>

        {/* Fütterungssilo Alter Stall */}
        {feedSilo(215, 'Alter Stall', fl.alt, fill, () => ctx.go('alt'))}
        {/* Fütterungssilo Neuer Stall */}
        {feedSilo(370, 'Neuer Stall', fl.neu, fill, () => ctx.go('neu'))}

        {/* Mischer: Zulauf aus der Trogschnecke, Steigschnecke zu den Fütterungssilos */}
        <path d="M590 72 L590 112" className="p-pipe flow" markerEnd="url(#arr)" />
        <path d="M562 372 L505 100 L300 100" className="p-pipe flow" />
        <path d="M290 100 L290 125" className="p-pipe flow" markerEnd="url(#arr)" />
        <path d="M445 100 L445 125" className="p-pipe flow" markerEnd="url(#arr)" />
        <text x="470" y="92" className="p-sub" textAnchor="middle">Steigschnecke</text>
        <g className="p-click" onClick={goMixer}>
          <path className="p-body mixer" d={cylPath(548, 115, 84, 175, 60)} />
          {inMix > 0 && fill(cylPath(548, 115, 84, 175, 60), 107, 360, 548, 84, Math.min(1, inMix / 3000), 'clip-mix', false)}
          <path className="p-outline" d={cylPath(548, 115, 84, 175, 60)} />
          <rect x="535" y="384" width="110" height="14" rx="3" className="p-scale" />
          <text x="590" y="395" className="p-scale-t">Waage</text>
          <line x1="555" y1="398" x2="555" y2="430" className="p-leg" /><line x1="625" y1="398" x2="625" y2="430" className="p-leg" />
          <text x="590" y="205" className="p-pct small">{inMix > 0 ? tons(inMix) : 'leer'}</text>
          <text x="590" y="225" className="p-sub">{inMix > 0 ? 'zum Fördern' : last ? `zuletzt ${tons(lastKg)}` : ''}</text>
          {inMix > 0 && <><rect x="548" y="238" width="84" height="26" rx="13" className="p-btn" /><text x="590" y="256" className="p-btn-t">Fördern</text></>}
          <text x="590" y="448" className="p-label">Mischer</text>
          <text x="590" y="464" className="p-sub">{inMix > 0 ? `gemischt ${new Date(pending[0].mixed_at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : lastTime}</text>
        </g>

        {/* Innensilo → Schnecke direkt in den Mischer */}
        <path d="M812 345 L768 345 L672 150 L640 150" className="p-pipe flow" markerEnd="url(#arr)" />
        <g className="p-click" onClick={() => goDelivery(inner)}>
          <path className="p-body" d={shapePath(740, 125, 180, 160)} />
          {fill(shapePath(740, 125, 180, 160), 125, 330, 740, 180, i.ratio, 'clip-in', i.warn)}
          <path className="p-outline" d={shapePath(740, 125, 180, 160)} />
          <line x1="750" y1="285" x2="750" y2="430" className="p-leg" /><line x1="910" y1="285" x2="910" y2="430" className="p-leg" />
          <text x="830" y="212" className="p-pct">{tons(i.stock)}</text><text x="830" y="234" className="p-sub">{Math.round(i.ratio * 100)} %</text>
          {i.warn && <><rect x="788" y="140" width="84" height="24" rx="12" className="p-order" /><text x="830" y="157" className="p-btn-t">Bestellen</text></>}
          <text x="830" y="448" className="p-label">{inner?.name ?? 'Innensilo'}</text>
          <text x="830" y="464" className="p-sub">{tons(i.stock)}</text>
        </g>
      </svg>
      {!compact && <div className="plant-info">
        {silos.map((s) => {
          const f = forecasts[s.id]
          if (!f) return null
          return (
            <div key={s.id} className={`plant-silo ${f.needsOrderNow ? 'order' : ''}`}>
              <div className="silo-head">
                <div><strong>{s.name}</strong>{s.feed_type && <span className="muted small"> · {s.feed_type}</span>}</div>
                {f.needsOrderNow && <span className="badge warn">Bestellen</span>}
              </div>
              <dl>
                <dt>Bestand</dt><dd><strong>{kgText(f.stockKg)}</strong> von {kgText(s.capacity_kg)}</dd>
                <dt>{f.method === 'wachstum' ? 'Bedarf/Tag' : 'Verbrauch/Tag'}</dt><dd>{f.avgDailyKg ? kgText(f.avgDailyKg) : '–'}</dd>
                <dt>Leer am</dt><dd className="big">{f.emptyDate ? <>{fmtDate(f.emptyDate)} <span className="muted">({Math.floor(f.daysLeft!)} Tage)</span></> : '–'}</dd>
                <dt>Bestellen bis</dt><dd className={f.needsOrderNow ? 'warn-text' : ''}>{f.orderByDate ? (f.needsOrderNow ? 'jetzt' : fmtDate(f.orderByDate)) : '–'}</dd>
              </dl>
              {(() => {
                const last = [...ctx.data.corrections].filter((c) => c.silo_id === s.id).sort((a, b) => b.measured_at.localeCompare(a.measured_at))[0]
                return last?.note === EMPTY_NOTE && <p className="small warn-text">Leer gemeldet {fmtDate(last.measured_at, true)} von {last.created_by}{' '}
                  <ConfirmButton className="link small" label="Rückgängig" onConfirm={async () => { await ctx.api.deleteCorrection(last.id); await ctx.reload() }} /></p>
              })()}
              <div className="silo-buttons">
                <button className="silo-delivery" onClick={() => ctx.go('feed', `new-delivery:${s.id}`)}>+ Lieferung</button>
                <ConfirmButton className="silo-delivery silo-empty" label="Silo leer melden" onConfirm={async () => {
                  await ctx.api.addCorrection({ silo_id: s.id, measured_at: new Date().toISOString(), measured_kg: 0, note: EMPTY_NOTE, created_by: ctx.api.userName })
                  await ctx.reload()
                }} />
              </div>
            </div>
          )
        })}
      </div>}
      {convey && <ConveySheet ctx={ctx} mix={convey} onClose={() => setConvey(null)} />}
      {showWd && <Withdrawals ctx={ctx} silos={silos} />}
      {!compact && <p className="hint">Antippen: Silo → Lieferung, Mischer → {inMix > 0 ? 'fördern' : 'Mischung'}. Gefördert heute: Alter Stall {kgText(fedToday('feed_alt_kg'))}, Neuer Stall {kgText(fedToday('feed_neu_kg'))}{tenneToday ? `, Tenne ${kgText(tenneToday)}` : ''}.</p>}
    </section>
  )
}

/** Eckiger Silo mit Konus (Gewebesilo): Kasten x,y,w,h und Spitze darunter. */
function shapePath(x: number, y: number, w: number, h: number) {
  const cx = x + w / 2, cone = w * 0.55
  return `M${x} ${y} H${x + w} V${y + h * 0.45} L${cx + 10} ${y + h + cone * 0.2} V${y + h + cone * 0.45} H${cx - 10} V${y + h + cone * 0.2} L${x} ${y + h * 0.45} Z`
}
/** Runder Silo / Mischer: Zylinder und Konus. */
function cylPath(x: number, y: number, w: number, h: number, cone: number) {
  const cx = x + w / 2
  return `M${x} ${y + 8} Q${cx} ${y - 8} ${x + w} ${y + 8} V${y + h} L${cx + 8} ${y + h + cone} V${y + h + cone + 10} H${cx - 8} V${y + h + cone} L${x} ${y + h} Z`
}


/** Fütterungssilo in weniger als 6 Stunden leer */
const runsLow = (l: FeedSiloLevel) => l.emptyAt !== null && l.emptyAt - Date.now() < 6 * 3_600_000

type FillFn = (d: string, top: number, bottom: number, x: number, w: number, ratio: number, id: string, warn: boolean) => JSX.Element

function feedSilo(x: number, title: string, l: FeedSiloLevel & { parts?: FeedSiloPart[] | null }, fill: FillFn, onClick: () => void) {
  const w = 120, cx = x + w / 2
  const d = shapePath(x, 125, w, 170)
  const low = runsLow(l)
  const bottom = 125 + 170 + w * 0.55 * 0.45
  const id = `clip-${title.replace(/\W/g, '')}`
  // Zwei Durchgänge im Stall: Silo zweigeteilt, links der ältere, rechts der jüngere Durchgang
  const parts = l.parts && l.parts.length >= 2 ? l.parts.slice(-2) : null
  const half = w / 2
  return (
    <g className="p-click" onClick={onClick}>
      <path className="p-body fabric" d={d} />
      {parts
        ? parts.map((p, k) => <g key={k}>{fill(d, 125, bottom, x + k * half, half, l.capacityKg ? Math.min(1, p.level.kg / (l.capacityKg / 2)) : 0, `${id}-${k}`, runsLow(p.level))}</g>)
        : fill(d, 125, bottom, x, w, l.ratio, id, low)}
      <path className="p-outline" d={d} />
      {parts && <line x1={cx} y1={125} x2={cx} y2={bottom} className="p-divider" />}
      {!parts && <path d={`M${x} 125 L${x + w} ${125 + 170 * 0.45} M${x + w} 125 L${x} ${125 + 170 * 0.45}`} className="p-brace" />}
      <line x1={x + 4} y1={125} x2={x + 4} y2={430} className="p-leg" /><line x1={x + w - 4} y1={125} x2={x + w - 4} y2={430} className="p-leg" />
      {parts ? parts.map((p, k) => (
        <g key={k} className="p-part">
          {p.rest && <text x={x + half * k + half / 2} y="146" className="p-sub p-part-date">Rest</text>}
          <text x={x + half * k + half / 2} y="160" className="p-sub p-part-date">{fmtDate(p.batch.start_date).slice(0, 6)}</text>
          <text x={x + half * k + half / 2} y="205" className="p-pct tiny">{tons(p.level.kg)}</text>
        </g>
      )) : <>
        <text x={cx} y="205" className="p-pct small">{tons(l.kg)}</text>
        <text x={cx} y="225" className="p-sub">{Math.round(l.ratio * 100)} %</text>
      </>}
      <path d={`M${cx} ${125 + 170 + w * 0.55 * 0.45} L${cx} 410`} className="p-pipe flow" markerEnd="url(#arr)" />
      <text x={cx} y="448" className="p-label">Fütterung</text>
      <text x={cx} y="464" className="p-sub">{title} · {tons(l.perDayKg)}/Tag</text>
    </g>
  )
}
