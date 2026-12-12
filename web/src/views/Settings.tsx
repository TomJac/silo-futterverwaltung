import { useEffect, useState } from 'react'
import type { Ctx } from '../App'
import { STABLES, type Silo, type Stable } from '../types'
import type { Member } from '../data/api'
import { activeBatch, DEFAULT_GROWTH, intakePerAnimal, kgText, stockAt } from '../domain'
import { resetDemo } from '../data/demo'
import { enableNotifications, isStandalone } from '../reminders'
import { NumberField, fmtDate } from './ui'

export default function Settings({ ctx }: { ctx: Ctx }) {
  const { api, data, windowDays, setWindowDays } = ctx
  const [notifMsg, setNotifMsg] = useState<string | null>(null)
  const [farm, setFarm] = useState<{ name: string; invite_code: string; members: Member[]; isOwner: boolean } | null>(null)
  useEffect(() => { api.farmInfo?.().then(setFarm) }, [api])
  const isiOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)

  return (
    <>
      <div className="page-head"><h1>Einstellungen</h1></div>

      <section className="card">
        <h2>Bestell-Erinnerung</h2>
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
      </section>

      <BatchSettings ctx={ctx} />
      <GrowthCurve ctx={ctx} />

      {data.silos.map((s) => <SiloSettings key={s.id} silo={s} ctx={ctx} />)}

      {farm && (
        <section className="card">
          <h2>Betrieb {farm.name}</h2>
          <p>Mitarbeiter einladen: Konto in der App erstellen lassen und diesen Einladungscode eingeben.</p>
          <div className="invite">{farm.invite_code}</div>
          <h3>Benutzer</h3>
          <ul className="list">{farm.members.map((m) => <li key={m.user_id} className="row"><span>{m.display_name}</span><span className="muted small">{m.role === 'owner' ? 'Betriebsleiter' : 'Mitarbeiter'}</span></li>)}</ul>
        </section>
      )}

      <section className="card">
        <h2>Konto</h2>
        <p>Angemeldet als <strong>{api.userName}</strong>{api.mode === 'demo' ? ' (Demo)' : ''}</p>
        {api.signOut && <button onClick={() => api.signOut!()}>Abmelden</button>}
        {api.mode === 'demo' && (
          <div className="actions">
            <button onClick={() => { if (window.confirm('Demo-Daten zurücksetzen?')) { resetDemo(); location.reload() } }}>Demo-Daten zurücksetzen</button>
            {ctx.onLeaveDemo && <button onClick={ctx.onLeaveDemo}>Zur Anmeldung</button>}
          </div>
        )}
      </section>
    </>
  )
}

function SiloSettings({ silo, ctx }: { silo: Silo; ctx: Ctx }) {
  const { api, data, reload } = ctx
  const [s, setS] = useState(silo)
  const [measured, setMeasured] = useState<number | null>(null)
  const [saved, setSaved] = useState(false)
  useEffect(() => setS(silo), [silo])
  const dirty = JSON.stringify(s) !== JSON.stringify(silo)

  return (
    <section className="card">
      <h2>{silo.name}</h2>
      <label>Name<input value={s.name} onChange={(e) => setS({ ...s, name: e.target.value })} /></label>
      <label>Aktuelle Futtersorte<input value={s.feed_type ?? ''} onChange={(e) => setS({ ...s, feed_type: e.target.value || null })} /></label>
      <NumberField label="Kapazität" value={s.capacity_kg} onChange={(v) => setS({ ...s, capacity_kg: v ?? 0 })} />
      <NumberField label="Meldebestand" value={s.reorder_threshold_kg} onChange={(v) => setS({ ...s, reorder_threshold_kg: v ?? 0 })} />
      <NumberField label="Lieferzeit" unit="Tage" value={s.lead_time_days} onChange={(v) => setS({ ...s, lead_time_days: Math.round(v ?? 0) })} />
      <button className="primary" disabled={!dirty} onClick={async () => { await api.updateSilo(s); await reload(); setSaved(true); setTimeout(() => setSaved(false), 2000) }}>
        {saved ? 'Gespeichert ✓' : 'Speichern'}
      </button>

      <h3>Inventur / Anfangsbestand</h3>
      <p className="hint">Berechneter Bestand: {kgText(stockAt(silo.id, data))}. Mit einem gemessenen Wert wird der Bestand ab jetzt neu gezählt, z. B. beim Start oder wenn das Silo leer ist.</p>
      <div className="form-row">
        <NumberField label="Gemessener Bestand" value={measured} onChange={setMeasured} />
        <button disabled={measured == null} onClick={async () => {
          await api.addCorrection({ silo_id: silo.id, measured_at: new Date().toISOString(), measured_kg: measured!, note: null, created_by: api.userName })
          setMeasured(null); reload()
        }}>Übernehmen</button>
      </div>
    </section>
  )
}

function BatchSettings({ ctx }: { ctx: Ctx }) {
  const { api, data, reload } = ctx
  const today = new Date().toISOString().slice(0, 10)
  const [form, setForm] = useState<Record<Stable, { date: string; count: number | null }>>({
    alt: { date: today, count: 840 }, neu: { date: today, count: 840 },
  })
  return (
    <section className="card">
      <h2>Ställe und Durchgänge</h2>
      <p className="hint">Für die Prognose nach Ferkelwachstum. Ohne neuen Eintrag nimmt die App an, dass alle {Math.round(data.growth.cycle_days / 7)} Wochen ein neuer Durchgang mit gleicher Tierzahl kommt.</p>
      <div className="grid">
        {STABLES.map((st) => {
          const b = activeBatch(st.id, data.batches, Date.now(), data.growth)
          const list = data.batches.filter((x) => x.stable === st.id).sort((a, c) => c.start_date.localeCompare(a.start_date))
          const f = form[st.id]
          return (
            <div key={st.id} className="card">
              <h3>{st.title}</h3>
              <p className="small">{!b ? 'Noch kein Durchgang eingetragen.' : b.empty ? 'Zurzeit Leerstand.' : `Aktuell: ${b.animals} Tiere, Tag ${b.dayInBatch + 1} von ${data.growth.duration_days}${b.projected ? ' (fortgeschrieben)' : ''}.`}</p>
              <label>Einstalldatum<input type="date" value={f.date} onChange={(e) => setForm({ ...form, [st.id]: { ...f, date: e.target.value } })} /></label>
              <NumberField label="Tierzahl" unit="Tiere" value={f.count} onChange={(v) => setForm({ ...form, [st.id]: { ...f, count: v } })} />
              <button className="primary" disabled={!f.date || !f.count} onClick={async () => {
                await api.addBatch({ stable: st.id, start_date: f.date, animal_count: Math.round(f.count!), note: null }); reload()
              }}>Einstallung eintragen</button>
              {list.length > 0 && (
                <ul className="list small">
                  {list.slice(0, 4).map((x) => (
                    <li key={x.id} className="row">
                      <span>{fmtDate(x.start_date)} · {x.animal_count} Tiere</span>
                      <button className="link danger-text" onClick={async () => { if (window.confirm('Durchgang löschen?')) { await api.deleteBatch(x.id); reload() } }}>Löschen</button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

function GrowthCurve({ ctx }: { ctx: Ctx }) {
  const { api, data, reload } = ctx
  const [g, setG] = useState(data.growth)
  const [saved, setSaved] = useState(false)
  useEffect(() => setG(data.growth), [data.growth])
  const weeks = Math.ceil(g.duration_days / 7)
  const curve = Array.from({ length: weeks }, (_, i) => g.curve[i] ?? g.curve[g.curve.length - 1] ?? 0)
  const perAnimal = Array.from({ length: g.duration_days }, (_, d) => intakePerAnimal(curve, d, g.duration_days)).reduce((a, b) => a + b, 0)
  const dirty = JSON.stringify({ ...g, curve }) !== JSON.stringify(data.growth)
  return (
    <section className="card">
      <h2>Futterkurve</h2>
      <p className="hint">Futteraufnahme in kg pro Tier und Tag je Haltungswoche. Die App gleicht die Kurve mit dem tatsächlich gefütterten Verbrauch der letzten 7 Tage ab.</p>
      <NumberField value={g.duration_days} unit="Tage" onChange={(v) => setG({ ...g, duration_days: Math.max(7, Math.round(v ?? 0)) })} label="Haltungsdauer" />
      <NumberField value={g.cycle_days} unit="Tage" onChange={(v) => setG({ ...g, cycle_days: Math.round(v ?? 0) })} label="Abstand der Einstallungen" />
      <div className="curve">
        {curve.map((v, i) => (
          <label key={i}>Woche {i + 1}
            <NumberField value={v} unit="kg" onChange={(nv) => { const c = [...curve]; c[i] = nv ?? 0; setG({ ...g, curve: c }) }} />
          </label>
        ))}
      </div>
      <p className="hint">Summe pro Tier und Durchgang: {kgText(perAnimal)}</p>
      <div className="actions">
        <button className="primary" disabled={!dirty} onClick={async () => { await api.updateGrowth({ ...g, curve }); await reload(); setSaved(true); setTimeout(() => setSaved(false), 2000) }}>{saved ? 'Gespeichert ✓' : 'Speichern'}</button>
        <button onClick={() => setG(structuredClone(DEFAULT_GROWTH))}>Standardwerte</button>
      </div>
    </section>
  )
}
