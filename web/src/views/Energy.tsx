import { useMemo, useState, type ReactNode } from 'react'
import type { Ctx } from '../App'
import type { EnergyEntry } from '../types'
import { EN_MAX, EN_TANK, EN_WARN, enGas, enPower, enSort, enToday, type EnInterval } from '../energy'
import { ConfirmButton, NumberField, Sheet, fmtDate } from './ui'

type Kind = EnergyEntry['kind']
const KIND_TITLE: Record<Kind, string> = { gas_delivery: 'Gaslieferung', gas_level: 'Gasstand', power: 'Stromzähler' }
const n = (v: number, m = 0) => Number(v).toLocaleString('de-DE', { maximumFractionDigits: m })
const day = (s: string) => fmtDate(`${s}T12:00:00`)

function Tank({ pct }: { pct: number | null }) {
  const p = pct == null ? 0 : Math.max(0, Math.min(100, pct))
  return (
    <div className={`tank ${pct == null ? '' : p <= EN_WARN ? 'low' : p <= 35 ? 'mid' : ''}`} aria-label="Füllstand Gastank">
      <div className="fill" style={{ height: `${p}%` }} /><span>{pct == null ? '–' : `${n(p)} %`}</span>
    </div>
  )
}

/** Kurzinfo in der Übersicht */
export function EnergyMini({ ctx }: { ctx: Ctx }) {
  const l = ctx.data.energy ?? []
  if (!l.length) return null
  const t = enGas(l), p = enPower(l)
  return (
    <section className="card en-mini" onClick={() => ctx.go('energy')} role="button">
      <div className="page-head small-head"><h2>Energie</h2><span className="link small">Öffnen</span></div>
      <div className="silo-body">
        <Tank pct={t.estPct} />
        <dl>
          <dt>Flüssiggas</dt><dd>{t.estL != null ? <><strong>ca. {n(t.estPct!)} %</strong> · {n(t.estL)} l</> : '–'}</dd>
          {t.daysLeft != null && <><dt>bis {EN_WARN} %</dt><dd className={t.daysLeft < 14 ? 'warn-text' : ''}>ca. {n(t.daysLeft)} Tage</dd></>}
          <dt>Strom</dt><dd>{p.perDay != null ? `${n(p.perDay)} kWh/Tag` : p.last ? `Zähler ${n(p.last.kwh ?? 0)} kWh` : '–'}</dd>
        </dl>
      </div>
    </section>
  )
}

export function EnergyPage({ ctx }: { ctx: Ctx }) {
  const { data, api, reload } = ctx
  const l = data.energy ?? []
  const [form, setForm] = useState<{ kind: Kind; entry?: EnergyEntry } | null>(null)
  const [all, setAll] = useState<Record<string, boolean>>({})
  const G = useMemo(() => enGas(l), [l])
  const P = useMemo(() => enPower(l), [l])
  const y = enToday().slice(0, 4)
  const gasList = l.filter((x) => x.kind !== 'power').sort(enSort).reverse()
  const powList = l.filter((x) => x.kind === 'power').sort(enSort).reverse()
  const del = async (x: EnergyEntry) => { await api.deleteEnergy(x.id); await reload() }
  const row = (x: EnergyEntry, title: ReactNode, sub: string, end: ReactNode) => (
    <li key={x.id} className="row">
      <div><div className="row-title">{title}</div><div className="muted small">{sub}</div></div>
      <div className="row-end">{end}
        <button className="link small" onClick={() => setForm({ kind: x.kind, entry: x })}>Bearbeiten</button>
        <ConfirmButton className="link danger-text small" label="Löschen" onConfirm={() => del(x)} />
      </div>
    </li>
  )
  const more = (k: string, count: number) => count > 8 && <button className="link small more-btn" onClick={() => setAll({ ...all, [k]: !all[k] })}>{all[k] ? 'Weniger zeigen' : `Alle ${count} zeigen`}</button>
  const used = (v: EnInterval | undefined, u: string) => v ? `${v.used < 0 ? '+' : '−'}${n(Math.abs(v.used))} ${u} in ${v.days} ${v.days === 1 ? 'Tag' : 'Tagen'}${v.days > 0 && v.used >= 0 ? ` · ${n(v.used / v.days, 1)} ${u}/Tag` : ''}` : ''
  const price = ctx.seePrices
  return (
    <>
      <div className="page-head">
        <h1>Energie</h1>
        <div className="actions">
          <button onClick={() => setForm({ kind: 'gas_level' })}>+ Gasstand</button>
          <button onClick={() => setForm({ kind: 'gas_delivery' })}>+ Gaslieferung</button>
          <button className="primary" onClick={() => setForm({ kind: 'power' })}>+ Zählerstand</button>
        </div>
      </div>
      <div className="grid">
        <section className="card">
          <h2>Flüssiggas</h2>
          <p className="muted small">Tank {n(EN_TANK)} l · befüllt wird bis höchstens {EN_MAX} % ({n(EN_TANK * EN_MAX / 100)} l)</p>
          <div className="silo-body">
            <Tank pct={G.estPct} />
            {G.last ? (
              <dl>
                <dt>Zuletzt gemessen</dt><dd><strong>{n(G.last.pct)} % · {n(G.last.pct / 100 * EN_TANK)} l</strong></dd>
                <dt></dt><dd className="muted small">am {day(G.last.date)}{G.since ? ` (vor ${G.since} ${G.since === 1 ? 'Tag' : 'Tagen'})` : ''}</dd>
                {G.since > 0 && G.perDay != null && <><dt>Heute geschätzt</dt><dd>ca. {n(G.estPct!)} % · {n(G.estL!)} l</dd></>}
                <dt>Verbrauch</dt><dd>{G.perDay != null ? `${n(G.perDay, 1)} l/Tag` : 'ab der zweiten Messung'}</dd>
                {G.daysLeft != null && <><dt>Reicht bis {EN_WARN} %</dt><dd className={G.daysLeft < 14 ? 'warn-text' : ''}>{G.daysLeft < 1 ? 'jetzt bestellen' : `ca. ${n(G.daysLeft)} Tage (${day(G.emptyDate!)})`}</dd></>}
                <dt>Bis {EN_MAX} % passen</dt><dd>ca. {n(Math.floor((G.toFill ?? 0) / 10) * 10)} l</dd>
              </dl>
            ) : <p className="muted">Noch kein Füllstand eingetragen. Den Prozentwert am Tankanzeiger ablesen und als Gasstand eintragen.</p>}
          </div>
          {(G.yearLiters > 0 || G.yearUsed > 0) && <p className="muted small">{y}: {[G.yearUsed > 0 ? `verbraucht ca. ${n(G.yearUsed)} l` : '', G.yearLiters > 0 ? `geliefert ${n(G.yearLiters)} l${price && G.yearCost > 0 ? ` für ${n(G.yearCost, 2)} €` : ''}` : ''].filter(Boolean).join(' · ')}</p>}
          <h3>Verlauf</h3>
          {gasList.length ? (
            <ul className="list">
              {(all.gas ? gasList : gasList.slice(0, 8)).map((x) => x.kind === 'gas_delivery'
                ? row(x, <>Lieferung {n(x.liters ?? 0)} l{x.pct != null ? <span className="muted small"> → {n(x.pct)} %</span> : null}</>,
                  [day(x.date), price && x.price_eur != null ? `${n(x.price_eur, 3)} €/l · ${n(x.price_eur * (x.liters ?? 0), 2)} €` : null, x.created_by, x.note].filter(Boolean).join(' · '),
                  <span className="muted small">{used(G.byId[x.id], 'l')}</span>)
                : row(x, `Füllstand ${n(x.pct ?? 0)} %`, [day(x.date), `${n((x.pct ?? 0) / 100 * EN_TANK)} l`, x.created_by, x.note].filter(Boolean).join(' · '),
                  <span className="muted small">{used(G.byId[x.id], 'l')}</span>))}
            </ul>
          ) : <p className="muted">Noch keine Einträge.</p>}
          {more('gas', gasList.length)}
        </section>
        <section className="card">
          <h2>Strom</h2>
          {P.last ? (
            <dl>
              <dt>Zählerstand</dt><dd><strong>{n(P.last.kwh ?? 0, 1)} kWh</strong></dd>
              <dt></dt><dd className="muted small">am {day(P.last.date)}</dd>
              <dt>Verbrauch</dt><dd>{P.perDay != null ? `${n(P.perDay, 1)} kWh/Tag` : 'ab dem zweiten Zählerstand'}</dd>
              {P.perDay != null && <><dt>Pro Monat</dt><dd>ca. {n(P.perDay * 30.4)} kWh</dd></>}
              {P.yearUsed > 0 && <><dt>Seit 1.1.{y}</dt><dd>ca. {n(P.yearUsed)} kWh</dd></>}
              {P.perDay != null && <><dt>Hochgerechnet</dt><dd>ca. {n(Math.round(P.perDay * 365 / 100) * 100)} kWh/Jahr</dd></>}
            </dl>
          ) : <p className="muted">Noch kein Zählerstand eingetragen.</p>}
          <h3>Zählerstände</h3>
          {powList.length ? (
            <ul className="list">
              {(all.pow ? powList : powList.slice(0, 8)).map((x) => row(x, `${n(x.kwh ?? 0, 1)} kWh`, [day(x.date), x.created_by, x.note].filter(Boolean).join(' · '),
                <span className="muted small">{P.byId[x.id] ? (P.byId[x.id].used < 0 ? 'Zähler kleiner als vorher' : used(P.byId[x.id], 'kWh').replace('−', '+')) : ''}</span>))}
            </ul>
          ) : <p className="muted">Noch keine Einträge.</p>}
          {more('pow', powList.length)}
        </section>
      </div>
      {form && <EnergyForm ctx={ctx} kind={form.kind} entry={form.entry} onClose={() => setForm(null)} />}
    </>
  )
}

function EnergyForm({ ctx, kind: k, entry: x, onClose }: { ctx: Ctx; kind: Kind; entry?: EnergyEntry; onClose: () => void }) {
  const { api, reload, data } = ctx
  const [date, setDate] = useState(x?.date ?? enToday())
  const [pct, setPct] = useState<number | null>(x?.pct ?? null)
  const [lit, setLit] = useState<number | null>(x?.liters ?? null)
  const [price, setPrice] = useState<number | null>(x?.price_eur ?? null)
  const [kwh, setKwh] = useState<number | null>(x?.kwh ?? null)
  const [note, setNote] = useState(x?.note ?? '')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const G = enGas(data.energy ?? [], date)
  const prevP = (data.energy ?? []).filter((i) => i.kind === 'power' && i.id !== x?.id && i.date <= date).sort(enSort).pop()
  const pctBad = pct != null && (pct < 0 || pct > 100)
  const ok = !!date && (k === 'gas_level' ? pct != null && !pctBad : k === 'gas_delivery' ? (lit ?? 0) > 0 && !pctBad : kwh != null && kwh >= 0)
  const save = async () => {
    setBusy(true); setErr(null)
    try {
      await api.saveEnergy({
        ...(x ?? {}), id: x?.id, kind: k, date, pct: k === 'power' ? null : pct, liters: k === 'gas_delivery' ? lit : null,
        price_eur: k === 'gas_delivery' ? price : null, kwh: k === 'power' ? kwh : null, note: note.trim() || null,
        created_by: x?.created_by ?? api.userName, ...(x ? { edited_by: api.userName, edited_at: new Date().toISOString() } : {}),
      })
      await reload(); onClose()
    } catch (a) { setErr(String((a as Error).message ?? a)); setBusy(false) }
  }
  return (
    <Sheet title={(x ? '' : 'Neu: ') + KIND_TITLE[k]} onClose={onClose}>
      <label>Datum<input type="date" value={date} max={enToday()} onChange={(e) => setDate(e.target.value)} /></label>
      {k === 'gas_delivery' && <NumberField label="Gelieferte Menge" unit="l" value={lit} onChange={setLit} />}
      {k === 'gas_delivery' && G.estL != null && !x && <p className="hint">Laut Schätzung passen bis {EN_MAX} % noch ca. {n(Math.floor((G.toFill ?? 0) / 10) * 10)} l.</p>}
      {k === 'gas_delivery' && ctx.seePrices && <NumberField label="Preis (optional)" unit="€/l" placeholder="0,00" value={price} onChange={setPrice} />}
      {k === 'gas_delivery' && ctx.seePrices && (price ?? 0) > 0 && (lit ?? 0) > 0 && <p className="hint">Summe {n(price! * lit!, 2)} €</p>}
      {k !== 'power' && <NumberField label={k === 'gas_delivery' ? 'Füllstand nach Lieferung (optional)' : 'Füllstand laut Anzeige'} unit="%" value={pct} onChange={setPct} />}
      {k !== 'power' && pct != null && !pctBad && <p className="hint">{n(pct)} % von {n(EN_TANK)} l = {n(pct / 100 * EN_TANK)} l im Tank</p>}
      {pctBad && <p className="warn-text">Bitte einen Wert zwischen 0 und 100 % eingeben.</p>}
      {k === 'power' && <NumberField label="Zählerstand" unit="kWh" value={kwh} onChange={setKwh} />}
      {k === 'power' && prevP && <p className={kwh != null && kwh < (prevP.kwh ?? 0) ? 'warn-text' : 'hint'}>{kwh != null && kwh < (prevP.kwh ?? 0)
        ? `Kleiner als der letzte Stand (${n(prevP.kwh ?? 0, 1)} kWh am ${day(prevP.date)}). Neuer Zähler?`
        : `Letzter Stand ${n(prevP.kwh ?? 0, 1)} kWh am ${day(prevP.date)}${kwh != null && kwh >= (prevP.kwh ?? 0) ? ` · seitdem ${n(kwh - (prevP.kwh ?? 0), 1)} kWh` : ''}`}</p>}
      <label>Notiz (optional)<input value={note} onChange={(e) => setNote(e.target.value)} placeholder={k === 'gas_delivery' ? 'z. B. Lieferant, Rechnungsnr.' : ''} /></label>
      {err && <p className="notice">{err}</p>}
      <button className="primary wide" disabled={!ok || busy} onClick={save}>{busy ? 'Speichert …' : 'Speichern'}</button>
    </Sheet>
  )
}
