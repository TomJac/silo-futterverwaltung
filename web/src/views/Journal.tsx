import { useState } from 'react'
import type { Ctx } from '../App'
import { COMPARTMENTS, JOURNAL_CATEGORIES, PENS, TENNE_PENS, STABLES, stableTitle, type JournalEntry, type Stable } from '../types'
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
                <div className="muted small">{fmtDate(j.entry_date)} · {stableTitle(j.stable)}{j.category ? ` · ${j.category}` : ''} · {j.created_by}</div>
                <div className="journal-text">{j.text}</div>
              </div>
              <NoteActions ctx={ctx} entry={j} onEdit={setEditing} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function JournalForm({ ctx, stable: initial, spot, entry, onClose }: { ctx: Ctx; stable: Stable; spot?: { compartment: number; pen: number | null } | null; entry?: JournalEntry; onClose: () => void }) {
  const [compartment, setCompartment] = useState<number | null>(entry ? entry.compartment ?? null : spot?.compartment || null)
  const [pen, setPen] = useState<number | null>(entry ? entry.pen ?? null : spot?.pen ?? null)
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
        const fields = { stable, entry_date: date, category, text: text.trim(), compartment: stable === 'tenne' ? null : compartment, pen: stable === 'tenne' ? pen : !compartment ? null : pen }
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
          <span>Abteil</span>
          <div className="segmented">
            <button className={!compartment ? 'active' : ''} onClick={() => { setCompartment(null); setPen(null) }}>Ganzer Stall</button>
            {Array.from({ length: COMPARTMENTS }, (_, i) => <button key={i} className={compartment === i + 1 ? 'active' : ''} onClick={() => setCompartment(i + 1)}>{i + 1}</button>)}
          </div>
        </div>
        {compartment && <div className="form-row">
          <span>Bucht</span>
          <div className="segmented">
            <button className={!pen ? 'active' : ''} onClick={() => setPen(null)}>Ganzes Abteil</button>
            {Array.from({ length: PENS }, (_, i) => <button key={i} className={pen === i + 1 ? 'active' : ''} onClick={() => setPen(i + 1)}>{i + 1}</button>)}
          </div>
        </div>}
      </>}
      {stable === 'tenne' && <div className="form-row">
        <span>Bucht</span>
        <div className="segmented">
          <button className={!pen ? 'active' : ''} onClick={() => setPen(null)}>Ganze Tenne</button>
          {Array.from({ length: TENNE_PENS }, (_, i) => <button key={i} className={pen === i + 1 ? 'active' : ''} onClick={() => setPen(i + 1)}>{i + 1}</button>)}
        </div>
      </div>}
      <label>Datum<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <div className="quick">
        {JOURNAL_CATEGORIES.map((c) => <button key={c} className={'chip' + (category === c ? ' active' : '')} onClick={() => setCategory(category === c ? null : c)}>{c}</button>)}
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
