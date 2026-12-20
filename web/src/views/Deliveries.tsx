import { useEffect, useMemo, useRef, useState } from 'react'
import { isDeliveryAction, type Ctx } from '../App'
import type { Delivery } from '../types'
import { kgText } from '../domain'
import { siloLots, type Lot } from '../lots'
import type { Mix } from '../types'
import { compressImage, recognize } from '../ocr'
import { ConfirmButton, EditedNote, Empty, NumberField, Sheet, fmtDate } from './ui'
import { MoreButton } from './ui'

export default function Deliveries({ ctx }: { ctx: Ctx }) {
  const { data, api, reload } = ctx
  const [showNew, setShowNew] = useState(false)
  const [preset, setPreset] = useState<string | null>(null)
  const [detail, setDetail] = useState<Delivery | null>(null)
  const [editing, setEditing] = useState<Delivery | null>(null)
  const [scanUrl, setScanUrl] = useState<string | null>(null)
  useEffect(() => { if (isDeliveryAction(ctx.action)) { setPreset(ctx.action.split(':')[1] ?? null); setShowNew(true); ctx.clearAction() } }, [ctx])
  useEffect(() => {
    setScanUrl(null)
    if (detail?.scan_path) api.scanUrl(detail.scan_path).then(setScanUrl)
  }, [detail, api])
  const siloName = (id: string) => data.silos.find((s) => s.id === id)?.name ?? '?'
  const [all, setAll] = useState(false)
  const list = [...data.deliveries].sort((a, b) => b.delivered_at.localeCompare(a.delivered_at))
  const lots = useMemo(() => {
    const m = new Map<string, Lot>()
    for (const s of data.silos) for (const l of siloLots(s.id, data)) m.set(l.delivery.id, l)
    return m
  }, [data])

  return (
    <>
      <div className="page-head small-head">
        <h2 style={{ margin: 0 }}>Lieferungen</h2>
      </div>
      <section className="card">
        {list.length === 0 ? <Empty>Noch keine Lieferungen erfasst.</Empty> : (<>
          <ul className="list">
            {(all ? list : list.slice(0, 6)).map((d) => (
              <li key={d.id}>
                <button className="row-btn" onClick={() => setDetail(d)}>
                  <div className="row">
                    <div>
                      <div className="row-title">{d.feed_type || 'Futter'}</div>
                      <div className="muted small">{siloName(d.silo_id)} · {fmtDate(d.delivered_at)} · {d.created_by}{d.scan_path ? ' · 📄' : ''}<EditedNote item={d} /></div>
                      <LotStatus lot={lots.get(d.id)} />
                    </div>
                    <strong>{kgText(d.amount_kg)}</strong>
                  </div>
                </button>
              </li>
            ))}
          </ul>
        <MoreButton total={list.length} shown={6} all={all} onToggle={() => setAll(!all)} /></>
        )}
      </section>
      {showNew && <DeliveryForm ctx={ctx} silo={preset} onClose={() => setShowNew(false)} />}
      {editing && <DeliveryForm ctx={ctx} delivery={editing} onClose={() => setEditing(null)} />}
      {detail && (
        <Sheet title="Lieferung" onClose={() => setDetail(null)} footer={
          <div className="actions" style={{ width: '100%' }}>
            <ConfirmButton label="Löschen" onConfirm={async () => { await api.deleteDelivery(detail.id); setDetail(null); reload() }} />
            <button className="primary" onClick={() => { setEditing(detail); setDetail(null) }}>Bearbeiten</button>
          </div>
        }>
          <dl className="details">
            <dt>Silo</dt><dd>{siloName(detail.silo_id)}</dd>
            <dt>Futtersorte</dt><dd>{detail.feed_type || '–'}</dd>
            <dt>Menge</dt><dd>{kgText(detail.amount_kg)}</dd>
            <dt>Lieferdatum</dt><dd>{fmtDate(detail.delivered_at)}</dd>
            <dt>Lieferant</dt><dd>{detail.supplier || '–'}</dd>
            {ctx.seePrices && <><dt>Preis</dt><dd>{detail.price_eur_dt ? `${detail.price_eur_dt.toLocaleString('de-DE', { minimumFractionDigits: 2 })} €/dt netto · ${(detail.amount_kg / 100 * detail.price_eur_dt).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €` : '–'}</dd></>}
            <dt>Lieferschein-Nr.</dt><dd>{detail.note_number || '–'}</dd>
            <dt>Erfasst von</dt><dd>{detail.created_by}<EditedNote item={detail} /></dd>
          </dl>
          {lots.get(detail.id) && <LotUses lot={lots.get(detail.id)!} />}
          {scanUrl && <a href={scanUrl} target="_blank" rel="noreferrer"><img className="scan" src={scanUrl} alt="Lieferschein" /></a>}
        </Sheet>
      )}
    </>
  )
}

/** Standard-Futtersorten: Lento Start fürs Innensilo, Lento Finish fürs Außensilo */
const FEED_TYPES = ['Lento Start', 'Lento Finish']

function DeliveryForm({ ctx, silo, delivery, onClose }: { ctx: Ctx; silo?: string | null; delivery?: Delivery; onClose: () => void }) {
  const { data, api, reload } = ctx
  const fileRef = useRef<HTMLInputElement>(null)
  const start = data.silos.find((s) => s.id === (delivery?.silo_id ?? silo)) ?? data.silos[0]
  const origDate = delivery ? localDay(delivery.delivered_at) : null
  const [siloId, setSiloId] = useState(start?.id ?? '')
  const [feedType, setFeedType] = useState(delivery ? delivery.feed_type : start?.feed_type ?? '')
  const [amount, setAmount] = useState<number | null>(delivery?.amount_kg ?? null)
  const [date, setDate] = useState(origDate ?? new Date().toISOString().slice(0, 10))
  const [supplier, setSupplier] = useState(delivery?.supplier ?? '')
  const [noteNumber, setNoteNumber] = useState(delivery?.note_number ?? '')
  // Futterpreis: vorbelegt mit dem letzten Preis dieses Silos
  const lastPrice = (id: string) => [...data.deliveries].filter((d) => d.silo_id === id && d.price_eur_dt).sort((a, b) => b.delivered_at.localeCompare(a.delivered_at))[0]?.price_eur_dt ?? null
  const [price, setPrice] = useState<number | null>(delivery ? delivery.price_eur_dt ?? null : lastPrice(start?.id ?? ''))
  const [priceTouched, setPriceTouched] = useState(!!delivery)
  const [scan, setScan] = useState<Blob | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [scanMsg, setScanMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const onFile = async (file?: File) => {
    if (!file) return
    const img = await compressImage(file)
    setScan(img); setPreview(URL.createObjectURL(img)); setProgress(0); setScanMsg(null)
    try {
      const r = await recognize(img, setProgress)
      const found: string[] = []
      if (r.amountKg) { setAmount(r.amountKg); found.push('Menge') }
      if (r.date) { setDate(r.date); found.push('Datum') }
      if (r.feedType) { setFeedType(r.feedType); found.push('Sorte') }
      if (r.noteNumber) { setNoteNumber(r.noteNumber); found.push('Nummer') }
      if (r.supplier && !supplier) { setSupplier(r.supplier); found.push('Lieferant') }
      // Silo: zuerst über die Silo-Nr. auf dem Lieferschein, sonst über die Futtersorte
      const byNo = r.siloNo != null ? data.silos.find((s) => s.note_silo_no === r.siloNo) : undefined
      const byFeed = r.feedType ? data.silos.find((s) => s.feed_type && r.feedType!.toLowerCase().includes(s.feed_type.toLowerCase())) : undefined
      const match = byNo ?? byFeed
      if (match) { setSiloId(match.id); found.push('Silo'); if (!priceTouched) setPrice(lastPrice(match.id)) }
      setScanMsg(found.length ? `Erkannt: ${found.join(', ')}. Bitte prüfen.` : 'Nichts erkannt, bitte von Hand eintragen. Das Bild wird trotzdem gespeichert.')
    } catch {
      setScanMsg('Texterkennung nicht möglich (keine Internetverbindung?). Das Bild wird trotzdem gespeichert.')
    }
    setProgress(null)
  }

  const save = async () => {
    if (!amount || !siloId) return
    setBusy(true); setErr(null)
    try {
      const today = new Date().toISOString().slice(0, 10)
      // Heutige Lieferung mit aktueller Uhrzeit, frühere mittags, damit die Reihenfolge zu den Mischungen passt.
      const delivered_at = delivery && date === origDate ? delivery.delivered_at : date === today ? new Date().toISOString() : new Date(`${date}T12:00:00`).toISOString()
      if (delivery) {
        await api.updateDelivery({ ...delivery, silo_id: siloId, delivered_at, feed_type: feedType.trim(), amount_kg: amount,
          supplier: supplier.trim() || null, note_number: noteNumber.trim() || null, price_eur_dt: price || null, edited_by: api.userName })
        await reload(); onClose(); return
      }
      await api.addDelivery({ silo_id: siloId, delivered_at, feed_type: feedType.trim(), amount_kg: amount,
        supplier: supplier.trim() || null, note_number: noteNumber.trim() || null, price_eur_dt: price || null, created_by: api.userName }, scan ?? undefined)
      const silo = data.silos.find((s) => s.id === siloId)
      if (silo && feedType.trim() && silo.feed_type !== feedType.trim()) await api.updateSilo({ ...silo, feed_type: feedType.trim() })
      await reload(); onClose()
    } catch (e) { setErr(String((e as Error).message ?? e)); setBusy(false) }
  }

  return (
    <Sheet title={delivery ? 'Lieferung bearbeiten' : 'Neue Lieferung'} onClose={onClose} footer={<button className="primary wide" disabled={!amount || !siloId || busy || progress !== null} onClick={save}>{busy ? 'Speichert …' : 'Lieferung speichern'}</button>}>
      {!delivery && <div className="scan-box">
        <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => onFile(e.target.files?.[0])} />
        <button onClick={() => fileRef.current?.click()}>{scan ? 'Erneut fotografieren' : 'Lieferschein fotografieren (optional)'}</button>
        {progress !== null && <div className="progress"><div style={{ width: `${Math.round(progress * 100)}%` }} /><span>Lieferschein wird gelesen …</span></div>}
        {scanMsg && <p className="hint">{scanMsg}</p>}
        {preview && <img className="scan" src={preview} alt="Lieferschein" />}
      </div>}
      <label>Silo
        <select value={siloId} onChange={(e) => { setSiloId(e.target.value); const s = data.silos.find((x) => x.id === e.target.value); if (s?.feed_type) setFeedType(s.feed_type); if (!priceTouched) setPrice(lastPrice(e.target.value)) }}>
          {data.silos.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      <label>Futtersorte
        <select value={feedType} onChange={(e) => setFeedType(e.target.value)}>
          {!feedType && <option value="">Bitte wählen</option>}
          {[...new Set([...FEED_TYPES, ...data.silos.map((s) => s.feed_type).filter(Boolean), feedType].filter(Boolean) as string[])].map((f) => <option key={f} value={f}>{f}</option>)}
        </select>
      </label>
      <NumberField label="Menge" value={amount} onChange={setAmount} />
      {ctx.seePrices && <NumberField label="Preis netto" unit="€/dt" value={price} onChange={(v) => { setPrice(v); setPriceTouched(true) }} />}
      <label>Lieferdatum<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <label>Lieferant <span className="muted small">(optional)</span><input value={supplier} onChange={(e) => setSupplier(e.target.value)} /></label>
      <label>Lieferschein-Nr. <span className="muted small">(optional)</span><input value={noteNumber} onChange={(e) => setNoteNumber(e.target.value)} /></label>
      {err && <p className="notice">{err}</p>}
    </Sheet>
  )
}

/** yyyy-mm-dd in Ortszeit */
const localDay = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

const pct = (l: Lot) => l.delivery.amount_kg > 0 ? Math.min(100, Math.round((l.usedKg + l.correctedKg) / l.delivery.amount_kg * 100)) : 0

/** Kurzstatus in der Liste: wie viel der Lieferung schon entnommen ist */
function LotStatus({ lot }: { lot?: Lot }) {
  if (!lot) return null
  const p = pct(lot)
  return (
    <div className="lot-status">
      <div className="lot-bar"><span style={{ width: `${p}%` }} /></div>
      <span className="muted small">{lot.emptyAt ? `aufgebraucht ${fmtDate(lot.emptyAt)}` : p === 0 ? 'noch unberührt' : `${p} % entnommen · Rest ca. ${kgText(lot.restKg)}`}</span>
    </div>
  )
}

const dest = (m: Mix) => [m.feed_alt_kg > 0 && 'Alter Stall', m.feed_neu_kg > 0 && 'Neuer Stall', (m.feed_tenne_kg ?? 0) > 0 && 'Tenne'].filter(Boolean).join(', ')

/** Entnahmen aus einer Lieferung (Zuordnung: älteste Lieferung im Silo zuerst) */
function LotUses({ lot }: { lot: Lot }) {
  const first = lot.uses[0]?.at, last = lot.uses[lot.uses.length - 1]?.at
  return (
    <section className="lot-uses">
      <h3>Entnahmen aus dieser Lieferung</h3>
      <LotStatus lot={lot} />
      <p className="muted small">
        Entnommen {kgText(lot.usedKg)} in {lot.uses.length} {lot.uses.length === 1 ? 'Mischung' : 'Mischungen'}
        {first ? ` · ${fmtDate(first)}${last && last.slice(0, 10) !== first.slice(0, 10) ? ` bis ${fmtDate(last)}` : ''}` : ''}
        {lot.correctedKg > 0.5 ? ` · ${kgText(lot.correctedKg)} per Inventur ausgebucht` : ''}
      </p>
      {lot.uses.length > 0 && (
        <table className="calc">
          <thead><tr><th>Mischung</th><th>Ziel</th><th className="num">aus Lieferung</th></tr></thead>
          <tbody>
            {[...lot.uses].reverse().map((u, i) => {
              const total = u.mix.components.reduce((a, c) => a + c.kg, 0)
              return <tr key={i}><td>{fmtDate(u.at)}{u.mix.plan_step ? ` · ${u.mix.plan_step}` : ''}<div className="muted small">Mischung {kgText(total)}</div></td><td>{dest(u.mix) || <span className="muted">im Mischer</span>}</td><td className="num">{kgText(u.kg)}</td></tr>
            })}
          </tbody>
        </table>
      )}
      <p className="hint">Zuordnung nach Reihenfolge: Jede Entnahme geht von der ältesten Lieferung ab, die im Silo noch übrig ist.</p>
    </section>
  )
}
