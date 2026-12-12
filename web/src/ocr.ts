// Lieferschein-Erkennung im Browser mit Tesseract (deutsch). Das Sprachpaket (~10 MB)
// wird beim ersten Scan einmalig geladen und danach vom Browser zwischengespeichert.

export interface ScanResult {
  amountKg?: number
  date?: string // yyyy-mm-dd
  feedType?: string
  noteNumber?: string
  supplier?: string
  rawText: string
}

export async function recognize(image: Blob, onProgress?: (p: number) => void): Promise<ScanResult> {
  const { createWorker } = await import('tesseract.js')
  const worker = await createWorker('deu', 1, {
    logger: (m: { status: string; progress: number }) => { if (m.status === 'recognizing text') onProgress?.(m.progress) },
  })
  try {
    const { data } = await worker.recognize(image)
    return parseDeliveryNote(data.text)
  } finally {
    await worker.terminate()
  }
}

export function parseDeliveryNote(text: string): ScanResult {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean)
  const r: ScanResult = { rawText: text }

  // Menge: "Netto 12.340 kg", "Menge 12,34 t", "12 340 kg". Größter Wert = meist Gesamt-/Nettogewicht.
  // Steht eine Netto-Angabe da, hat sie Vorrang (Brutto enthält das Fahrzeuggewicht).
  const amountsIn = (s: string) => {
    const out: number[] = []
    for (const m of s.matchAll(/(\d{1,3}(?:[.\s]\d{3})+(?:,\d+)?|\d+(?:,\d+)?)\s*(kg|t|to)\b/gi)) {
      const v = Number(m[1].replace(/[.\s]/g, '').replace(',', '.'))
      if (Number.isFinite(v)) out.push(m[2].toLowerCase() === 'kg' ? v : v * 1000)
    }
    return out
  }
  const netto = lines.filter((l) => /netto/i.test(l)).flatMap(amountsIn)
  const amounts = netto.length ? netto : amountsIn(lines.filter((l) => !/brutto|tara/i.test(l)).join('\n'))
  if (amounts.length) r.amountKg = Math.max(...amounts)

  // Datum: 12.12.2026 oder 12.12.26
  const dm = text.match(/\b(\d{1,2})\.(\d{1,2})\.(\d{2,4})\b/)
  if (dm) {
    let y = Number(dm[3]); if (y < 100) y += 2000
    const mo = Number(dm[2]), d = Number(dm[1])
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) r.date = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  }

  // Lieferscheinnummer
  const nl = lines.find((l) => /(lieferschein|ls)[\s.-]*(nr|nummer|no)/i.test(l))
  const nm = nl?.match(/\d[\d\-/]{3,}/)
  if (nm) r.noteNumber = nm[0]

  // Futtersorte: Zeile mit typischen Begriffen
  const words = ['futter', 'mast', 'ferkel', 'sauen', 'mehl', 'pellet', 'korn', 'mineral', 'aufzucht', 'vormast', 'endmast', 'mischung']
  r.feedType = lines.find((l) => l.length < 60 && words.some((w) => l.toLowerCase().includes(w)))

  // Lieferant: erste Kopfzeile mit Buchstaben
  r.supplier = lines.find((l) => l.length > 3 && /[a-zäöü]{3}/i.test(l))
  return r
}

/** Foto verkleinern (max. 1600 px) und als JPEG speichern, damit Upload und Speicher klein bleiben. */
export async function compressImage(file: Blob, maxSize = 1600): Promise<Blob> {
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, maxSize / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * scale)
  canvas.height = Math.round(bmp.height * scale)
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  return new Promise((res) => canvas.toBlob((b) => res(b!), 'image/jpeg', 0.75))
}
