import { useEffect, useRef, useState } from 'react'
import { isDeliveryAction, type Ctx } from '../App'
import type { Delivery } from '../types'
import { kgText } from '../domain'
import { compressImage, recognize } from '../ocr'
import { ConfirmButton, Empty, NumberField, Sheet, fmtDate } from './ui'
import { MoreButton } from './ui'

export default function Deliveries({ ctx }: { ctx: Ctx }) {
  const { data, api, reload } = ctx
  const [showNew, setShowNew] = useState(false)
  const [preset, setPreset] = useState<string | null>(null)
  const [detail, setDetail] = useState<Delivery | null>(null)
  const [scanUrl, setScanUrl] = useState<string | null>(null)
  useEffect(() => { if (isDeliveryAction(ctx.action)) { setPreset(ctx.action.split(':')[1] ?? null); setShowNew(true); ctx.clearAction() } }, [ctx])
  useEffect(() => {
    setScanUrl(null)
    if (detail?.scan_path) api.scanUrl(detail.scan_path).then(setScanUrl)
  }, [detail, api])
  const siloName = (id: string) => data.silos.find((s) => s.id === id)?.name ?? '?'
  const [all, setAll] = useState(false)
  const list = [...data.deliveries].sort((a, b) => b.delivered_at.localeCompare(a.delivered_at))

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
                      <div className="muted small">{siloName(d.silo_id)} · {fmtDate(d.delivered_at)} · {d.created_by}{d.scan_path ? ' · 📄' : ''}</div>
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
      {detail && (
        <Sheet title="Lieferung" onClose={() => setDetail(null)} footer={
          <ConfirmButton label="Lieferung löschen" onConfirm={async () => { await api.deleteDelivery(detail.id); setDetail(null); reload() }} />
        }>
          <dl className="details">
            <dt>Silo</dt><dd>{siloName(detail.silo_id)}</dd>
            <dt>Futtersorte</dt><dd>{detail.feed_type || '–'}</dd>
            <dt>Menge</dt><dd>{kgText(detail.amount_kg)}</dd>
            <dt>Lieferdatum</dt><dd>{fmtDate(detail.delivered_at)}</dd>
            <dt>Lieferant</dt><dd>{detail.supplier || '–'}</dd>
            <dt>Lieferschein-Nr.</dt><dd>{detail.note_number || '–'}</dd>
            <dt>Erfasst von</dt><dd>{detail.created_by}</dd>
          </dl>
          {scanUrl && <a href={scanUrl} target="_blank" rel="noreferrer"><img className="scan" src={scanUrl} alt="Lieferschein" /></a>}
        </Sheet>
      )}
    </>
  )
}

function DeliveryForm({ ctx, silo, onClose }: { ctx: Ctx; silo?: string | null; onClose: () => void }) {
  const { data, api, reload } = ctx
  const fileRef = useRef<HTMLInputElement>(null)
  const start = data.silos.find((s) => s.id === silo) ?? data.silos[0]
  const [siloId, setSiloId] = useState(start?.id ?? '')
  const [feedType, setFeedType] = useState(start?.feed_type ?? '')
  const [amount, setAmount] = useState<number | null>(null)
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10))
  const [supplier, setSupplier] = useState('')
  const [noteNumber, setNoteNumber] = useState('')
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
      if (match) { setSiloId(match.id); found.push('Silo') }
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
      const delivered_at = date === today ? new Date().toISOString() : new Date(`${date}T12:00:00`).toISOString()
      await api.addDelivery({ silo_id: siloId, delivered_at, feed_type: feedType.trim(), amount_kg: amount,
        supplier: supplier.trim() || null, note_number: noteNumber.trim() || null, created_by: api.userName }, scan ?? undefined)
      const silo = data.silos.find((s) => s.id === siloId)
      if (silo && feedType.trim() && silo.feed_type !== feedType.trim()) await api.updateSilo({ ...silo, feed_type: feedType.trim() })
      await reload(); onClose()
    } catch (e) { setErr(String((e as Error).message ?? e)); setBusy(false) }
  }

  return (
    <Sheet title="Neue Lieferung" onClose={onClose} footer={<button className="primary wide" disabled={!amount || !siloId || busy || progress !== null} onClick={save}>{busy ? 'Speichert …' : 'Lieferung speichern'}</button>}>
      <div className="scan-box">
        <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => onFile(e.target.files?.[0])} />
        <button onClick={() => fileRef.current?.click()}>📷 {scan ? 'Erneut fotografieren' : 'Lieferschein fotografieren (optional)'}</button>
        {progress !== null && <div className="progress"><div style={{ width: `${Math.round(progress * 100)}%` }} /><span>Lieferschein wird gelesen …</span></div>}
        {scanMsg && <p className="hint">{scanMsg}</p>}
        {preview && <img className="scan" src={preview} alt="Lieferschein" />}
      </div>
      <label>Silo
        <select value={siloId} onChange={(e) => { setSiloId(e.target.value); const s = data.silos.find((x) => x.id === e.target.value); if (!feedType && s?.feed_type) setFeedType(s.feed_type) }}>
          {data.silos.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </label>
      <label>Futtersorte<input value={feedType} onChange={(e) => setFeedType(e.target.value)} /></label>
      <NumberField label="Menge" value={amount} onChange={setAmount} />
      <label>Lieferdatum<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <label>Lieferant <span className="muted small">(optional)</span><input value={supplier} onChange={(e) => setSupplier(e.target.value)} /></label>
      <label>Lieferschein-Nr. <span className="muted small">(optional)</span><input value={noteNumber} onChange={(e) => setNoteNumber(e.target.value)} /></label>
      {err && <p className="notice">{err}</p>}
    </Sheet>
  )
}
