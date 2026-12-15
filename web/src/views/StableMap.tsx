import { useState, type ReactNode } from 'react'
import type { Ctx } from '../App'
import { COMPARTMENTS, PENS, TENNE_PENS, type BatchStable, type JournalEntry, type Mix, type Stable } from '../types'
import { Empty, fmtDate } from './ui'
import { kgText } from '../domain'
import { MixRow } from './Mixes'
import { JournalForm, NoteActions } from './Journal'
import { compartmentOwners } from '../report'

export type Spot = { compartment: number; pen: number | null } | null

export const spotText = (j: Pick<JournalEntry, 'compartment' | 'pen'>) =>
  j.compartment ? `Abteil ${j.compartment}${j.pen ? ` · Bucht ${j.pen}` : ''}` : ''

/** Tiere auf die Buchten verteilen: jede Gruppe gleichmäßig auf die Abteile, die sie belegt. */
function perPen(total: number, owners: ({ alive: number; batch: { compartments?: number[] | null } | null } | null)[] = []) {
  const groups = [...new Set(owners.filter(Boolean))] as NonNullable<typeof owners[number]>[]
  if (!groups.length) {
    const n = COMPARTMENTS * PENS
    const base = Math.floor(total / n), extra = total % n
    return (c: number, p: number) => base + (((c - 1) * PENS + (p - 1)) < extra ? 1 : 0)
  }
  return (c: number, p: number) => {
    const g = owners[c - 1]
    if (!g) return 0
    const comps = owners.map((o, k) => (o === g ? k + 1 : 0)).filter(Boolean)
    const idx = comps.indexOf(c) * PENS + (p - 1), n = comps.length * PENS
    return Math.floor(g.alive / n) + (idx < g.alive % n ? 1 : 0)
  }
}

/** Schema eines Stalls: 4 Abteile mit je 4 Buchten, Futtergang; Notizen je Bucht markiert. */
export function StableMap({ ctx, stable, title, alive, onAddNote, children, actions, footer }: {
  ctx: Ctx; stable: BatchStable; title: string; alive: number; onAddNote: (s: Stable, spot: Spot) => void
  children?: ReactNode; actions?: ReactNode; footer?: ReactNode
}) {
  const { data, api, reload } = ctx
  const [sel, setSel] = useState<Spot>(null)
  const [editing, setEditing] = useState<JournalEntry | null>(null)
  const notes = [...data.journal].filter((j) => j.stable === stable)
    .sort((a, b) => b.entry_date.localeCompare(a.entry_date) || (b.created_at ?? '').localeCompare(a.created_at ?? ''))
  const recent = (c: number, p?: number) => notes.filter((j) => j.compartment === c && (p === undefined || j.pen === p)
    && Date.now() - new Date(j.entry_date).getTime() < 14 * 86_400_000).length
  const shown = notes.filter((j) => !sel || (j.compartment === sel.compartment && (sel.pen == null || j.pen === sel.pen)))
  const occ = compartmentOwners(stable, data)
  // Mehrere Gruppen im Stall: Restferkel ohne eigenes Abteil teilen sich die Buchten mit (Anzeige je Abteil-Besitzer)
  const multi = occ.groups.filter((x) => x.batch).length > 1
  const count = perPen(alive, multi ? occ.owners : [])
  const unplaced = multi ? occ.groups.filter((x) => !occ.owners.includes(x)) : []
  const ownerLabel = (c: number) => { const o = occ.owners[c - 1]; return o?.batch && multi ? `${o.rest ? 'Rest ' : ''}${fmtDate(o.batch.start_date).slice(0, 6)}` : '' }

  // Grundriss: Mittelgang zwischen linker und rechter Seite; unten links Abteil 1, unten rechts 2, oben links 3, oben rechts 4
  const cw = 230, aisle = 70, penW = 102, penH = 56, rowH = 166
  const W = 20 + 2 * cw + aisle
  const H = 2 * rowH + 14
  // Lage laut Skizze: Neuer Stall oben 3 | 4, unten 1 | 2; Alter Stall oben 1 | 2, unten 3 | 4
  const pos = (c: number) => ({ col: (c - 1) % 2, row: stable === 'neu' ? (c <= 2 ? 1 : 0) : (c <= 2 ? 0 : 1) })
  // Buchten im Abteil (Zeile oben, Zeile unten): linke Abteile 4 2 / 3 1, rechte Abteile 2 4 / 1 3
  const penAt = (col: number, slot: number) => (col === 0 ? [4, 2, 3, 1] : [2, 4, 1, 3])[slot]
  return (
    <section className="card stable-map">
      <div className="page-head small-head">
        <h2 style={{ margin: 0 }}>{title}</h2>
        <button className="primary" onClick={() => onAddNote(stable, sel)}>+ Notiz{sel ? ` (${spotText({ compartment: sel.compartment, pen: sel.pen })})` : ''}</button>
      </div>
      {actions}
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Schema ${title}`}>
        {Array.from({ length: COMPARTMENTS }, (_, ci) => {
          const c = ci + 1
          const { col, row } = pos(c)
          const x = 10 + col * (cw + aisle)
          const top = 40 + row * rowH
          const cSel = sel?.compartment === c && sel.pen == null
          return (
            <g key={c}>
              <rect x={x} y={top - 30} width={cw} height={160} rx="8" className={`sm-comp ${cSel ? 'sel' : ''}`}
                onClick={() => setSel(cSel ? null : { compartment: c, pen: null })} />
              <text x={x + 10} y={top - 10} className="sm-comp-t" onClick={() => setSel(cSel ? null : { compartment: c, pen: null })}>Abteil {c}</text>
              {ownerLabel(c) && <text x={x + 82} y={top - 10} className={`sm-comp-b ${occ.owners[c - 1]?.rest ? 'rest' : ''}`}>{ownerLabel(c)}</text>}
              {recent(c) > 0 && <text x={x + cw - 10} y={top - 10} className="sm-note-count">✎ {recent(c)}</text>}
              {Array.from({ length: PENS }, (_, slot) => {
                const p = penAt(col, slot)
                const px = x + 10 + (slot % 2) * (penW + 5), py = top + 5 + Math.floor(slot / 2) * (penH + 5)
                const pSel = sel?.compartment === c && sel.pen === p
                const n = count(c, p)
                return (
                  <g key={p} className="sm-pen-g" onClick={() => setSel(pSel ? null : { compartment: c, pen: p })}>
                    <rect x={px} y={py} width={penW} height={penH} rx="6" className={`sm-pen ${pSel ? 'sel' : ''} ${n ? 'occ' : ''}`} />
                    <text x={px + 8} y={py + 16} className="sm-pen-t">Bucht {p}</text>
                    <text x={px + penW / 2} y={py + 45} className="sm-pen-n">{n || '–'}</text>
                    {recent(c, p) > 0 && <circle cx={px + penW - 12} cy={py + 14} r="7" className="sm-dot" />}
                  </g>
                )
              })}
            </g>
          )
        })}
        <rect x={10 + cw + 10} y="10" width={aisle - 20} height={H - 20} rx="6" className="sm-aisle" />
        <text x={W / 2} y={H / 2} className="sm-aisle-t" transform={`rotate(-90 ${W / 2} ${H / 2})`} dominantBaseline="middle">Mittelgang</text>
      </svg>
      <p className="hint">{multi ? `Datum am Abteil = Einstallung des Durchgangs. ${unplaced.length ? `${unplaced.map((x) => `${x.alive} Tiere vom ${fmtDate(x.batch!.start_date)}`).join(', ')} ohne eigenes Abteil. ` : ''}` : alive ? `Ca. ${Math.round(alive / (COMPARTMENTS * PENS))} je Bucht. ` : ''}Antippen zeigt Notizen, Punkt = Notiz (14 Tage).</p>
      <h3>{sel ? "Notizen" : "Protokoll"} {sel ? `· ${spotText({ compartment: sel.compartment, pen: sel.pen })}` : ''} {sel && <button className="link small" onClick={() => setSel(null)}>alle zeigen</button>}</h3>
      <NoteLog ctx={ctx} stable={stable} notes={shown} withFeed={!sel} empty={`Keine Notizen${sel ? ' für diese Stelle' : ''}.`}
        where={(j) => (j.compartment ? spotText(j) : 'ganzer Stall')} onEdit={setEditing} />
      {children && <h3>Bestand</h3>}
      {children}
      {footer}
      {editing && <JournalForm ctx={ctx} stable={editing.stable} entry={editing} onClose={() => setEditing(null)} />}
    </section>
  )
}

/** Tenne: 4 Buchten (2 × 2 wie in den Ställen), Notizen je Bucht. */
export function TenneNotes({ ctx, alive, onAddNote, children, actions, footer }: { ctx: Ctx; alive: number; onAddNote: (s: Stable, spot: Spot) => void; children?: ReactNode; actions?: ReactNode; footer?: ReactNode }) {
  const { data, api, reload } = ctx
  const [pen, setPen] = useState<number | null>(null)
  const [editing, setEditing] = useState<JournalEntry | null>(null)
  const notes = [...data.journal].filter((j) => j.stable === 'tenne')
    .sort((a, b) => b.entry_date.localeCompare(a.entry_date) || (b.created_at ?? '').localeCompare(a.created_at ?? ''))
  const recent = (p: number) => notes.filter((j) => j.pen === p && Date.now() - new Date(j.entry_date).getTime() < 14 * 86_400_000).length
  const shown = notes.filter((j) => !pen || j.pen === pen)
  const base = Math.floor(alive / TENNE_PENS), extra = alive % TENNE_PENS
  // Anordnung wie in den Ställen: oben Bucht 4 | 2, unten 3 | 1
  const cols = 2
  const order = [4, 2, 3, 1]
  const penW = 225, penH = 70, gap = 10
  const W = 20 + cols * penW + (cols - 1) * gap
  const H = Math.ceil(TENNE_PENS / cols) * (penH + gap) + 10
  return (
    <section className="card stable-map">
      <div className="page-head small-head">
        <h2 style={{ margin: 0 }}>Tenne <span className="muted small">(Restferkel)</span></h2>
        <button className="primary" onClick={() => onAddNote('tenne', pen ? { compartment: 0, pen } : null)}>+ Notiz{pen ? ` (Bucht ${pen})` : ''}</button>
      </div>
      {actions}
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Schema Tenne" className="tenne-svg">
        {Array.from({ length: TENNE_PENS }, (_, i) => {
          const p = order[i], x = 10 + (i % cols) * (penW + gap), y = 10 + Math.floor(i / cols) * (penH + gap), sel = pen === p
          const n = base + (p - 1 < extra ? 1 : 0)
          return (
            <g key={p} className="sm-pen-g" onClick={() => setPen(sel ? null : p)}>
              <rect x={x} y={y} width={penW} height={penH} rx="8" className={`sm-pen ${sel ? 'sel' : ''} ${n ? 'occ' : ''}`} />
              <text x={x + 12} y={y + 20} className="sm-pen-t">Bucht {p}</text>
              <text x={x + penW / 2} y={y + 56} className="sm-pen-n">{n || '–'}</text>
              {recent(p) > 0 && <circle cx={x + penW - 16} cy={y + 18} r="8" className="sm-dot" />}
            </g>
          )
        })}
      </svg>
      <p className="hint">{alive ? `${alive} Restferkel, gleichmäßig verteilt. ` : 'Zurzeit leer. '}Bucht antippen: Notizen dazu anzeigen.</p>
      <h3>{pen ? "Notizen" : "Protokoll"} {pen ? `· Bucht ${pen}` : ''} {pen && <button className="link small" onClick={() => setPen(null)}>alle zeigen</button>}</h3>
      <NoteLog ctx={ctx} stable="tenne" notes={shown} withFeed={!pen} empty={`Keine Notizen${pen ? ' für diese Bucht' : ''}.`}
        where={(j) => (j.pen ? `Bucht ${j.pen}` : 'ganze Tenne')} onEdit={setEditing} />
      {children && <h3>Bestand</h3>}
      {children}
      {footer}
      {editing && <JournalForm ctx={ctx} stable={editing.stable} entry={editing} onClose={() => setEditing(null)} />}
    </section>
  )
}


type LogItem = { key: string; at: string; note?: JournalEntry; mix?: Mix }
const FEED_KG = (m: Mix, st: Stable) => (st === 'alt' ? m.feed_alt_kg : st === 'neu' ? m.feed_neu_kg : m.feed_tenne_kg) ?? 0

/** Protokoll eines Stalls: Notizen und Fütterungen (geförderte Mischungen) nach Zeit, filterbar */
export function NoteLog({ ctx, stable, notes, withFeed, empty, where, onEdit, limit = 5, compact = false, onMore }: {
  ctx: Ctx; stable: Stable; notes: JournalEntry[]; withFeed: boolean; empty: string; where: (j: JournalEntry) => string; onEdit?: (j: JournalEntry) => void
  /** Übersicht: weniger Einträge, ohne Bearbeiten, "Alle" springt in den Stall */
  limit?: number; compact?: boolean; onMore?: () => void
}) {
  const { data } = ctx
  const [all, setAll] = useState(false)
  const [filter, setFilter] = useState<'alles' | 'notizen' | 'fuetterung'>('alles')
  const items: LogItem[] = []
  if (filter !== 'fuetterung') for (const j of notes) items.push({ key: 'n' + j.id, at: `${j.entry_date}T${(j.created_at ?? '').slice(11, 19) || '12:00:00'}`, note: j })
  if (withFeed && filter !== 'notizen') for (const m of data.mixes) if (FEED_KG(m, stable) > 0) items.push({ key: 'm' + m.id, at: m.conveyed_at ?? m.mixed_at, mix: m })
  items.sort((a, b) => b.at.localeCompare(a.at))
  const list = all ? items : items.slice(0, limit)
  const siloName = (id: string) => data.silos.find((s) => s.id === id)?.name ?? '?'
  const batchStart = (id: string) => data.batches.find((b) => b.id === id)?.start_date ?? null
  return (
    <>
      {withFeed && <div className="segmented log-filter" role="group" aria-label="Protokoll filtern">
        {([['alles', 'Alles'], ['notizen', 'Notizen'], ['fuetterung', 'Fütterung']] as const).map(([k, t]) =>
          <button key={k} className={filter === k ? 'active' : ''} aria-pressed={filter === k} onClick={() => { setFilter(k); setAll(false) }}>{t}</button>)}
      </div>}
      {items.length === 0 ? <Empty>{filter === 'fuetterung' ? 'Keine Fütterungen.' : empty}</Empty> : (
        <ul className="list">
          {list.map((it) => it.note ? (
            <li key={it.key} className="row journal-row">
              <div>
                <div className="muted small">{fmtDate(it.note.entry_date)} · {where(it.note)}{it.note.category ? ` · ${it.note.category}` : ''} · {it.note.created_by}</div>
                <div className="journal-text">{it.note.text}{it.note.edited_at && <span className="muted small"> (bearbeitet)</span>}</div>
              </div>
              {!compact && onEdit && <NoteActions ctx={ctx} entry={it.note} onEdit={onEdit} />}
            </li>
          ) : (
            <li key={it.key} className="row journal-row log-feed">
              <div>
                <div className="muted small">{fmtDate(it.at, true)} · Fütterung · {it.mix!.created_by}</div>
                <div className="journal-text"><strong>{kgText(FEED_KG(it.mix!, stable))}</strong> {stable === 'tenne' ? 'in die Tenne' : 'in den Stall'} gefördert</div>
                {compact ? <div className="muted small">{it.mix!.components.map((c) => `${siloName(c.silo_id)} ${kgText(c.kg)}`).join(' + ')}</div>
                  : <div className="muted small log-mix"><MixRow mix={it.mix!} siloName={siloName} batchStart={batchStart} /></div>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {items.length > limit && (onMore ? <button className="link small" onClick={onMore}>Alle {items.length} im Stall anzeigen</button>
        : <button className="link small" onClick={() => setAll(!all)}>{all ? 'Weniger anzeigen' : `Alle ${items.length} anzeigen`}</button>)}
    </>
  )
}
