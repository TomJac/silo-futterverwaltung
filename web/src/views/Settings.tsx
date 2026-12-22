import { costsOf, DEFAULT_INVOICE } from '../prices'
import { Fold } from './ui'
import { useEffect, useState } from 'react'
import type { Ctx } from '../App'
import { BATCH_STABLES, type PriceSettings, type Batch, type BatchStable, type Silo, type StockCorrection } from '../types'
import { BatchForm } from './Animals'
import { EMPTY_NOTE } from './Plant'
import type { BackupInfo, Member } from '../data/api'
import { activeBatch, DEFAULT_EXIT_WEIGHT, DEFAULT_FCR, DEFAULT_GROWTH, intakeFor, kgText, stockAt, weightFor } from '../domain'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { resetDemo } from '../data/demo'
import { enableNotifications, isStandalone } from '../reminders'
import { ConfirmButton, EditedNote, NumberField, Sheet, fmtDate, localInput, parseNum } from './ui'
import { DEFAULT_MIX_PLAN, siloForFeed, stepTotal } from '../mixplan'

export default function Settings({ ctx }: { ctx: Ctx }) {
  const { api, data, windowDays, setWindowDays } = ctx
  const [notifMsg, setNotifMsg] = useState<string | null>(null)
  const [farm, setFarm] = useState<{ name: string; invite_code: string; members: Member[]; isOwner: boolean } | null>(null)
  useEffect(() => { api.farmInfo?.().then(setFarm) }, [api])
  const isiOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

  return (
    <>
      <div className="page-head"><h1>Einstellungen</h1></div>

      <Fold title={<>Bestell-Erinnerung</>}>
        {isiOS && !isStandalone() && (
          <p className="notice">Auf iPhone und iPad funktionieren Mitteilungen nur, wenn die App auf dem Home-Bildschirm liegt: In Safari auf „Teilen“ tippen, dann „Zum Home-Bildschirm“.</p>
        )}
        <button className="primary" onClick={async () => setNotifMsg(await enableNotifications(api).catch((e) => String(e.message ?? e)))}>Mitteilungen aktivieren</button>
        {notifMsg && <p className="hint">{notifMsg}</p>}
        <div className="form-row">
          <span>Prognose aus Ø der letzten</span>
          <select value={windowDays} onChange={(e) => setWindowDays(Number(e.target.value))}>
            {[3, 5, 7, 10, 14, 21, 30].map((d) => <option key={d} value={d}>{d} Tage</option>)}
          </select>
        </div>
      </Fold>

      <BatchSettings ctx={ctx} />
      <GrowthCurve ctx={ctx} />
      <MixPlanEditor ctx={ctx} />

      {data.silos.map((s) => <SiloSettings key={s.id} silo={s} ctx={ctx} />)}
      <FeedSiloSettings ctx={ctx} />
      {ctx.seePrices && <PriceSettingsFold ctx={ctx} />}

      {farm && (
        <Fold title={<>Betrieb {farm.name}</>}>
          <p>Mitarbeiter einladen: Konto in der App erstellen lassen und diesen Einladungscode eingeben.</p>
          <div className="invite">{farm.invite_code}</div>
          <h3>Benutzer</h3>
          <ul className="list">{farm.members.map((m) => <li key={m.user_id} className="row"><span>{m.display_name}</span><span className="muted small">{m.role === 'owner' ? 'Betriebsleiter' : 'Mitarbeiter'}</span></li>)}</ul>
        </Fold>
      )}

      <PeopleSettings ctx={ctx} />
      {api.backups && <BackupSettings ctx={ctx} />}
      <Fold title={<>Konto</>}>
        <p>Angemeldet als <strong>{api.userName}</strong>{api.mode === 'demo' ? ' (Demo)' : ''} <button className="link" onClick={ctx.switchUser}>Benutzer wechseln</button></p>
        {api.signOut && <button onClick={() => api.signOut!()}>Abmelden</button>}
        {api.mode === 'local' && <p>Daten liegen auf dem Server im Betrieb. <a href="./api/backup" download>Aktuellen Stand herunterladen</a> (zusätzlich legt der Server jeden Tag selbst eine Sicherung an).</p>}
        {api.mode === 'demo' && (
          <div className="actions">
            <ConfirmButton className="" label="Demo-Daten zurücksetzen" onConfirm={() => { resetDemo(); location.reload() }} />
            {ctx.onLeaveDemo && <button onClick={ctx.onLeaveDemo}>Zur Anmeldung</button>}
          </div>
        )}
      </Fold>
    </>
  )
}

function SiloSettings({ silo, ctx }: { silo: Silo; ctx: Ctx }) {
  const { api, data, reload } = ctx
  const [s, setS] = useState(silo)
  const [measured, setMeasured] = useState<number | null>(null)
  const [saved, setSaved] = useState(false)
  const [editC, setEditC] = useState<StockCorrection | null>(null)
  const [allC, setAllC] = useState(false)
  const corrections = data.corrections.filter((c) => c.silo_id === silo.id).sort((a, b) => b.measured_at.localeCompare(a.measured_at))
  useEffect(() => setS(silo), [silo])
  const dirty = JSON.stringify(s) !== JSON.stringify(silo)

  return (
    <Fold title={<>{silo.name}</>}>
      <label>Name<input value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} /></label>
      <label>Aktuelle Futtersorte<input value={s.feed_type ?? ''} onChange={(e) => setS({ ...s, feed_type: e.target.value || null })} /></label>
      <NumberField label="Kapazität" value={s.capacity_kg} onChange={(v) => setS({ ...s, capacity_kg: v ?? 0 })} />
      <NumberField label="Meldebestand" value={s.reorder_threshold_kg} onChange={(v) => setS({ ...s, reorder_threshold_kg: v ?? 0 })} />
      <NumberField label="Nr. auf dem Lieferschein" unit="" value={s.note_silo_no ?? null} onChange={(v) => setS({ ...s, note_silo_no: v == null ? null : Math.round(v) })} />
      <NumberField label="Lieferzeit" unit="Tage" value={s.lead_time_days} onChange={(v) => setS({ ...s, lead_time_days: Math.round(v ?? 0) })} />
      <button className="primary" disabled={!dirty} onClick={async () => { await api.updateSilo(s); await reload(); setSaved(true); setTimeout(() => setSaved(false), 2000) }}>
        {saved ? 'Gespeichert ✓' : 'Speichern'}
      </button>

      <h3>Inventur / Anfangsbestand</h3>
      <p className="hint">Berechneter Bestand: {kgText(stockAt(silo.id, data))}. Mit einem gemessenen Wert wird der Bestand ab jetzt neu gezählt, z. B. beim Start oder wenn das Silo leer ist.</p>
      <div className="form-row">
        <span>Gemessener Bestand</span>
        <NumberField aria="Gemessener Bestand" value={measured} onChange={setMeasured} />
        <button disabled={measured == null} onClick={async () => {
          await api.addCorrection({ silo_id: silo.id, measured_at: new Date().toISOString(), measured_kg: measured!, note: null, created_by: api.userName })
          setMeasured(null); reload()
        }}>Übernehmen</button>
      </div>
      {corrections.length > 0 && <>
        <h3>Bisherige Inventuren und Leer-Meldungen</h3>
        <ul className="list small">
          {(allC ? corrections : corrections.slice(0, 3)).map((c) => (
            <li key={c.id} className="row">
              <div>
                <div>{c.note === EMPTY_NOTE ? 'Silo leer gemeldet' : `Inventur ${kgText(c.measured_kg)}`}</div>
                <div className="muted small">{fmtDate(c.measured_at, true)} · {c.created_by}{c.note && c.note !== EMPTY_NOTE ? ` · ${c.note}` : ''}<EditedNote item={c} /></div>
              </div>
              <div className="row-end">
                <button className="link small" onClick={() => setEditC(c)}>Bearbeiten</button>
                <ConfirmButton className="link danger-text small" label="Löschen" onConfirm={async () => { await api.deleteCorrection(c.id); reload() }} />
              </div>
            </li>
          ))}
        </ul>
        {corrections.length > 3 && <button className="link small" onClick={() => setAllC(!allC)}>{allC ? 'Weniger zeigen' : `Alle ${corrections.length} zeigen`}</button>}
      </>}
      {editC && <CorrectionForm ctx={ctx} c={editC} onClose={() => setEditC(null)} />}
    </Fold>
  )
}

/** Inventur oder Leer-Meldung korrigieren */
function CorrectionForm({ ctx, c, onClose }: { ctx: Ctx; c: StockCorrection; onClose: () => void }) {
  const { api, reload } = ctx
  const [at, setAt] = useState(localInput(new Date(c.measured_at)))
  const [kg, setKg] = useState<number | null>(c.measured_kg)
  const [note, setNote] = useState(c.note ?? '')
  return (
    <Sheet title="Inventur bearbeiten" onClose={onClose} footer={
      <button className="primary wide" disabled={kg == null} onClick={async () => {
        await api.updateCorrection({ ...c, measured_at: new Date(at).toISOString(), measured_kg: kg!, note: kg === 0 && c.note === EMPTY_NOTE ? EMPTY_NOTE : note.trim() || null, edited_by: api.userName })
        await reload(); onClose()
      }}>Speichern</button>}>
      <label>Zeitpunkt<input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></label>
      <NumberField label="Gemessener Bestand" value={kg} onChange={setKg} />
      {c.note !== EMPTY_NOTE && <label>Notiz<input value={note} onChange={(e) => setNote(e.target.value)} /></label>}
      <p className="hint">Ab diesem Zeitpunkt zählt die App den Bestand ab dem gemessenen Wert neu.</p>
    </Sheet>
  )
}

function BatchSettings({ ctx }: { ctx: Ctx }) {
  const { api, data, reload } = ctx
  const [editB, setEditB] = useState<Batch | null>(null)
  const today = new Date().toISOString().slice(0, 10)
  const [form, setForm] = useState<Record<BatchStable, { date: string; count: number | null; weight: number | null }>>({
    alt: { date: today, count: 840, weight: null }, neu: { date: today, count: 840, weight: null },
  })
  return (
    <Fold title={<>Ställe und Durchgänge</>}>
      <p className="hint">Für die Prognose nach Ferkelwachstum. Ohne neuen Eintrag nimmt die App an, dass alle {Math.round(data.growth.cycle_days / 7)} Wochen ein neuer Durchgang mit gleicher Tierzahl kommt.</p>
      <div className="grid">
        {BATCH_STABLES.map((st) => {
          const b = activeBatch(st.id, data.batches, Date.now(), data.growth)
          const list = data.batches.filter((x) => x.stable === st.id).sort((a, c) => c.start_date.localeCompare(a.start_date))
          const f = form[st.id]
          return (
            <div key={st.id} className="card">
              <h3>{st.title}</h3>
              <p className="small">{!b ? 'Noch kein Durchgang eingetragen.' : b.empty ? 'Zurzeit Leerstand.' : `Aktuell: ${b.animals} Tiere, Tag ${b.dayInBatch + 1} von ${data.growth.duration_days}, ca. ${(weightFor(data.growth, b.dayInBatch, b.startWeight) ?? 0).toLocaleString('de-DE', { maximumFractionDigits: 1 })} kg${b.projected ? ' (fortgeschrieben)' : ''}.`}</p>
              <label>Einstalldatum<input type="date" value={f.date} onChange={(e) => setForm({ ...form, [st.id]: { ...f, date: e.target.value } })} /></label>
              <NumberField label="Tierzahl" unit="Tiere" value={f.count} onChange={(v) => setForm({ ...form, [st.id]: { ...f, count: v } })} />
              <NumberField label="Gesamtgewicht der Lieferung" unit="kg" value={f.weight} onChange={(v) => setForm({ ...form, [st.id]: { ...f, weight: v } })} />
              {f.weight && f.count ? <p className="hint">Ø {(f.weight / Math.round(f.count)).toLocaleString('de-DE', { maximumFractionDigits: 2 })} kg je Ferkel</p> : null}
              <button className="primary" disabled={!f.date || !f.count} onClick={async () => {
                await api.addBatch({ stable: st.id, start_date: f.date, animal_count: Math.round(f.count!), start_weight_kg: f.weight && f.count ? f.weight / Math.round(f.count) : null, note: null }); reload()
              }}>Einstallung eintragen</button>
              {list.length > 0 && (
                <ul className="list small">
                  {list.slice(0, 4).map((x) => (
                    <li key={x.id} className="row">
                      <span>{fmtDate(x.start_date)} · {x.animal_count} Tiere{x.start_weight_kg ? ` · ${x.start_weight_kg.toLocaleString('de-DE')} kg` : ''}<EditedNote item={x} /></span>
                      <span className="row-end">
                        <button className="link small" onClick={() => setEditB(x)}>Bearbeiten</button>
                        <ConfirmButton className="link danger-text small" label="Löschen" onConfirm={async () => { await api.deleteBatch(x.id); reload() }} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )
        })}
      </div>
      {editB && <BatchForm ctx={ctx} stable={editB.stable} batch={editB} onClose={() => setEditB(null)} />}
    </Fold>
  )
}

function GrowthCurve({ ctx }: { ctx: Ctx }) {
  const { api, data, reload } = ctx
  const [g, setG] = useState(data.growth)
  const [saved, setSaved] = useState(false)
  useEffect(() => setG(data.growth), [data.growth])
  const weeks = Math.ceil(g.duration_days / 7)
  const curve = Array.from({ length: weeks }, (_, i) => g.curve[i] ?? g.curve[g.curve.length - 1] ?? 0)
  const perAnimal = Array.from({ length: g.duration_days }, (_, d) => intakeFor({ ...g, curve }, d, 7)).reduce((a, b) => a + b, 0)
  const endWeight = weightFor(g, g.duration_days - 1, 7)
  const dirty = JSON.stringify({ ...g, curve }) !== JSON.stringify(data.growth)
  return (
    <Fold title={<>Futterkurve</>}>
      <p className="hint">Futteraufnahme in kg pro Tier und Tag je Haltungswoche. Die App gleicht die Kurve mit dem tatsächlich gefütterten Verbrauch der letzten 7 Tage ab.</p>
      <NumberField value={g.duration_days} unit="Tage" onChange={(v) => setG({ ...g, duration_days: Math.max(7, Math.round(v ?? 0)) })} label="Haltungsdauer" />
      <NumberField value={g.cycle_days} unit="Tage" onChange={(v) => setG({ ...g, cycle_days: Math.round(v ?? 0) })} label="Abstand der Einstallungen" />
      <NumberField value={g.exit_weight_kg === undefined ? DEFAULT_EXIT_WEIGHT : g.exit_weight_kg} unit="kg" onChange={(v) => setG({ ...g, exit_weight_kg: v })} label="Ausstallgewicht" />
      <NumberField value={g.fcr ?? DEFAULT_FCR} unit="kg/kg" onChange={(v) => setG({ ...g, fcr: v })} label="Futterverwertung" />
      <p className="hint">Futterverwertung: kg Futter je kg Zuwachs (Lieferant: 1,58). Damit schätzt die App das Gewicht aus dem tatsächlich gefressenen Futter.</p>
      {g.daily?.length ? (
        <div className="notice">
          <p><strong>Tageskurve des Futterlieferanten</strong> (Futterkurve Ferkel, Startgewicht 6 kg, 500 g/Tag, FuV 1,58): {g.daily[0].toLocaleString('de-DE')} bis {g.daily[g.daily.length - 1].toLocaleString('de-DE')} kg pro Tier und Tag über {g.daily.length - 1} Aufzuchttage, danach fortgeschrieben.</p>
          <p>Die App beginnt die Kurve beim eingetragenen Einstallgewicht jedes Durchgangs. Bei 7 kg: ca. {kgText(perAnimal)} Futter pro Tier in {g.duration_days} Tagen, Endgewicht ca. {endWeight?.toLocaleString('de-DE', { maximumFractionDigits: 1 })} kg. Die Gewichtszunahme ist auf das Ausstallgewicht abgestimmt; die Futtermenge lernt die App aus dem tatsächlichen Verbrauch.</p>
          <button onClick={() => setG({ ...g, daily: undefined, weight: undefined })}>Stattdessen Wochenwerte verwenden</button>
        </div>
      ) : <>
      <div className="curve">
        {curve.map((v, i) => (
          <label key={i}>Woche {i + 1}
            <NumberField value={v} unit="kg" onChange={(nv) => { const c = [...curve]; c[i] = nv ?? 0; setG({ ...g, curve: c }) }} />
          </label>
        ))}
      </div>
      <p className="hint">Summe pro Tier und Durchgang: {kgText(perAnimal)}</p>
      </>}
      <h3>Selbstlernend</h3>
      <label className="check"><input type="checkbox" checked={g.learning !== false} onChange={(e) => setG({ ...g, learning: e.target.checked })} />
        Kurve automatisch an den tatsächlichen Futterverbrauch anpassen</label>
      {g.learning !== false && <LearnedChart ctx={ctx} />}
      <div className="actions">
        <button className="primary" disabled={!dirty} onClick={async () => { await api.updateGrowth({ ...g, curve }); await reload(); setSaved(true); setTimeout(() => setSaved(false), 2000) }}>{saved ? 'Gespeichert ✓' : 'Speichern'}</button>
        <button onClick={() => setG(structuredClone(DEFAULT_GROWTH))}>Kurve des Lieferanten</button>
      </div>
    </Fold>
  )
}

function MixPlanEditor({ ctx }: { ctx: Ctx }) {
  const { api, data, reload } = ctx
  const [plan, setPlan] = useState(data.mixPlan)
  const [saved, setSaved] = useState(false)
  useEffect(() => setPlan(data.mixPlan), [data.mixPlan])
  const dirty = JSON.stringify(plan) !== JSON.stringify(data.mixPlan)
  const cols = [...plan.feeds.map((n) => ({ n, kind: 'feeds' as const })), ...plan.additives.map((n) => ({ n, kind: 'additives' as const }))]
  const set = (i: number, kind: 'feeds' | 'additives', name: string, v: number) =>
    setPlan({ ...plan, steps: plan.steps.map((st, j) => (j === i ? { ...st, [kind]: { ...st[kind], [name]: v } } : st)) })
  return (
    <Fold title={<>Mischplan (Vorlagen)</>}>
      <p className="hint">Die ersten Mischungen jedes Durchgangs. Beim Erfassen einer Mischung schlägt die App den nächsten Schritt für den gewählten Stall vor. {plan.feeds.map((f) => `${f} kommt aus: ${siloForFeed(f, data.silos)?.name ?? '?'}`).join(' · ')} (über „Aktuelle Futtersorte“ beim Silo änderbar).</p>
      <div className="scroll">
        <table className="plan-table">
          <thead><tr><th>Nr.</th>{cols.map((c) => <th key={c.n}>{c.n} [kg]</th>)}<th>Gesamt</th></tr></thead>
          <tbody>
            {plan.steps.map((st, i) => (
              <tr key={st.no}>
                <td>{st.no}</td>
                {cols.map((c) => (
                  <td key={c.n}><input key={String(st[c.kind][c.n])} inputMode="decimal" aria-label={`${st.no} ${c.n}`} defaultValue={String(st[c.kind][c.n] ?? 0).replace('.', ',')}
                    onBlur={(e) => set(i, c.kind, c.n, parseNum(e.target.value) ?? 0)} /></td>
                ))}
                <td>{stepTotal(st)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="actions">
        <button onClick={() => setPlan({ ...plan, steps: [...plan.steps, { no: `M${plan.steps.length + 1}`, feeds: Object.fromEntries(plan.feeds.map((f) => [f, 0])), additives: Object.fromEntries(plan.additives.map((a) => [a, 0])) }] })}>+ Schritt</button>
        {plan.steps.length > 1 && <button onClick={() => setPlan({ ...plan, steps: plan.steps.slice(0, -1) })}>Letzten Schritt entfernen</button>}
        <button className="primary" disabled={!dirty} onClick={async () => { await api.updateMixPlan(plan); await reload(); setSaved(true); setTimeout(() => setSaved(false), 2000) }}>{saved ? 'Gespeichert ✓' : 'Speichern'}</button>
        <ConfirmButton className="" label="Plan aus Datei wiederherstellen" onConfirm={() => setPlan(structuredClone(DEFAULT_MIX_PLAN))} />
      </div>
    </Fold>
  )
}

function LearnedChart({ ctx }: { ctx: Ctx }) {
  const { data, learned } = ctx
  const g = data.growth
  if (!learned.days) return <p className="hint">Noch keine Fütterungsdaten zu eingetragenen Durchgängen. Sobald Mischungen mit Stall-Aufteilung erfasst sind, lernt die App mit.</p>
  const rows = Array.from({ length: g.duration_days }, (_, d) => {
    const base = intakeFor(g, d, 7)
    return { tag: d + 1, Lieferant: Math.round(base * 1000) / 1000, Gelernt: Math.round(base * (learned.factors[d] ?? 1) * 1000) / 1000 }
  })
  const weekDiff = Array.from({ length: Math.ceil(g.duration_days / 7) }, (_, w) => {
    const f = learned.factors.slice(w * 7, w * 7 + 7)
    return Math.round((f.reduce((a, b) => a + b, 0) / f.length - 1) * 100)
  })
  return (
    <>
      <p className="hint">Gelernt aus {learned.days} Stall-Tagen mit Fütterungsdaten. Abweichung von der Lieferantenkurve je Woche: {weekDiff.map((p, i) => `W${i + 1} ${p > 0 ? '+' : ''}${p} %`).join(' · ')}</p>
      <div className="chart">
        <ResponsiveContainer width="100%" height={220}>
          <LineChart data={rows} margin={{ left: 0, right: 8 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="tag" fontSize={12} label={{ value: 'Haltungstag', position: 'insideBottom', offset: -2, fontSize: 12 }} height={36} />
            <YAxis fontSize={12} width={40} tickFormatter={(v) => v.toLocaleString('de-DE')} />
            <Tooltip formatter={(v) => `${Number(v).toLocaleString('de-DE')} kg/Tier`} labelFormatter={(l) => `Tag ${l}`} />
            <Legend />
            <Line dataKey="Lieferant" stroke="#9aa197" strokeDasharray="5 4" dot={false} strokeWidth={2} />
            <Line dataKey="Gelernt" stroke="var(--green)" dot={false} strokeWidth={2} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </>
  )
}

function PeopleSettings({ ctx }: { ctx: Ctx }) {
  const { api, data, reload } = ctx
  const [name, setName] = useState('')
  const save = async (people: string[], minutes = data.lockMinutes) => { await api.updatePeople(people, minutes); await reload() }
  return (
    <Fold title={<>Benutzer am Gerät</>}>
      <p className="hint">Diese Namen stehen auf dem Anmeldebildschirm zur Auswahl. Einträge werden mit dem gewählten Namen protokolliert.</p>
      <ul className="list">
        {data.people.map((p) => (
          <li key={p} className="row"><span>{p}{p === api.userName ? <span className="muted small"> · angemeldet</span> : ''}</span>
            {p !== api.userName && <ConfirmButton className="link danger-text small" label="Entfernen" onConfirm={() => save(data.people.filter((x) => x !== p))} />}
          </li>
        ))}
      </ul>
      <div className="form-row">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Neuer Benutzer" aria-label="Neuer Benutzer" />
        <button disabled={!name.trim() || data.people.includes(name.trim())} onClick={async () => { await save([...data.people, name.trim()]); setName('') }}>Hinzufügen</button>
      </div>
      <NumberField label="Automatisch abmelden nach" unit="Min." value={data.lockMinutes} onChange={(v) => { if (v != null && v >= 0) save(data.people, Math.round(v)) }} />
      <p className="hint">Nach dieser Zeit ohne Bedienung erscheint der Anmeldebildschirm. 0 = nie.</p>
    </Fold>
  )
}

function FeedSiloSettings({ ctx }: { ctx: Ctx }) {
  const { api, data, reload } = ctx
  const [f, setF] = useState(data.feedSilos)
  useEffect(() => setF(data.feedSilos), [data.feedSilos])
  const dirty = f.alt !== data.feedSilos.alt || f.neu !== data.feedSilos.neu
  return (
    <Fold title={<>Fütterungssilos</>}>
      <p className="hint">Der Inhalt wird aus den Förderungen vom Mischer und dem berechneten Verbrauch der Tiere geschätzt.</p>
      <NumberField label="Alter Stall" unit="kg" value={f.alt} onChange={(v) => setF({ ...f, alt: Math.max(0, Math.round(v ?? 0)) })} />
      <NumberField label="Neuer Stall" unit="kg" value={f.neu} onChange={(v) => setF({ ...f, neu: Math.max(0, Math.round(v ?? 0)) })} />
      <button className="primary" disabled={!dirty} onClick={async () => { await api.updateFeedSilos(f); await reload() }}>Speichern</button>
    </Fold>
  )
}

/** Preise: Zu- und Abschläge für Einkauf und Verkauf, MwSt., wer Preise sehen darf */
function PriceSettingsFold({ ctx }: { ctx: Ctx }) {
  const { api, data, reload } = ctx
  const [p, setP] = useState(data.prices)
  useEffect(() => setP(data.prices), [data.prices])
  const dirty = JSON.stringify(p) !== JSON.stringify(data.prices)
  const n = (v: number | null) => Math.max(0, v ?? 0)
  const buy = (k: keyof PriceSettings['buy'], v: unknown) => setP({ ...p, buy: { ...p.buy, [k]: v } })
  const sell = (k: keyof PriceSettings['sell'], v: unknown) => setP({ ...p, sell: { ...p.sell, [k]: v } })
  const toggle = (name: string) => setP({ ...p, viewers: p.viewers.includes(name) ? p.viewers.filter((x) => x !== name) : [...p.viewers, name] })
  const lockout = p.viewers.length > 0 && !p.viewers.includes(ctx.user)
  const inv = p.invoice ?? DEFAULT_INVOICE
  const setInv = (x: Partial<typeof inv>) => setP({ ...p, invoice: { ...inv, ...x } })
  return (
    <Fold title={<>Preise</>}>
      <h3>Wer sieht Preise?</h3>
      <div className="segmented viewers">
        {data.people.map((name) => <button key={name} className={p.viewers.includes(name) ? 'active' : ''} aria-pressed={p.viewers.includes(name)} onClick={() => toggle(name)}>{name}</button>)}
      </div>
      <p className="hint">{p.viewers.length ? 'Nur diese Personen sehen Ferkel- und Futterpreise und die Rechnung je Durchgang.' : 'Niemand ausgewählt: alle sehen die Preise.'} Die Preise sind in der App ausgeblendet, aber nicht verschlüsselt.</p>
      {lockout && <p className="warn-text small">Du nimmst dich selbst heraus und siehst die Preise nach dem Speichern nicht mehr.</p>}

      <NumberField label="MwSt." unit="%" value={p.vat_pct} onChange={(v) => setP({ ...p, vat_pct: n(v) })} />

      <h3>Einkauf (8-kg-Ferkel)</h3>
      <div className="form-row">
        <span>Basispreis 8 kg</span>
        <select value={p.buy.source} onChange={(e) => buy('source', e.target.value)}>
          <option value="hand">Preisliste (RVV automatisch, sonst von Hand)</option>
          <option value="derived">aus VEZG 25 kg ableiten</option>
        </select>
      </div>
      {p.buy.source === 'derived' && <NumberField label="Abstand zum 25-kg-Preis" unit="€" value={p.buy.derived_diff} onChange={(v) => buy('derived_diff', v ?? 0)} />}
      <NumberField label="Basisgewicht" unit="kg" value={p.buy.base_kg} onChange={(v) => buy('base_kg', n(v))} />
      <NumberField label="Abzug je kg darunter" unit="€" value={p.buy.below_per_kg} onChange={(v) => buy('below_per_kg', n(v))} />
      <NumberField label="Zuschlag je kg darüber" unit="€" value={p.buy.above_per_kg} onChange={(v) => buy('above_per_kg', n(v))} />
      <NumberField label="Qualitätszuschlag" unit="€/Ferkel" value={p.buy.quality} onChange={(v) => buy('quality', n(v))} />

      <h3>Verkauf (VEZG 25 kg)</h3>
      <NumberField label="Basisgewicht" unit="kg" value={p.sell.base_kg} onChange={(v) => sell('base_kg', n(v))} />
      <NumberField label="Zuschlag je kg bis Grenze" unit="€" value={p.sell.band_per_kg} onChange={(v) => sell('band_per_kg', n(v))} />
      <NumberField label="Grenze" unit="kg" value={p.sell.band_to_kg} onChange={(v) => sell('band_to_kg', n(v))} />
      <NumberField label="Zuschlag je kg über Grenze" unit="€" value={p.sell.above_per_kg} onChange={(v) => sell('above_per_kg', n(v))} />
      <NumberField label="Abzug je kg unter Basis" unit="€" value={p.sell.below_per_kg} onChange={(v) => sell('below_per_kg', n(v))} />
      <NumberField label="Qualitätszuschlag" unit="€/Ferkel" value={p.sell.quality} onChange={(v) => sell('quality', n(v))} />
      <NumberField label="Tierwohlzuschlag" unit="€/Ferkel" value={p.sell.welfare} onChange={(v) => sell('welfare', n(v))} />
      <h3>Pauschale Kosten je Durchgang</h3>
      {([['vet_per_pig', 'Tierarzt'], ['power_per_pig', 'Strom'], ['gas_per_pig', 'Gas'], ['other_per_pig', 'Sonstiges']] as const).map(([k, l]) => (
        <NumberField key={k} label={`${l} je eingestalltem Ferkel`} unit="€" value={costsOf(p)[k]} onChange={(v) => setP({ ...p, costs: { ...costsOf(p), [k]: Math.max(0, v ?? 0) } })} />
      ))}
      <p className="hint">Futterpreise trägst du bei jeder Lieferung ein (€ je dt netto).</p>

      <h3>Rechnung (Verkauf)</h3>
      <label>Absender (Name und Anschrift)<textarea rows={4} value={inv.seller} onChange={(e) => setInv({ seller: e.target.value })} /></label>
      <label>Steuernummer<input value={inv.tax_no} onChange={(e) => setInv({ tax_no: e.target.value })} /></label>
      <label>Bank<input value={inv.bank} onChange={(e) => setInv({ bank: e.target.value })} /></label>
      <label>IBAN<input value={inv.iban} onChange={(e) => setInv({ iban: e.target.value })} /></label>
      <label>Rechnungsnummer: Vorsatz<input value={inv.prefix} onChange={(e) => setInv({ prefix: e.target.value })} /></label>
      <NumberField label="Nächste laufende Nummer" unit="" value={inv.next_no} onChange={(v) => setInv({ next_no: Math.max(1, Math.round(v ?? 1)) })} />
      <button className="primary" disabled={!dirty} onClick={async () => { await api.updatePrices(p); await reload() }}>Speichern</button>
    </Fold>
  )
}

/** Sicherungen der letzten Tage herunterladen und bei Bedarf wieder einspielen */
function BackupSettings({ ctx }: { ctx: Ctx }) {
  const b = ctx.api.backups!
  const [list, setList] = useState<BackupInfo[] | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [file, setFile] = useState<{ name: string; data: unknown; info: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const load = () => b.list().then(setList).catch((e) => setErr(String(e.message ?? e)))
  useEffect(() => { load() }, [])
  const restore = async (from: { backup: string } | { data: unknown }, label: string) => {
    setBusy(true); setErr(null); setMsg(null)
    try { await b.restore(from); await ctx.reload(); setMsg(`Stand aus ${label} wiederhergestellt. Der vorherige Stand liegt als Sicherung „vor Wiederherstellung“ bereit.`); setFile(null); load() }
    catch (e) { setErr(String((e as Error).message ?? e)) } finally { setBusy(false) }
  }
  const pick = async (f: File | undefined) => {
    setErr(null); setFile(null)
    if (!f) return
    try {
      const data = JSON.parse(await f.text())
      if (!data || !Array.isArray(data.silos) || !Array.isArray(data.batches) || !Array.isArray(data.events)) throw new Error('Das ist keine Sicherung dieser App.')
      const n = (k: string) => (Array.isArray(data[k]) ? data[k].length : 0)
      setFile({ name: f.name, data, info: `${n('batches')} Durchgänge · ${n('events')} Tierbewegungen · ${n('mixes')} Mischungen · ${n('deliveries')} Lieferungen · ${n('journal')} Notizen` })
    } catch (e) { setErr(e instanceof SyntaxError ? 'Die Datei ist keine gültige Sicherung (kein JSON).' : String((e as Error).message ?? e)) }
  }
  const label = (x: BackupInfo) => ctx.api.mode === 'demo' ? 'Aktueller Stand' : x.safety ? `vor Wiederherstellung · ${new Date(x.at).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' })}`
    : /\d{4}-\d{2}-\d{2}/.test(x.name) ? `Sicherung vom ${fmtDate(`${x.name.match(/\d{4}-\d{2}-\d{2}/)![0]}T12:00:00`)}` : x.name
  const days = list?.filter((x) => !x.safety) ?? []
  const safety = list?.filter((x) => x.safety) ?? []
  const row = (x: BackupInfo) => (
    <li key={x.name} className="row">
      <div><div className="row-title">{label(x)}</div><div className="muted small">{(x.size / 1024).toLocaleString('de-DE', { maximumFractionDigits: 0 })} KB</div></div>
      <div className="row-end">
        <a className="link small" href={b.url(x.name)} download={x.name}>Herunterladen</a>
        {ctx.api.mode === 'local' && <ConfirmButton className="link danger-text small" label="Wiederherstellen" onConfirm={() => restore({ backup: x.name }, label(x))} />}
      </div>
    </li>
  )
  return (
    <Fold title={<>Sicherungen</>}>
      <p className="hint">{ctx.api.mode === 'local' ? 'Der Server legt jeden Tag eine Sicherung an und behält die letzten 30 Tage. Fotos von Lieferscheinen sind nicht enthalten.' : 'In der Demo kannst du den aktuellen Stand herunterladen und eine Sicherung wieder einspielen.'}</p>
      {list == null && !err && <p className="muted small">Lädt …</p>}
      {days.length > 0 && <ul className="list">{days.slice(0, 7).map(row)}</ul>}
      {days.length > 7 && <details><summary className="link small">Ältere Sicherungen ({days.length - 7})</summary><ul className="list">{days.slice(7).map(row)}</ul></details>}
      {safety.length > 0 && <details><summary className="link small">Stand vor Wiederherstellungen ({safety.length})</summary><ul className="list">{safety.map(row)}</ul></details>}
      <h3>Sicherung einspielen</h3>
      <label>Datei wählen (.json)<input type="file" accept=".json,application/json" onChange={(e) => pick(e.target.files?.[0])} /></label>
      {file && <div className="notice">
        <p><strong>{file.name}</strong><br /><span className="small">{file.info}</span></p>
        <p className="small">Der aktuelle Stand wird durch diese Sicherung ersetzt. Alles, was seitdem eingetragen wurde, fehlt danach{ctx.api.mode === 'local' ? ', liegt aber in der Sicherung „vor Wiederherstellung“' : ''}.</p>
        <ConfirmButton className="primary" label={busy ? 'Spielt ein …' : 'Jetzt einspielen'} onConfirm={() => restore({ data: file.data }, file.name)} />
      </div>}
      {msg && <p className="hint">{msg}</p>}
      {err && <p className="warn-text">{err}</p>}
    </Fold>
  )
}
