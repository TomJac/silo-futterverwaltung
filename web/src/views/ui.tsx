import { useEffect, useState, type ReactNode } from 'react'

export function Sheet({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header><button className="link" onClick={onClose}>Schließen</button><h2>{title}</h2><span /></header>
        <div className="sheet-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  )
}

/** Zahlenfeld, das deutsches Komma akzeptiert. */
export function NumberField({ value, onChange, unit = 'kg', placeholder = '0', label, aria }: {
  value: number | null; onChange: (v: number | null) => void; unit?: string; placeholder?: string; label?: string
  /** Nur Bezeichnung für Screenreader/Tests, ohne sichtbare Beschriftung */
  aria?: string
}) {
  const [text, setText] = useState(value == null ? '' : String(value).replace('.', ','))
  useEffect(() => {
    const parsed = parseNum(text)
    if (parsed !== value) setText(value == null ? '' : String(value).replace('.', ','))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])
  const input = (
    <div className="num">
      <input inputMode="decimal" placeholder={placeholder} value={text} aria-label={label ?? aria}
        onChange={(e) => { setText(e.target.value); onChange(parseNum(e.target.value)) }} />
      {unit && <span className="unit">{unit}</span>}
    </div>
  )
  return label ? <label className="row-label"><span>{label}</span>{input}</label> : input
}

export const parseNum = (s: string): number | null => {
  const t = s.replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

export const fmtDate = (iso: string | Date, withTime = false) => {
  const d = typeof iso === 'string' ? new Date(iso) : iso
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) +
    (withTime ? ' ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '')
}

/** yyyy-mm-ddThh:mm für <input type="datetime-local"> in Ortszeit */
export const localInput = (d: Date = new Date()) => {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
}

export function Empty({ children }: { children: ReactNode }) { return <div className="empty">{children}</div> }

/** Löschen mit zweitem Tippen statt Browser-Dialog (funktioniert überall, auch eingebettet). */
export function ConfirmButton({ label, onConfirm, className = 'danger' }: { label: string; onConfirm: () => void | Promise<void>; className?: string }) {
  const [armed, setArmed] = useState(false)
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 4000); return () => clearTimeout(t) }, [armed])
  return <button className={className} onClick={() => (armed ? onConfirm() : setArmed(true))}>{armed ? 'Nochmal tippen zum Bestätigen' : label}</button>
}

/** Aufklappbare Karte (spart Scrollen) */
export function Fold({ title, children, open = false }: { title: ReactNode; children: ReactNode; open?: boolean }) {
  return (
    <details className="card fold" open={open}>
      <summary><h2>{title}</h2></summary>
      <div className="fold-body">{children}</div>
    </details>
  )
}

/** „Alle anzeigen“ unter gekürzten Listen */
export function MoreButton({ total, shown, all, onToggle }: { total: number; shown: number; all: boolean; onToggle: () => void }) {
  if (total <= shown && !all) return null
  return <button className="link small more-btn" onClick={onToggle}>{all ? 'Weniger zeigen' : `Alle ${total} zeigen`}</button>
}

/** Vermerk, wenn ein Eintrag nachträglich korrigiert wurde */
export function EditedNote({ item }: { item: { edited_at?: string | null; edited_by?: string | null } }) {
  if (!item.edited_at) return null
  return <span className="muted small edited-note"> · bearbeitet{item.edited_by ? ` von ${item.edited_by}` : ''} am {fmtDate(item.edited_at)}</span>
}
