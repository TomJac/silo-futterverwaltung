import { useState } from 'react'
import type { Ctx } from '../App'
import { BATCH_STABLES, SIZE_CLASSES, STABLES, stableTitle, type AnimalEvent, type BatchStable, type SizeClass, type Stable } from '../types'
import { activeBatch, assignEvents, batchStock, groupsAt, lossBaseWeight, lossWeight, kgText, tenneState, weightFor, weightFromFeed, type Group } from '../domain'
import { ConfirmButton, EditedNote, Empty, NumberField, Sheet, fmtDate } from './ui'
import { JournalForm } from './Journal'
import { StableMap, TenneNotes, type Spot } from './StableMap'
import { LossSpotPicker, emptySpot, spotLabel, spotValid } from './LossSpot'
import { BatchList, BatchReportSheet, CompartmentPicker } from './BatchReport'
import type { Batch } from '../types'

const num = (n: number, d = 0) => n.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d })
type Kind = Exclude<AnimalEvent['kind'], 'abschluss'>
const KIND_TITLE: Record<AnimalEvent['kind'], string> = { verkauf: 'Verkauf', verlust: 'Verlust', umstallung: 'Umstallung', abschluss: 'Durchgang beendet (Abweichung)' }

export default function Animals({ ctx, stable }: { ctx: Ctx; stable: Stable }) {
  const { data, api, reload } = ctx
  const [form, setForm] = useState<{ kind: Kind | 'einstallung' | 'notiz'; stable: Stable; spot?: Spot; batch?: Batch; event?: AnimalEvent } | null>(null)
  const editEvent = (e: AnimalEvent) => setForm({ kind: e.kind as Kind, stable: e.stable, event: e })
  const editBatch = (b: Batch) => setForm({ kind: 'einstallung', stable: b.stable, batch: b })
  const [report, setReport] = useState<Batch | null>(null)
  const reportBatch = report ? data.batches.find((b) => b.id === report.id) ?? null : null
  const tn = tenneState(data, data.batches, data.growth, Date.now())
  const tenneWeight = tn.curveDay != null && data.growth.weight?.length ? weightFor({ ...data.growth, start_day: tn.curveDay }, 0) : null
  const tenneEvents = data.events.filter((e) => e.stable === 'tenne')
  const tenneIn = data.events.filter((e) => e.kind === 'umstallung' && e.to_stable === 'tenne').reduce((s, e) => s + e.count, 0)

  const buttons = (st: Stable) => (
    <div className="quick stable-actions">
      {st !== 'tenne' && <button className="chip" onClick={() => setForm({ kind: 'einstallung', stable: st })}>+ Einstallen</button>}
      <button className="chip" onClick={() => setForm({ kind: 'verlust', stable: st })}>+ Verlust</button>
      <button className="chip" onClick={() => setForm({ kind: 'verkauf', stable: st })}>+ Verkaufen</button>
      <button className="chip" onClick={() => setForm({ kind: 'umstallung', stable: st })}>Umstallen</button>
    </div>
  )

  return (
    <>
      <div className="single-stable">
        {BATCH_STABLES.filter((st) => st.id === stable).map((st) => {
          const b = activeBatch(st.id, data.batches, Date.now(), data.growth, data.events)
          // Jeder Durchgang im Stall mit eigenem Bestand (jüngster zuerst); steht keiner drin, der zuletzt eingestallte
          const present = (b?.groups ?? []).filter((x) => x.batch && x.alive > 0).reverse()
          const latest = [...data.batches].filter((x) => x.stable === st.id).sort((x, y) => y.start_date.localeCompare(x.start_date))[0]
          const blocks = present.length ? present.map((x) => ({ batch: x.batch as Batch, group: x })) : latest && !b?.projected ? [{ batch: latest, group: null }] : []
          return (
            <StableMap key={st.id} ctx={ctx} stable={st.id} title={st.title} alive={b?.totalAlive ?? 0}
              onAddNote={(s, spot) => setForm({ kind: 'notiz', stable: s, spot })}
              actions={buttons(st.id)} footer={<BatchList ctx={ctx} stable={st.id} title="Frühere Durchgänge" exclude={blocks.map((x) => x.batch.id!)} onEdit={(b) => setForm({ kind: 'einstallung', stable: st.id, batch: b })} />}>
              {blocks.length === 0 ? <p className="muted">Kein aktueller Durchgang eingetragen.</p>
                : blocks.map(({ batch, group }) => <StockBlock key={batch.id} ctx={ctx} stable={st.id} batch={batch} group={group} multi={blocks.length > 1} onEdit={() => editBatch(batch)} onEditEvent={editEvent} onEditBatch={editBatch} onReport={(b) => ctx.go('batches', `batch:${b.id}`)} />)}
            </StableMap>
          )
        })}
      </div>
      {stable === 'tenne' && <TenneNotes ctx={ctx} alive={tn.alive} onAddNote={(s, spot) => setForm({ kind: 'notiz', stable: s, spot })} actions={buttons('tenne')} footer={<><LossList ctx={ctx} stable="tenne" onEdit={editEvent} /><Movements ctx={ctx} stable="tenne" onEdit={editEvent} onEditBatch={editBatch} /></>}>
          <div className="kpis">
            <div><div className="muted small">Im Stall</div><div className="kpi-value">{num(tn.alive)}</div></div>
            <div><div className="muted small">Verluste</div><div className="kpi-value">{num(tenneEvents.filter((e) => e.kind === 'verlust').reduce((s, e) => s + e.count, 0))}</div></div>
            <div><div className="muted small">Verkauft</div><div className="kpi-value">{num(tenneEvents.filter((e) => e.kind === 'verkauf').reduce((s, e) => s + e.count, 0))}</div></div>
          </div>
          <dl>
            <dt>Umgestallt herein</dt><dd>{num(tenneIn)} Tiere gesamt</dd>
            {tenneWeight != null && tn.alive > 0 && <><dt>Gewicht aktuell</dt><dd>ca. {num(tenneWeight, 1)} kg/Tier</dd></>}
          </dl>
      </TenneNotes>}
      {reportBatch && <BatchReportSheet ctx={ctx} batch={reportBatch} onClose={() => setReport(null)} onEdit={() => { setReport(null); editBatch(reportBatch) }} />}
      {form?.kind === 'notiz' && <JournalForm ctx={ctx} stable={form.stable} spot={form.spot ?? null} onClose={() => setForm(null)} />}
      {form && form.kind !== 'einstallung' && form.kind !== 'notiz' && <EventForm ctx={ctx} kind={form.kind} stable={form.stable} event={form.event} onClose={() => setForm(null)} />}
      {form?.kind === 'einstallung' && <BatchForm ctx={ctx} stable={form.stable === 'neu' ? 'neu' : 'alt'} batch={form.batch} onClose={() => setForm(null)} />}
    </>
  )
}

/** Bestand eines Durchgangs im Stall: Abteile, Tiere, Gewicht, Futter */
function StockBlock({ ctx, stable, batch, group, multi, onEdit, onEditEvent, onEditBatch, onReport }: { ctx: Ctx; stable: BatchStable; batch: Batch; group: Group | null; multi: boolean; onEdit: () => void; onEditEvent: (e: AnimalEvent) => void; onEditBatch: (b: Batch) => void; onReport: (b: Batch) => void }) {
  const { data } = ctx
  const [show, setShow] = useState<'verluste' | 'bewegungen' | null>(null)
  const toggle = (k: 'verluste' | 'bewegungen') => setShow(show === k ? null : k)
  const s = batchStock(stable, batch, data, data.growth)
  const part = ctx.feedLevels[stable].parts?.find((p) => p.batch.id === batch.id)
  const w = group ? groupWeight(data.growth, group) : null
  const wf = weightFromFeed(stable, batch, data, data.growth, ctx.feedLevels[stable].kg, Date.now(), part ? part.level.kg : null)
  const day = group ? group.dayInBatch + 1 : null
  return (
    <div className={`stock-block multi ${group?.rest ? 'rest' : ''}`}>
      <div className="stock-head">
        <strong>Durchgang {fmtDate(batch.start_date)}</strong>
        <span className="badge comp-badge">{batch.compartments?.length ? `Abteil ${[...batch.compartments].sort().join(', ')}` : 'ganzer Stall'}</span>
        <button className="link small" onClick={onEdit} aria-label="Abteile ändern">Ändern</button>
      </div>
      <div className="kpis">
        <div><div className="muted small">Im Stall</div><div className="kpi-value">{num(s.alive)}</div></div>
        <div><div className="muted small">Verluste</div><div className="kpi-value">{num(s.lost)}</div><div className="small">{num(s.lossRate * 100, 1)} %</div></div>
        <div><div className="muted small">Verkauft</div><div className="kpi-value">{num(s.sold)}</div>{s.sold > 0 && s.soldWeightKg > 0 && <div className="small">Ø {num(s.soldWeightKg / s.sold, 1)} kg</div>}</div>
      </div>
      <dl>
        <dt>Eingestallt</dt><dd>{num(batch.animal_count)} Tiere{batch.start_weight_kg ? ` · gesamt ${num(batch.start_weight_kg * batch.animal_count)} kg (Ø ${num(batch.start_weight_kg, 1)} kg)` : ''}{batch.supplier ? ` · ${batch.supplier}` : ''}</dd>
        {(s.movedOut > 0 || s.movedIn > 0) && <><dt>Umgestallt</dt><dd>{s.movedOut > 0 ? `${num(s.movedOut)} hinaus` : ''}{s.movedOut > 0 && s.movedIn > 0 ? ' · ' : ''}{s.movedIn > 0 ? `${num(s.movedIn)} herein` : ''}</dd></>}
        {day != null && <><dt>Haltungstag</dt><dd>{day}{group?.rest ? ' (Restferkel)' : ` von ${data.growth.duration_days}`}</dd></>}
        {w != null && s.alive > 0 && <><dt>Gewicht laut Kurve</dt><dd>ca. {num(w, 1)} kg/Tier · {kgText(w * s.alive)} gesamt</dd></>}
        {wf && <><dt>Gewicht aus Futter</dt><dd>ca. {num(wf.weightKg, 1)} kg/Tier <span className="muted small">({num(wf.eatenPerAnimalKg, 1)} kg Futter/Tier ÷ {num(wf.fcr, 2)})</span></dd></>}
        <dt>Gefüttert</dt><dd>{kgText(s.fedKg)}{s.fcr ? ` · Futterverwertung 1 : ${num(s.fcr, 2)}` : ''}</dd>
        {part && <><dt>Im Fütterungssilo</dt><dd>ca. {kgText(part.level.kg)} · {kgText(part.level.perDayKg)}/Tag</dd></>}
      </dl>
      <div className="quick detail-toggles">
        <button className={`chip ${show === 'verluste' ? 'active' : ''}`} aria-expanded={show === 'verluste'} onClick={() => toggle('verluste')}>Verluste {show === 'verluste' ? 'ausblenden' : 'anzeigen'}</button>
        <button className={`chip ${show === 'bewegungen' ? 'active' : ''}`} aria-expanded={show === 'bewegungen'} onClick={() => toggle('bewegungen')}>Tierbewegungen {show === 'bewegungen' ? 'ausblenden' : 'anzeigen'}</button>
        <button className="chip" aria-label={`Auswertung Durchgang ${fmtDate(batch.start_date)}`} onClick={() => onReport(batch)}>Auswertung</button>
      </div>
      {show === 'verluste' && <LossList ctx={ctx} stable={stable} only={batch.id} onEdit={onEditEvent} />}
      {show === 'bewegungen' && <Movements ctx={ctx} stable={stable} only={batch.id} onEdit={onEditEvent} onEditBatch={onEditBatch} />}
    </div>
  )
}

const groupWeight = (g: Ctx['data']['growth'], x: Group) => weightFor(g, x.dayInBatch, x.startWeight)

type Section = { batch: Batch | null; current: boolean }
type SecRow = { id: string; date: string; batchId: string | null }

/** Durchgänge eines Stalls (jüngster zuerst) und zu welchem Durchgang jede Tierbewegung gehört */
function batchSections(ctx: Ctx, stable: Stable) {
  const { data } = ctx
  if (stable === 'tenne') return { sections: [{ batch: null, current: true }] as Section[], of: (_id: string): string | null => null }
  const { list, out } = assignEvents(stable, data.batches, data.events, data.growth)
  const owner = new Map<string, string>()
  list.forEach((b, i) => out[i].forEach((x) => owner.set((x.e as AnimalEvent).id, b.id!)))
  const present = new Set(groupsAt(stable, data.batches, data.events, Date.now(), data.growth).filter((g) => g.batch && g.alive > 0).map((g) => g.batch!.id))
  const newest = [...list].reverse() as Batch[]
  if (!present.size && newest[0]) present.add(newest[0].id)
  const sections: Section[] = newest.map((b) => ({ batch: b, current: present.has(b.id) }))
  sections.push({ batch: null, current: false })
  return { sections, of: (id: string) => owner.get(id) ?? null }
}

/** Nur ein Durchgang: eine Liste ohne Abschnittskopf */
const onlyBatch = (x: ReturnType<typeof batchSections>, only?: string) => only
  ? { sections: [{ batch: null, current: true }] as Section[], of: (id: string) => (x.of(id) === only ? null : '-') }
  : x
const keep = (only?: string) => (r: SecRow) => !only || r.batchId === null

/** Listet Einträge je Durchgang: aktuelle Durchgänge offen, frühere auf Wunsch */
function BySection<R extends SecRow>({ sections, rows, sum, render, empty }: { sections: Section[]; rows: R[]; sum: (rs: R[]) => string; render: (r: R) => JSX.Element; empty: string }) {
  const [older, setOlder] = useState(false)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const filled = sections.map((s) => ({ s, rs: rows.filter((r) => r.batchId === (s.batch?.id ?? null)).sort((x, y) => y.date.localeCompare(x.date)) }))
  const cur = filled.filter((x) => x.s.current)
  const old = filled.filter((x) => !x.s.current && x.rs.length)
  const single = sections.length === 1
  const block = ({ s, rs }: (typeof filled)[number]) => {
    const key = s.batch?.id ?? '-'
    const shown = open[key] ? rs : rs.slice(0, 3)
    return (
      <div key={key} className="sec-block">
        {!single && <div className="sec-head">
          <strong>{s.batch ? `Durchgang ${fmtDate(s.batch.start_date)}` : 'Ohne Durchgang'}</strong>
          {s.batch?.compartments?.length ? <span className="badge comp-badge">Abteil {s.batch.compartments.join(', ')}</span> : null}
          {rs.length > 0 && <span className="muted small sec-sum">{sum(rs)}</span>}
        </div>}
        {rs.length === 0 ? <p className="muted small sec-empty">{empty}</p> : <ul className="list">{shown.map(render)}</ul>}
        {rs.length > 3 && <button className="link small" onClick={() => setOpen({ ...open, [key]: !open[key] })}>{open[key] ? 'Weniger zeigen' : `Alle ${rs.length} zeigen`}</button>}
      </div>
    )
  }
  return (
    <>
      {cur.map(block)}
      {old.length > 0 && <button className="link small sec-older" onClick={() => setOlder(!older)}>{older ? 'Frühere Durchgänge ausblenden' : `Frühere Durchgänge zeigen (${old.length})`}</button>}
      {older && old.map(block)}
    </>
  )
}

/** Verluste eines Stalls als eigene Liste je Durchgang: jedes Tier einzeln mit Bucht, Größe und Ursache */
export function LossList({ ctx, stable, onEdit, only }: { ctx: Ctx; stable: Stable; onEdit: (e: AnimalEvent) => void; only?: string }) {
  const { data, api, reload } = ctx
  const { sections, of } = onlyBatch(batchSections(ctx, stable), only)
  const rows = data.events.filter((e) => e.kind === 'verlust' && e.stable === stable).map((e) => ({ id: e.id, date: e.event_date, batchId: of(e.id), e })).filter(keep(only))
  const total = rows.filter((r) => sections.some((s) => s.current && (s.batch?.id ?? null) === r.batchId)).reduce((s, r) => s + r.e.count, 0)
  return (
    <>
      {only ? <h4 className="detail-head">Verluste</h4> : <h3>Verluste{total > 0 ? ` (${num(total)})` : ''}</h3>}
      {rows.length === 0 ? <Empty>Keine Verluste eingetragen.</Empty> : (
        <BySection sections={sections} rows={rows} empty="Keine Verluste." sum={(rs) => `${num(rs.reduce((s, r) => s + r.e.count, 0))} Tiere`} render={({ e }) => (
          <li key={e.id} className="row">
            <div>
              <div className="row-title">{spotLabel(e) || 'Ohne Ortsangabe'}{e.size_class ? <span className="badge warn loss-size">{SIZE_CLASSES.find((c) => c.id === e.size_class)?.title}</span> : null}</div>
              <div className="muted small">{[fmtDate(e.event_date), e.weight_kg ? `${num(e.weight_kg, 1)} kg` : '', e.note ?? '', e.created_by].filter(Boolean).join(' · ')}<EditedNote item={e} /></div>
            </div>
            <div className="row-end">
              <strong className="warn-text">−{num(e.count)}</strong>
              <button className="link small" onClick={() => onEdit(e)}>Bearbeiten</button>
              <ConfirmButton className="link danger-text small" label="Löschen" onConfirm={async () => { await api.deleteEvent(e.id); reload() }} />
            </div>
          </li>
        )} />
      )}
    </>
  )
}

/** Tierbewegungen eines Stalls je Durchgang: Einstallungen, Verkäufe, Umstallungen hinein und hinaus (Verluste stehen in eigener Liste) */
export function Movements({ ctx, stable, onEdit, onEditBatch, only }: { ctx: Ctx; stable: Stable; onEdit: (e: AnimalEvent) => void; onEditBatch: (b: Batch) => void; only?: string }) {
  const { data, api, reload } = ctx
  const { sections, of } = onlyBatch(batchSections(ctx, stable), only)
  type Row = SecRow & { title: string; detail: string; delta: number; del?: () => Promise<void>; edit?: () => void; edited?: AnimalEvent | Batch }
  const rows: Row[] = []
  for (const b of data.batches) {
    if (b.stable !== stable) continue
    rows.push({ id: 'b' + b.id, date: b.start_date, batchId: only ? (b.id === only ? null : '-') : b.id, title: 'Einstallung', delta: b.animal_count, edit: () => onEditBatch(b), edited: b,
      detail: [b.start_weight_kg ? `${num(b.start_weight_kg, 1)} kg` : '', b.supplier ?? ''].filter(Boolean).join(' · ') })
  }
  for (const e of data.events) {
    const incoming = e.kind === 'umstallung' && e.to_stable === stable
    if (e.kind === 'verlust' || (e.stable !== stable && !incoming)) continue
    const title = e.kind === 'umstallung' ? (incoming ? `Umstallung aus ${stableTitle(e.stable)}` : `Umstallung nach ${e.to_stable ? stableTitle(e.to_stable) : '?'}`) : KIND_TITLE[e.kind]
    const detail = [
      spotLabel(e),
      e.size_class ? SIZE_CLASSES.find((c) => c.id === e.size_class)?.title : '',
      e.weight_kg ? `${kgText(e.weight_kg)} (Ø ${num(e.weight_kg / e.count, 1)} kg)` : '',
      e.partner ?? '', e.note ?? '', e.created_by,
    ].filter(Boolean).join(' · ')
    rows.push({ id: e.id, date: e.event_date, batchId: of(e.id), title, detail, delta: incoming ? e.count : -e.count,
      del: async () => { await api.deleteEvent(e.id); reload() }, edit: e.kind === 'abschluss' ? undefined : () => onEdit(e), edited: e })
  }
  const shownRows = rows.filter(keep(only))
  const net = (rs: Row[]) => { const n = rs.reduce((s, r) => s + r.delta, 0); return `Saldo ${n > 0 ? '+' : n < 0 ? '−' : ''}${num(Math.abs(n))}` }
  return (
    <>
      {only ? <h4 className="detail-head">Tierbewegungen</h4> : <h3>Tierbewegungen</h3>}
      {shownRows.length === 0 ? <Empty>Noch keine Tierbewegungen.</Empty> : (
        <BySection sections={sections} rows={shownRows} empty="Keine Bewegungen." sum={net} render={(r) => (
          <li key={r.id} className="row">
            <div>
              <div className="row-title">{r.title}</div>
              <div className="muted small">{fmtDate(r.date)}{r.detail ? ` · ${r.detail}` : ''}{r.edited && <EditedNote item={r.edited} />}</div>
            </div>
            <div className="row-end">
              <strong>{r.delta > 0 ? '+' : '−'}{num(Math.abs(r.delta))}</strong>
              {r.edit && <button className="link small" onClick={r.edit}>Bearbeiten</button>}
              {r.del && <ConfirmButton className="link danger-text small" label="Löschen" onConfirm={r.del} />}
            </div>
          </li>
        )} />
      )}
    </>
  )
}

export function EventForm({ ctx, kind, stable: initial, event, batchId, onClose }: { ctx: Ctx; kind: Kind; stable: Stable; event?: AnimalEvent; batchId?: string; onClose: () => void }) {
  const { api, reload, data } = ctx
  const [stable, setStable] = useState<Stable>(event?.stable ?? initial)
  const [toStable, setToStable] = useState<Stable>(event?.to_stable ?? (initial === 'tenne' ? 'alt' : 'tenne'))
  const [date, setDate] = useState(event?.event_date ?? localDate())
  const [count, setCount] = useState<number | null>(event ? event.count : kind === 'verlust' ? 1 : null)
  const [priceNet, setPriceNet] = useState<number | null>(event?.price_net_eur ?? null)
  const [basis, setBasis] = useState<number | null>(event?.basis_eur ?? null)
  const [weight, setWeight] = useState<number | null>(event?.weight_kg ?? null)
  const [weightMode, setWeightMode] = useState<'gesamt' | 'tier'>(event || kind === 'verkauf' ? 'gesamt' : 'tier')
  const [size, setSize] = useState<SizeClass | null>(event?.size_class ?? null)
  const [spot, setSpot] = useState(event ? { compartment: event.compartment ?? null, pen: event.pen ?? null, sick_bay: !!event.sick_bay } : emptySpot())
  const [partner, setPartner] = useState(event ? event.partner ?? '' : kind === 'verkauf' ? lastPartner(data.events) : '')
  const [note, setNote] = useState(event?.note ?? '')
  const [busy, setBusy] = useState(false)
  // Stehen mehrere Durchgänge im Stall (neue Ferkel + Restferkel), kann die Gruppe gewählt werden (Stand am gewählten Datum)
  const groups = stable === 'tenne' ? [] : groupsAt(stable, data.batches, event ? data.events.filter((x) => x.id !== event.id) : data.events, new Date(`${date}T12:00:00`).getTime(), data.growth).filter((x) => x.batch && x.alive > 0)
  const [groupId, setGroupId] = useState<string | null>(event?.batch_id ?? batchId ?? null)
  // Fest zugeordneter Durchgang (z. B. abgeschlossen, Bearbeitung aus der Durchgangsansicht) bleibt erhalten
  const chosen = groups.find((x) => x.batch!.id === groupId)?.batch!.id ?? (groupId && (batchId || event?.batch_id) ? groupId : null)
  // Ort beim Verlust nur Pflicht bei neuen Einzelverlusten im laufenden Stall
  const spotOptional = !!batchId || (!!event && !event.compartment && !event.pen) || (count ?? 1) > 1
  // Verlust: Gewicht vorbelegt mit dem Ø-Gewicht des Durchgangs im Abteil (Klein −20 %, Groß +20 %), bis es von Hand geändert wird
  const [lossManual, setLossManual] = useState(event?.weight_kg != null)
  const lossKg = kind !== 'verlust' ? null : lossManual ? weight : lossWeight(size, lossBaseWeight(stable, spot.compartment, data, data.growth, new Date(`${date}T12:00:00`).getTime()))
  const total = kind === 'verlust' ? lossKg : weight == null ? null : weightMode === 'gesamt' ? weight : weight * (count ?? 0)
  const valid = !!count && count > 0 && (kind !== 'umstallung' || toStable !== stable) && (kind !== 'verlust' || spotOptional || spotValid(stable, spot))
  const save = async () => {
    setBusy(true)
    const loc = kind === 'verlust' ? { compartment: stable === 'tenne' ? null : spot.compartment, pen: spot.sick_bay ? null : spot.pen, sick_bay: stable !== 'tenne' && spot.sick_bay } : {}
    const fields = { ...loc, stable, event_date: date, kind, count: Math.round(count!), weight_kg: total,
      ...(kind === 'verkauf' ? { price_net_eur: priceNet, basis_eur: basis } : {}),
      to_stable: kind === 'umstallung' ? toStable : null, size_class: kind === 'verlust' ? size : null, batch_id: chosen,
      partner: partner.trim() || null, note: note.trim() || null }
    if (event) await api.updateEvent({ ...event, ...fields, edited_by: api.userName })
    else await api.addEvent({ ...fields, created_by: api.userName })
    await reload(); onClose()
  }
  const title = event ? { verkauf: 'Verkauf bearbeiten', verlust: 'Verlust bearbeiten', umstallung: 'Umstallung bearbeiten' }[kind]
    : { verkauf: 'Verkauf erfassen', verlust: 'Verlust erfassen', umstallung: 'Ferkel umstallen' }[kind]
  return (
    <Sheet title={title} onClose={onClose} footer={<button className="primary wide" disabled={!valid || busy} onClick={save}>Speichern</button>}>
      <StablePicker label={kind === 'umstallung' ? 'Von' : 'Stall'} options={STABLES} value={stable} onChange={(v) => { setStable(v); setSpot(emptySpot()); if (v === toStable) setToStable(v === 'tenne' ? 'alt' : 'tenne') }} />
      {kind === 'umstallung' && <StablePicker label="Nach" options={STABLES.filter((s) => s.id !== stable)} value={toStable} onChange={setToStable} />}
      {groups.length > 1 && (
        <div className="form-row">
          <span>Gruppe</span>
          <div className="segmented">
            {groups.map((x, i) => (
              <button key={x.batch!.id} className={(chosen ?? groups[0].batch!.id) === x.batch!.id ? 'active' : ''} onClick={() => setGroupId(x.batch!.id ?? null)}>
                {i === groups.length - 1 ? 'Neue' : 'Rest'} ({num(x.alive)})
              </button>
            ))}
          </div>
        </div>
      )}
      <label>Datum<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <NumberField label={kind === 'verlust' ? 'Anzahl Verluste' : 'Anzahl'} unit="Tiere" value={count} onChange={setCount} />
      {kind === 'verlust' && <LossSpotPicker stable={stable} value={spot} onChange={setSpot} />}
      {kind === 'verlust' && (
        <div className="form-row">
          <span>Größe</span>
          <div className="segmented">{SIZE_CLASSES.map((c) => <button key={c.id} className={size === c.id ? 'active' : ''} onClick={() => { setSize(size === c.id ? null : c.id); setLossManual(false) }}>{c.title}</button>)}</div>
        </div>
      )}
      {kind === 'verlust' && <NumberField label="Gewicht" value={lossKg} onChange={(v) => { setWeight(v); setLossManual(true) }} />}
{kind !== 'verlust' && <>
      <div className="form-row">
        <span>Gewicht {kind !== 'verkauf' && <span className="muted small">(optional)</span>}</span>
        <div className="segmented">
          <button className={weightMode === 'gesamt' ? 'active' : ''} onClick={() => setWeightMode('gesamt')}>gesamt</button>
          <button className={weightMode === 'tier' ? 'active' : ''} onClick={() => setWeightMode('tier')}>pro Tier</button>
        </div>
      </div>
      <NumberField label={weightMode === 'gesamt' ? 'Gesamtgewicht' : 'Ø Gewicht pro Tier'} value={weight} onChange={setWeight} />
      {total != null && count ? <p className="hint">{kgText(total)} gesamt · Ø {num(total / count, 1)} kg pro Tier</p> : null}
      </>}
      {kind === 'umstallung' && <p className="hint">Mit Gewicht schätzt die App Futterbedarf und Gewicht in der Tenne genauer; ohne Gewicht nimmt sie das Alter aus dem Herkunfts-Durchgang.</p>}
      {kind === 'verkauf' && ctx.seePrices && <>
        <NumberField label="Erlös netto laut Abrechnung (optional)" unit="€" value={priceNet} onChange={setPriceNet} />
        <NumberField label="VEZG-Notierung laut Abrechnung (optional)" unit="€" value={basis} onChange={setBasis} />
        <p className="hint">Ohne Angabe rechnet die App mit der Notierung der Woche. Erlös ohne Tierwohlzuschlag.</p>
      </>}
      {kind === 'verkauf' && <label>Abnehmer<input value={partner} onChange={(e) => setPartner(e.target.value)} /></label>}
      {kind === 'verlust'
        ? <label>Ursache <span className="muted small">(optional)</span><input value={note} onChange={(e) => setNote(e.target.value)} list="loss-reasons" />
            <datalist id="loss-reasons">{['Durchfall', 'Atemwege', 'Kümmerer', 'Erdrückt', 'Unbekannt'].map((r) => <option key={r} value={r} />)}</datalist>
          </label>
        : <label>Notiz<input value={note} onChange={(e) => setNote(e.target.value)} /></label>}
    </Sheet>
  )
}

export function BatchForm({ ctx, stable: initial, batch, onClose }: { ctx: Ctx; stable: BatchStable; batch?: Batch; onClose: () => void }) {
  const { api, reload, data } = ctx
  const last = [...data.batches].sort((a, b) => b.start_date.localeCompare(a.start_date))[0]
  const [stable, setStable] = useState<BatchStable>(batch?.stable ?? initial)
  const [date, setDate] = useState(batch?.start_date ?? localDate())
  const [count, setCount] = useState<number | null>(batch?.animal_count ?? last?.animal_count ?? 840)
  // Erfasst wird das Gesamtgewicht der Lieferung; gespeichert wird zusätzlich der Schnitt je Ferkel
  const [total, setTotal] = useState<number | null>(batch?.start_weight_kg && batch.animal_count ? Math.round(batch.start_weight_kg * batch.animal_count * 10) / 10 : null)
  const weight = total && count ? total / Math.round(count) : null
  const [supplier, setSupplier] = useState(batch ? batch.supplier ?? '' : last?.supplier ?? '')
  const [comps, setComps] = useState<number[]>(batch?.compartments ?? [])
  const [buyNet, setBuyNet] = useState<number | null>(batch?.buy_net_eur ?? null)
  const [buyBasis, setBuyBasis] = useState<number | null>(batch?.buy_basis_eur ?? null)
  // Stehen noch Restferkel im Stall, sollten deren Abteile frei bleiben
  const rest = batch ? [] : groupsAt(stable, data.batches, data.events, Date.now(), data.growth).filter((x) => x.batch && x.alive > 0)
  const save = async () => {
    const fields = { start_date: date, animal_count: Math.round(count!), start_weight_kg: weight, supplier: supplier.trim() || null, compartments: comps.length && comps.length < 4 ? comps : null, buy_net_eur: buyNet, buy_basis_eur: buyBasis }
    if (batch) await api.updateBatch({ ...batch, ...fields, edited_by: api.userName })
    else await api.addBatch({ stable, ...fields, note: null })
    await reload(); onClose()
  }
  return (
    <Sheet title={batch ? 'Durchgang bearbeiten' : 'Einstallung erfassen'} onClose={onClose} footer={
      <div className="actions" style={{ width: '100%' }}>
        {batch && <ConfirmButton label="Durchgang löschen" onConfirm={async () => { await api.deleteBatch(batch.id); await reload(); onClose() }} />}
        <button className={`primary ${batch ? '' : 'wide'}`} disabled={!count || !date} onClick={save}>Speichern</button>
      </div>}>
      {!batch && <StablePicker label="Stall" options={BATCH_STABLES} value={stable} onChange={setStable} />}
      <label>Einstalldatum<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <CompartmentPicker value={comps} onChange={setComps} />
      <p className="hint">{comps.length === 0 || comps.length === 4 ? 'Ganzer Stall.' : `Belegt: Abteil ${comps.join(', ')}.`} Verluste und Notizen in diesen Abteilen werden diesem Durchgang zugeordnet.
        {rest.length > 0 && ` Im Stall stehen noch ${rest.map((x) => `${x.alive} Tiere vom ${fmtDate(x.batch!.start_date)}${x.batch!.compartments?.length ? ` (Abteil ${x.batch!.compartments.join(', ')})` : ''}`).join(', ')}: deren Abteile hier abwählen.`}</p>
      <NumberField label="Anzahl" unit="Tiere" value={count} onChange={setCount} />
      <NumberField label="Gesamtgewicht der Lieferung" unit="kg" value={total} onChange={setTotal} />
      {weight != null && <p className={weight < 3 || weight > 15 ? 'warn-text' : 'hint'}>Ø {num(weight, 2)} kg je Ferkel{weight < 3 || weight > 15 ? ': bitte prüfen, ob das Gesamtgewicht stimmt' : ''}</p>}
      <label>Lieferant der Ferkel<input value={supplier} onChange={(e) => setSupplier(e.target.value)} /></label>
      {ctx.seePrices && <>
        <NumberField label="Einkauf netto laut Abrechnung (optional)" unit="€" value={buyNet} onChange={setBuyNet} />
        <NumberField label="8-kg-Notierung laut Abrechnung (optional)" unit="€" value={buyBasis} onChange={setBuyBasis} />
        <p className="hint">Ohne Angabe rechnet die App mit der Notierung und den Zuschlägen aus den Einstellungen.</p>
      </>}
    </Sheet>
  )
}

function StablePicker<T extends string>({ label, options, value, onChange }: { label: string; options: { id: T; title: string }[]; value: T; onChange: (s: T) => void }) {
  return (
    <div className="form-row">
      <span>{label}</span>
      <div className="segmented">{options.map((s) => <button key={s.id} className={value === s.id ? 'active' : ''} onClick={() => onChange(s.id)}>{s.title}</button>)}</div>
    </div>
  )
}

const lastPartner = (events: AnimalEvent[]) => [...events].filter((e) => e.kind === 'verkauf' && e.partner).sort((a, b) => b.event_date.localeCompare(a.event_date))[0]?.partner ?? ''
const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
