import { useState } from 'react'
import type { Ctx } from '../App'
import Plant from './Plant'
import Mixes from './Mixes'
import Deliveries from './Deliveries'

/** Futter: Schema der Anlage, Mischprotokoll und Lieferungen auf einer Seite. */
export default function Feed({ ctx }: { ctx: Ctx }) {
  const [view, setView] = useState<'mixes' | 'deliveries'>(ctx.action === 'new-delivery' ? 'deliveries' : 'mixes')
  const go = (v: 'mixes' | 'deliveries', action: 'new-mix' | 'new-delivery') => { setView(v); ctx.go('feed', action) }
  return (
    <>
      <div className="page-head">
        <h1>Futter</h1>
        <div className="actions">
          <button onClick={() => go('deliveries', 'new-delivery')}>+ Lieferung</button>
          <button className="primary" onClick={() => go('mixes', 'new-mix')}>+ Mischung</button>
        </div>
      </div>
      <Plant ctx={ctx} />
      <div className="segmented feed-switch">
        <button className={view === 'mixes' ? 'active' : ''} onClick={() => setView('mixes')}>Mischungen</button>
        <button className={view === 'deliveries' ? 'active' : ''} onClick={() => setView('deliveries')}>Lieferungen</button>
      </div>
      {view === 'mixes' ? <Mixes ctx={ctx} /> : <Deliveries ctx={ctx} />}
    </>
  )
}
