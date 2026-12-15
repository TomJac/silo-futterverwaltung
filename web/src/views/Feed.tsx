import { useEffect, useState } from 'react'
import { isDeliveryAction, type Ctx } from '../App'
import Plant from './Plant'
import Mixes from './Mixes'
import Deliveries from './Deliveries'
import { WithdrawalLog } from './Withdrawals'

/** Futter: Schema der Anlage, Mischprotokoll und Lieferungen auf einer Seite. */
export default function Feed({ ctx }: { ctx: Ctx }) {
  const [view, setView] = useState<string>(isDeliveryAction(ctx.action) ? 'deliveries' : 'mixes')
  useEffect(() => { if (isDeliveryAction(ctx.action)) setView('deliveries'); else if (ctx.action === 'new-mix') setView('mixes') }, [ctx.action])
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
        {ctx.data.silos.map((s) => <button key={s.id} className={view === s.id ? 'active' : ''} onClick={() => setView(s.id)}>Entnahme {s.name.replace(/silo$/i, '')}</button>)}
      </div>
      {view === 'mixes' && <Mixes ctx={ctx} />}
      {view === 'deliveries' && <Deliveries ctx={ctx} />}
      {ctx.data.silos.some((s) => s.id === view) && <WithdrawalLog key={view} ctx={ctx} siloId={view} />}
    </>
  )
}
