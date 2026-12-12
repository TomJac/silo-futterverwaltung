import { useState } from 'react'
import type { Ctx } from '../App'
import { TASK_AREAS, type Task } from '../types'
import { ConfirmButton, Empty, Sheet, fmtDate } from './ui'

const PRIO: { id: Task['priority']; title: string }[] = [
  { id: 'hoch', title: 'Dringend' },
  { id: 'normal', title: 'Normal' },
  { id: 'niedrig', title: 'Später' },
]
const prioRank = { hoch: 0, normal: 1, niedrig: 2 }
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }

export function openTasks(tasks: Task[]) {
  return tasks.filter((t) => !t.done).sort((a, b) =>
    prioRank[a.priority] - prioRank[b.priority] || (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999') || a.title.localeCompare(b.title))
}

export default function Tasks({ ctx }: { ctx: Ctx }) {
  const { data, api, reload } = ctx
  const [edit, setEdit] = useState<Task | 'new' | null>(null)
  const [area, setArea] = useState<string | null>(null)
  const [showDone, setShowDone] = useState(false)
  const open = openTasks(data.tasks).filter((t) => !area || t.area === area)
  const done = data.tasks.filter((t) => t.done && (!area || t.area === area)).sort((a, b) => (b.done_at ?? '').localeCompare(a.done_at ?? ''))
  const areas = TASK_AREAS.filter((a) => data.tasks.some((t) => t.area === a))
  const toggle = async (t: Task) => {
    await api.saveTask({ ...t, done: !t.done, done_by: t.done ? null : api.userName, done_at: t.done ? null : new Date().toISOString() })
    reload()
  }
  return (
    <>
      <div className="page-head">
        <h1>Aufgaben</h1>
        <button className="primary" onClick={() => setEdit('new')}>+ Aufgabe</button>
      </div>
      {areas.length > 1 && (
        <div className="quick" style={{ marginBottom: '.8rem' }}>
          <button className={`chip ${!area ? 'active' : ''}`} onClick={() => setArea(null)}>Alle</button>
          {areas.map((a) => <button key={a} className={`chip ${area === a ? 'active' : ''}`} onClick={() => setArea(area === a ? null : a)}>{a}</button>)}
        </div>
      )}
      <section className="card">
        <h2>Offen <span className="muted small">({open.length})</span></h2>
        {open.length === 0 ? <Empty>Keine offenen Aufgaben.</Empty> : (
          <ul className="list tasks">{open.map((t) => <TaskRow key={t.id} t={t} onToggle={() => toggle(t)} onEdit={() => setEdit(t)} />)}</ul>
        )}
      </section>
      {done.length > 0 && (
        <section className="card">
          <button className="link" onClick={() => setShowDone(!showDone)}>{showDone ? '▾' : '▸'} Erledigt ({done.length})</button>
          {showDone && <ul className="list tasks">{done.map((t) => <TaskRow key={t.id} t={t} onToggle={() => toggle(t)} onEdit={() => setEdit(t)} />)}</ul>}
        </section>
      )}
      {edit && <TaskForm ctx={ctx} task={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
    </>
  )
}

function TaskRow({ t, onToggle, onEdit }: { t: Task; onToggle: () => void; onEdit: () => void }) {
  const overdue = !t.done && t.due_date && t.due_date < today()
  return (
    <li className={`row task ${t.done ? 'done' : ''}`}>
      <button className={`check ${t.done ? 'on' : ''}`} aria-label={t.done ? 'Wieder öffnen' : 'Erledigt'} onClick={onToggle}>{t.done ? '✓' : ''}</button>
      <div className="task-body" onClick={onEdit} role="button" tabIndex={0}>
        <div className="row-title">{t.priority === 'hoch' && !t.done && <span className="badge prio">Dringend</span>} {t.title}</div>
        <div className="muted small">
          {[t.area, t.assignee && `für ${t.assignee}`,
            t.due_date && !t.done && <span key="d" className={overdue ? 'warn-text' : ''}>{overdue ? 'überfällig seit' : 'bis'} {fmtDate(t.due_date)}</span>,
            t.done && t.done_by && `erledigt von ${t.done_by}${t.done_at ? ` am ${fmtDate(t.done_at)}` : ''}`,
          ].filter(Boolean).reduce<React.ReactNode[]>((acc, x, i) => (i ? [...acc, ' · ', x] : [x]), [])}
        </div>
        {t.details && <div className="small task-details">{t.details}</div>}
      </div>
    </li>
  )
}

function TaskForm({ ctx, task, onClose }: { ctx: Ctx; task: Task | null; onClose: () => void }) {
  const { api, reload, data } = ctx
  const [title, setTitle] = useState(task?.title ?? '')
  const [details, setDetails] = useState(task?.details ?? '')
  const [area, setArea] = useState<string | null>(task?.area ?? null)
  const [priority, setPriority] = useState<Task['priority']>(task?.priority ?? 'normal')
  const [due, setDue] = useState(task?.due_date ?? '')
  const [assignee, setAssignee] = useState(task?.assignee ?? '')
  const people = [...new Set([api.userName, ...data.tasks.flatMap((t) => [t.assignee, t.created_by])].filter((x): x is string => !!x))]
  const save = async () => {
    await api.saveTask({
      ...(task ?? { done: false, done_by: null, done_at: null, created_by: api.userName }),
      title: title.trim(), details: details.trim() || null, area, priority, due_date: due || null, assignee: assignee.trim() || null,
    })
    await reload(); onClose()
  }
  return (
    <Sheet title={task ? 'Aufgabe bearbeiten' : 'Neue Aufgabe'} onClose={onClose} footer={
      <div className="actions" style={{ width: '100%' }}>
        {task && <ConfirmButton label="Löschen" onConfirm={async () => { await api.deleteTask(task.id); await reload(); onClose() }} />}
        <button className="primary wide" disabled={!title.trim()} onClick={save}>Speichern</button>
      </div>}>
      <label>Was ist zu tun?<input value={title} autoFocus onChange={(e) => setTitle(e.target.value)} placeholder="z. B. Tränke Bucht 3 reparieren" /></label>
      <div className="form-row"><span>Bereich</span></div>
      <div className="quick">{TASK_AREAS.map((a) => <button key={a} className={`chip ${area === a ? 'active' : ''}`} onClick={() => setArea(area === a ? null : a)}>{a}</button>)}</div>
      <div className="form-row">
        <span>Priorität</span>
        <div className="segmented">{PRIO.map((p) => <button key={p.id} className={priority === p.id ? 'active' : ''} onClick={() => setPriority(p.id)}>{p.title}</button>)}</div>
      </div>
      <label>Fällig bis <span className="muted small">(optional)</span><input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
      <label>Zuständig <span className="muted small">(optional)</span><input value={assignee} list="task-people" onChange={(e) => setAssignee(e.target.value)} />
        <datalist id="task-people">{people.map((p) => <option key={p} value={p} />)}</datalist>
      </label>
      <label>Details <span className="muted small">(optional)</span><textarea rows={3} value={details} onChange={(e) => setDetails(e.target.value)} /></label>
    </Sheet>
  )
}
