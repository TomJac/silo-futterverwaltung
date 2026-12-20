/** Symbole der Navigation als Linienzeichnung (24 × 24, Farbe vom Text) */
const PATHS = {
  overview: 'M4 11 12 4l8 7M6 9.5V20h12V9.5M10 20v-6h4v6',
  feed: 'M6 4h12v9l-4.5 5v3h-3v-3L6 13zM6 9h12',
  barn: 'M3 20V10l3-5 6-2 6 2 3 5v10zM8 20v-7h8v7M8 13l8 7M16 13l-8 7',
  tenne: 'M3 20V9l9-5 9 5v11M3 20h18M7 20v-4h5v4M12 20v-4h5v4M9.500 16v-4h5v4',
  tasks: 'M4 4h16v16H4zM8 12l3 3 5-6',
  journal: 'M6 3h11a2 2 0 0 1 2 2v16H7a2 2 0 0 1-2-2V4a1 1 0 0 1 1-1zM5 17h14M9 8h6M9 12h6',
  batches: 'M4 6h16M4 12h16M4 18h10M18 16v4M16 18h4',
  stats: 'M4 20h16M6 17v-6M12 17V5M18 17V9',
  manure: 'M5 6h14v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1zM5 11h14M9 3h6v3H9z',
  energy: 'M12 3c.5 3.5 5 5.5 5 10.5a5 5 0 0 1-10 0c0-2.5 1.5-4 2.5-5.5.5 2 1.5 3 2.5 3.5C12 9.5 11 6 12 3z',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.500v5M9 14.500v5',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
}
export type IconName = keyof typeof PATHS

export function Icon({ name }: { name: IconName }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name === 'more' ? 3.5 : 2} strokeLinecap="round" strokeLinejoin="round">
      <path d={PATHS[name]} />
    </svg>
  )
}
