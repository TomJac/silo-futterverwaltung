// Lieferschein-Erkennung im Browser mit Tesseract (deutsch). Das Sprachpaket (~10 MB)
// wird beim ersten Scan einmalig geladen und danach vom Browser zwischengespeichert.

export interface ScanResult {
  amountKg?: number
  date?: string // yyyy-mm-dd
  feedType?: string
  noteNumber?: string
  supplier?: string
  /** Silo-Nummer laut Lieferschein */
  siloNo?: number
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
  const after = (label: RegExp, value: RegExp, span = 3): RegExpMatchArray | null => {
    // Wert in derselben Zeile wie das Etikett oder in den nächsten Zeilen (Tabellen werden oft zeilenweise erkannt)
    for (let i = 0; i < lines.length; i++) {
      if (!label.test(lines[i])) continue
      for (let k = 0; k <= span && i + k < lines.length; k++) {
        const src = (k === 0 ? lines[i].replace(label, ' ').replace(/^[\s:/.]+/, '') : lines[i + k]).trim()
        const m = src.match(value)
        if (m) return m
      }
    }
    return null
  }

  // Menge: Netto-Gewicht hat Vorrang (Brutto/W1/W2 enthalten das Fahrzeug), sonst größte Mengenangabe.
  const amountsIn = (s: string) => {
    const out: number[] = []
    for (const m of s.matchAll(/(\d{1,3}(?:[.\s]\d{3})+(?:,\d+)?|\d+(?:,\d+)?)\s*(kg|t|to)\b/gi)) {
      const v = Number(m[1].replace(/[.\s]/g, '').replace(',', '.'))
      if (Number.isFinite(v)) out.push(m[2].toLowerCase() === 'kg' ? v : v * 1000)
    }
    return out
  }
  const netto = lines.filter((l) => /netto/i.test(l)).flatMap(amountsIn)
  const amounts = netto.length ? netto : amountsIn(lines.filter((l) => !/brutto|tara|w[äa]gung|\bW[12]\b|bestellmenge/i.test(l)).join('\n'))
  if (amounts.length) r.amountKg = Math.max(...amounts)

  // Datum: bevorzugt nach „Lieferdatum“, sonst erstes Datum (nicht „Haltbar“)
  const toIso = (m: RegExpMatchArray) => {
    let y = Number(m[3]); if (y < 100) y += 2000
    const mo = Number(m[2]), d = Number(m[1])
    return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : undefined
  }
  const DATE = /\b(\d{1,2})\.(\d{1,2})\.(\d{2,4})\b/
  const dm = after(/liefer\s*datum/i, DATE) ?? lines.filter((l) => !/haltbar/i.test(l)).map((l) => l.match(DATE)).find(Boolean) ?? null
  if (dm) r.date = toIso(dm)

  // Lieferscheinnummer: Zahl nach „Lieferschein-Nr.“
  const nm = after(/(lieferschein|ls)[\s.-]*(nr|nummer|no)\.?/i, /\b\d[\d\-/]{4,}\b/)
  if (nm) r.noteNumber = nm[0]

  // Futtersorte: nach „Sorte/Artikel“ (Artikelnummer davor wird entfernt), sonst Zeile mit typischen Begriffen
  const sm = after(/^(sorte\s*\/\s*artikel|sorte|artikel)/i, /^(?:\d{4,}\s+)?(?!brutto|netto|tara|bestell|menge|w[äa]gung)([A-Za-zÄÖÜäöü][\wÄÖÜäöüß.\- ]{2,40})$/i, 2)
  if (sm) r.feedType = sm[1].trim()
  else {
    const words = ['futter', 'mast', 'ferkel', 'sauen', 'mehl', 'pellet', 'gran', 'korn', 'mineral', 'aufzucht', 'start', 'finish', 'lento', 'sprint']
    r.feedType = lines.find((l) => l.length < 40 && words.some((w) => l.toLowerCase().includes(w)))
  }

  // Silo-Nummer auf dem Lieferschein: eigenständiges „Silo 3“ (nicht Hinweise wie „Für Silo 2 max. …“)
  const silo = lines.map((l) => l.match(/^silo\s*(?:nr\.?)?\s*(\d{1,2})$/i)).find(Boolean) ?? after(/^silo$/i, /^(\d{1,2})$/, 1)
  if (silo) r.siloNo = Number(silo[1])

  // Lieferant: erste Zeile mit Rechtsform (GmbH, KG, eG, AG), ohne Adressteil
  const sup = lines.find((l) => /\b(GmbH|KG|eG|AG)\b/.test(l) && !/\d\s*(kg|t)\b/i.test(l) && !/^firma/i.test(l))
  if (sup) r.supplier = sup.split(/\s[·•-]\s|,|\s{2,}/)[0].replace(/^(hausanschrift|amtsgericht)\s*/i, '').trim()
  else r.supplier = lines.find((l) => l.length > 3 && /[a-zäöü]{3}/i.test(l))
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
