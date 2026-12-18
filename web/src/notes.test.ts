import { describe, expect, it } from 'vitest'
import { noteAt, noteSpots, noteSpotsText } from './types'

describe('Notiz-Stellen', () => {
  const multi = { compartment: 1, pen: 2, spots: [{ compartment: 1, pen: 2 }, { compartment: 1, pen: 3 }, { compartment: 4, pen: null }] }
  it('Text fasst Buchten je Abteil zusammen', () => expect(noteSpotsText(multi)).toBe('Abteil 1 · Bucht 2, 3 / Abteil 4'))
  it('alte Einzelstelle bleibt lesbar', () => {
    expect(noteSpots({ compartment: 2, pen: null })).toEqual([{ compartment: 2, pen: null }])
    expect(noteSpotsText({ compartment: null, pen: 3 })).toBe('Bucht 3')
    expect(noteSpotsText({})).toBe('')
  })
  it('Filter trifft jede gewählte Stelle', () => {
    expect(noteAt(multi, 1, 3)).toBe(true)
    expect(noteAt(multi, 4)).toBe(true)
    expect(noteAt(multi, 4, 1)).toBe(false)
    expect(noteAt(multi, 2)).toBe(false)
  })
})
