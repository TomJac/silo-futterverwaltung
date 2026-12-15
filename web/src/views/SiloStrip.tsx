/** Siloanlage am Handy: fünf Behälter nebeneinander mit Füllstand. Das große Schema ist dort zu klein zum Lesen. */
export interface StripItem { id: string; label: string; ratio: number; value: string; warn: boolean; onClick: () => void }

const SHAPE = 'M4 5H56V58L36 82V88H24V82L4 58Z'

export default function SiloStrip({ items }: { items: StripItem[] }) {
  return (
    <div className="silo-strip">
      {items.map((s) => (
        <button key={s.id} onClick={s.onClick}>
          <svg viewBox="0 0 60 92" aria-hidden>
            <clipPath id={`strip-${s.id}`}><path d={SHAPE} /></clipPath>
            <path className="body" d={SHAPE} />
            <rect className={'lvl' + (s.warn ? ' warn' : '')} clipPath={`url(#strip-${s.id})`} x={0} width={60} y={88 - 83 * s.ratio} height={83 * s.ratio} />
            <path className="shell" d={SHAPE} />
          </svg>
          <b>{s.value}</b>{s.label}
        </button>
      ))}
    </div>
  )
}
