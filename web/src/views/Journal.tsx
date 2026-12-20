import { useState } from 'react'
import type { Ctx } from '../App'
import { COMPARTMENTS, JOURNAL_CATEGORIES, NOTE_TEMPLATES, PENS, TENNE_PENS, STABLES, noteSpots, noteSpotsText, stableTitle, type JournalEntry, type NoteSpot, type Stable } from '../types'
import { ConfirmButton, Empty, Sheet, fmtDate } from './ui'

/** Bestandstagebuch: Notizen pro Stall, filterbar, neueste zuerst */
export function Journal({ ctx, onAdd }: { ctx: Ctx; onAdd: (s: Stable) => void }) {
  const { data, api, reload } = ctx
  const [filter, setFilter] = useState<Stable | 'alle'>('alle')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<JournalEntry | null>(null)
  const q = query.trim().toLowerCase()
  const entries = [...data.journal]
    .filter((j) => filter === 'alle' || j.stable === filter)
    .filter((j) => !q || j.text.toLowerCase().includes(q) || (j.category ?? '').toLowerCase().includes(q))
    .sort((a, b) => b.entry_date.localeCompare(a.entry_date) || (b.created_at ?? '').localeCompare(a.created_at ?? ''))
  return (
    <section className="card">
      <div className="page-head small-head">
        <h2>Bestandstagebuch</h2>
        <button className="primary" onClick={() => onAdd(filter === 'alle' ? 'alt' : filter)}>+ Notiz</button>
      </div>
      <div className="journal-filter">
        <div className="segmented">
          <button className={filter === 'alle' ? 'active' : ''} onClick={() => setFilter('alle')}>Alle</button>
          {STABLES.map((s) => <button key={s.id} className={filter === s.id ? 'active' : ''} onClick={() => setFilter(s.id)}>{s.title}</button>)}
        </div>
        <input type="search" placeholder="Suchen" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Tagebuch durchsuchen" />
      </div>
      {entries.length === 0 ? <Empty>Noch keine Einträge.</Empty> : (
        <ul className="list">
          {entries.map((j) => (
            <li key={j.id} className="row journal-row">
              <div>
                <div className="muted small">{fmtDate(j.entry_date)} · {stableTitle(j.stable)}{noteSpotsText(j) ? ` · ${noteSpotsText(j)}` : ''}{j.category ? ` · ${j.category}` : ''} · {j.created_by}</div>
                <div className="journal-text">{j.text}</div>
              </div>
              <NoteActions ctx={ctx} entry={j} onEdit={setEditing} />
            </li>
          ))}
        </ul>
      )}
      {editing && <JournalForm ctx={ctx} stable={editing.stable} entry={editing} onClose={() => setEditing(null)} />}
    </section>
  )
}

/** Menüpunkt „Stallbuch“: alle Notizen aller Ställe */
export function JournalPage({ ctx }: { ctx: Ctx }) {
  const [adding, setAdding] = useState<Stable | null>(null)
  return (
    <>
      <div className="page-head"><h1>Stallbuch</h1></div>
      <Journal ctx={ctx} onAdd={setAdding} />
      {adding && <JournalForm ctx={ctx} stable={adding} onClose={() => setAdding(null)} />}
    </>
  )
}

export function JournalForm({ ctx, stable: initial, spot, entry, onClose }: { ctx: Ctx; stable: Stable; spot?: { compartment: number; pen: number | null } | null; entry?: JournalEntry; onClose: () => void }) {
  // Auswahl: Abteil → Buchten (leere Liste = ganzes Abteil); in der Tenne nur Buchten unter Schlüssel 0
  const [sel, setSel] = useState<Map<number, number[]>>(() => {
    const m = new Map<number, number[]>()
    const start: NoteSpot[] = entry ? noteSpots(entry) : spot ? [{ compartment: spot.compartment || null, pen: spot.pen }] : []
    for (const s of start) {
      const k = s.compartment ?? 0
      const list = m.get(k) ?? []
      if (s.pen != null && !list.includes(s.pen)) list.push(s.pen)
      m.set(k, list)
    }
    return m
  })
  const toggleComp = (c: number) => setSel((m) => { const n = new Map(m); if (n.has(c)) n.delete(c); else n.set(c, []); return n })
  const togglePen = (c: number, p: number) => setSel((m) => {
    const n = new Map(m); const list = n.get(c) ?? []
    n.set(c, list.includes(p) ? list.filter((x) => x !== p) : [...list, p].sort((a, b) => a - b)); return n
  })
  const tennePens = sel.get(0) ?? []
  const comps = [...sel.keys()].filter((c) => c > 0).sort((a, b) => a - b)
  const { api, reload } = ctx
  const [stable, setStable] = useState<Stable>(entry?.stable ?? initial)
  const [date, setDate] = useState(() => { if (entry) return entry.entry_date; const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })
  const [category, setCategory] = useState<string | null>(entry?.category ?? null)
  const [text, setText] = useState(entry?.text ?? '')
  const [busy, setBusy] = useState(false)
  return (
    <Sheet title={entry ? 'Notiz bearbeiten' : 'Notiz ins Tagebuch'} onClose={onClose} footer={
      <button className="primary wide" disabled={!text.trim() || busy} onClick={async () => {
        setBusy(true)
        const spots: NoteSpot[] = stable === 'tenne'
          ? tennePens.map((p) => ({ compartment: null, pen: p }))
          : comps.flatMap((c): NoteSpot[] => { const ps = sel.get(c) ?? []; return ps.length ? ps.map((p) => ({ compartment: c, pen: p })) : [{ compartment: c, pen: null }] })
        const first = spots[0]
        const fields = { stable, entry_date: date, category, text: text.trim(), compartment: first?.compartment ?? null, pen: first?.pen ?? null, spots: spots.length > 1 ? spots : null }
        if (entry) await api.updateJournal({ ...entry, ...fields })
        else await api.addJournal({ ...fields, created_by: api.userName })
        await reload(); onClose()
      }}>Speichern</button>}>
      <div className="form-row">
        <span>Stall</span>
        <div className="segmented">{STABLES.map((s) => <button key={s.id} className={stable === s.id ? 'active' : ''} onClick={() => setStable(s.id)}>{s.title}</button>)}</div>
      </div>
      {stable !== 'tenne' && <>
        <div className="form-row">
          <span>Abteil <small className="muted">(mehrere möglich)</small></span>
          <div className="segmented">
            <button className={!comps.length ? 'active' : ''} onClick={() => setSel(new Map())}>Ganzer Stall</button>
            {Array.from({ length: COMPARTMENTS }, (_, i) => <button key={i} className={sel.has(i + 1) ? 'active' : ''} aria-pressed={sel.has(i + 1)} onClick={() => toggleComp(i + 1)}>{i + 1}</button>)}
          </div>
        </div>
        {comps.map((c) => <div key={c} className="form-row">
          <span>Bucht in Abteil {c}</span>
          <div className="segmented">
            <button className={!(sel.get(c) ?? []).length ? 'active' : ''} onClick={() => setSel((m) => new Map(m).set(c, []))}>Ganzes Abteil</button>
            {Array.from({ length: PENS }, (_, i) => <button key={i} className={(sel.get(c) ?? []).includes(i + 1) ? 'active' : ''} aria-pressed={(sel.get(c) ?? []).includes(i + 1)} onClick={() => togglePen(c, i + 1)}>{i + 1}</button>)}
          </div>
        </div>)}
      </>}
      {stable === 'tenne' && <div className="form-row">
        <span>Bucht <small className="muted">(mehrere möglich)</small></span>
        <div className="segmented">
          <button className={!tennePens.length ? 'active' : ''} onClick={() => setSel(new Map())}>Ganze Tenne</button>
          {Array.from({ length: TENNE_PENS }, (_, i) => <button key={i} className={tennePens.includes(i + 1) ? 'active' : ''} aria-pressed={tennePens.includes(i + 1)} onClick={() => togglePen(0, i + 1)}>{i + 1}</button>)}
        </div>
      </div>}
      <label>Datum<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <div className="quick">
        {JOURNAL_CATEGORIES.map((c) => <button key={c} className={'chip' + (category === c ? ' active' : '')} onClick={() => setCategory(category === c ? null : c)}>{c}</button>)}
      </div>
      <div className="form-row note-templates">
        <span>Vorlagen</span>
        <div className="quick">
          {NOTE_TEMPLATES.map((t) => {
            const on = text.split('\n').some((l) => l.trim() === t.text)
            return <button key={t.text} className={'chip' + (on ? ' active' : '')} aria-pressed={on} onClick={() => {
              const lines = text.split('\n').filter((l) => l.trim())
              const next = on ? lines.filter((l) => l.trim() !== t.text) : [...lines, t.text]
              setText(next.join('\n'))
              if (!on && !category) setCategory(t.category)
            }}>{t.text}</button>
          })}
        </div>
      </div>
      <label>Notiz<textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} autoFocus /></label>
    </Sheet>
  )
}

/** Bearbeiten und Löschen, nur für eigene Notizen */
export function NoteActions({ ctx, entry, onEdit }: { ctx: Ctx; entry: JournalEntry; onEdit: (j: JournalEntry) => void }) {
  if (entry.created_by !== ctx.api.userName) return null
  return (
    <div className="note-actions">
      <button className="link small" onClick={() => onEdit(entry)}>Bearbeiten</button>
      <ConfirmButton className="link danger-text small" label="Löschen" onConfirm={async () => { await ctx.api.deleteJournal(entry.id); ctx.reload() }} />
    </div>
  )
}
