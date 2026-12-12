import { COMPARTMENTS, PENS, TENNE_PENS, type Stable } from '../types'

/** Ort eines Verlusts */
export interface LossSpot { compartment: number | null; pen: number | null; sick_bay: boolean }
export const emptySpot = (): LossSpot => ({ compartment: null, pen: null, sick_bay: false })

/** Pflichtangabe: Tenne braucht eine Bucht, Ställe ein Abteil und Bucht oder Krankenbucht */
export const spotValid = (stable: Stable, s: LossSpot) =>
  stable === 'tenne' ? !!s.pen : !!s.compartment && (s.sick_bay || !!s.pen)

export function spotLabel(s: { compartment?: number | null; pen?: number | null; sick_bay?: boolean | null }) {
  const parts: string[] = []
  if (s.compartment) parts.push(`Abteil ${s.compartment}`)
  if (s.sick_bay) parts.push('Krankenbucht')
  else if (s.pen) parts.push(`Bucht ${s.pen}`)
  return parts.join(' · ')
}

/** Auswahl Abteil + Bucht/Krankenbucht (Tenne: nur Bucht) */
export function LossSpotPicker({ stable, value, onChange }: { stable: Stable; value: LossSpot; onChange: (s: LossSpot) => void }) {
  if (stable === 'tenne') {
    return (
      <div className="form-row">
        <span>Bucht</span>
        <div className="segmented">
          {Array.from({ length: TENNE_PENS }, (_, i) => <button key={i} className={value.pen === i + 1 ? 'active' : ''} onClick={() => onChange({ compartment: null, pen: i + 1, sick_bay: false })}>{i + 1}</button>)}
        </div>
      </div>
    )
  }
  return (
    <>
      <div className="form-row">
        <span>Abteil</span>
        <div className="segmented">
          {Array.from({ length: COMPARTMENTS }, (_, i) => <button key={i} className={value.compartment === i + 1 ? 'active' : ''} onClick={() => onChange({ ...value, compartment: i + 1 })}>{i + 1}</button>)}
        </div>
      </div>
      <div className="form-row">
        <span>Bucht</span>
        <div className="segmented spot-pens">
          {Array.from({ length: PENS }, (_, i) => <button key={i} className={!value.sick_bay && value.pen === i + 1 ? 'active' : ''} onClick={() => onChange({ ...value, pen: i + 1, sick_bay: false })}>{i + 1}</button>)}
          <button className={value.sick_bay ? 'active' : ''} onClick={() => onChange({ ...value, pen: null, sick_bay: true })}>Krankenbucht</button>
        </div>
      </div>
    </>
  )
}
