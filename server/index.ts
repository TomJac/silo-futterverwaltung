/**
 * Lokaler Server für das Stallbuch (Docker neben Home Assistant).
 * - liefert die Web-App aus (web/dist)
 * - speichert alle Daten als JSON-Datei in DATA_DIR (Standard /data), Lieferschein-Fotos in DATA_DIR/scans
 * - meldet Änderungen per Server-Sent-Events an alle offenen Geräte
 * - legt täglich eine Sicherung an (DATA_DIR/backups, die letzten 30 werden behalten)
 * Keine Abhängigkeiten außer Node.js.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, readdirSync, unlinkSync, createReadStream, statSync } from 'node:fs'
import { join, extname, normalize as normPath } from 'node:path'
import type { FarmData } from '../web/src/types'
import { OPS, isOp, normalize } from '../web/src/data/ops'
import { RVV_URL, VEZG_URL, parseRvv, parseVezg } from '../web/src/vezg'

const PORT = Number(process.env.PORT ?? 8099)
const DATA_DIR = process.env.DATA_DIR ?? '/data'
const WEB_DIR = process.env.WEB_DIR ?? join(process.cwd(), 'web')
const DATA_FILE = join(DATA_DIR, 'silo.json')
const SCAN_DIR = join(DATA_DIR, 'scans')
const BACKUP_DIR = join(DATA_DIR, 'backups')
const MAX_BODY = 15 * 1024 * 1024

for (const d of [DATA_DIR, SCAN_DIR, BACKUP_DIR]) mkdirSync(d, { recursive: true })

let data: FarmData & { appliedOps?: string[] } = normalize(existsSync(DATA_FILE) ? JSON.parse(readFileSync(DATA_FILE, 'utf8')) : {}, randomUUID)
function persist() {
  const tmp = DATA_FILE + '.tmp'
  writeFileSync(tmp, JSON.stringify(data))
  renameSync(tmp, DATA_FILE) // atomar: nie eine halb geschriebene Datei
}
const applied = new Set<string>((data as FarmData & { appliedOps?: string[] }).appliedOps ?? [])
persist()

function backup() {
  const day = new Date().toISOString().slice(0, 10)
  const file = join(BACKUP_DIR, `silo-${day}.json`)
  if (!existsSync(file)) writeFileSync(file, JSON.stringify(data))
  const all = readdirSync(BACKUP_DIR).filter((f) => f.startsWith('silo-')).sort()
  for (const f of all.slice(0, Math.max(0, all.length - 30))) unlinkSync(join(BACKUP_DIR, f))
  // Sicherungen vor einer Wiederherstellung: die letzten 10 behalten
  const safety = readdirSync(BACKUP_DIR).filter((f) => f.startsWith('vor-')).sort()
  for (const f of safety.slice(0, Math.max(0, safety.length - 10))) unlinkSync(join(BACKUP_DIR, f))
}
backup()
setInterval(backup, 60 * 60 * 1000)

const clients = new Set<ServerResponse>()
function broadcast() {
  for (const c of clients) c.write(`event: change\ndata: ${Date.now()}\n\n`)
}
setInterval(() => { for (const c of clients) c.write(': ping\n\n') }, 25_000)

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.txt': 'text/plain',
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = []; let size = 0
    req.on('data', (c: Buffer) => { size += c.length; if (size > MAX_BODY) { reject(new Error('zu groß')); req.destroy() } else parts.push(c) })
    req.on('end', () => resolve(Buffer.concat(parts)))
    req.on('error', reject)
  })
}
const send = (res: ServerResponse, code: number, body: unknown, type = 'application/json') => {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' })
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body))
}

function serveFile(res: ServerResponse, file: string, cache: boolean) {
  const type = MIME[extname(file).toLowerCase()] ?? 'application/octet-stream'
  res.writeHead(200, { 'content-type': type, 'cache-control': cache ? 'public, max-age=31536000, immutable' : 'no-cache', 'content-length': statSync(file).size })
  createReadStream(file).pipe(res)
}

const server = createServer(async (req, res) => {
  try {
    // Pfad ohne Präfix: funktioniert auch hinter einem Reverse-Proxy mit Unterpfad
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)
    const api = path.lastIndexOf('/api/')
    if (api >= 0) {
      const route = path.slice(api + 5)
      if (route === 'health') return send(res, 200, { app: 'silo', ok: true })
      if (route === 'data' && req.method === 'GET') { const { appliedOps: _a, ...rest } = data; void _a; return send(res, 200, rest) }
      if (route === 'events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' })
        res.write(': ok\n\n'); clients.add(res)
        req.on('close', () => clients.delete(res))
        return
      }
      if (route === 'op' && req.method === 'POST') {
        const { op, args, ids, opId } = JSON.parse((await readBody(req)).toString('utf8'))
        if (typeof op !== 'string' || !isOp(op) || !Array.isArray(args)) return send(res, 400, { error: 'unbekannte Aktion' })
        // Jede Aktion nur einmal übernehmen (Geräte reichen offline Erfasstes nach und wiederholen bei Abbruch)
        if (opId && applied.has(opId)) return send(res, 200, { ok: true, duplicate: true })
        const given: string[] = Array.isArray(ids) ? ids.filter((x: unknown) => typeof x === 'string') : []
        OPS[op](data, args, () => given.shift() ?? randomUUID())
        if (opId) { applied.add(opId); data.appliedOps = [...applied].slice(-2000) }
        persist(); broadcast()
        return send(res, 200, { ok: true })
      }
      if (route === 'scan' && req.method === 'POST') {
        const buf = await readBody(req)
        const ext = (req.headers['content-type'] ?? '').includes('png') ? '.png' : (req.headers['content-type'] ?? '').includes('webp') ? '.webp' : '.jpg'
        const name = randomUUID() + ext
        writeFileSync(join(SCAN_DIR, name), buf)
        return send(res, 200, { path: name })
      }
      if (route.startsWith('scan/') && req.method === 'GET') {
        const name = route.slice(5)
        if (!/^[\w-]+\.(jpg|png|webp)$/.test(name) || !existsSync(join(SCAN_DIR, name))) return send(res, 404, { error: 'nicht gefunden' })
        return serveFile(res, join(SCAN_DIR, name), true)
      }
      // Sicherungen: auflisten, einzeln herunterladen, wiederherstellen (aus Server-Sicherung oder hochgeladener Datei)
      if (route === 'backups' && req.method === 'GET') {
        const list = readdirSync(BACKUP_DIR).filter((f) => /^[\w.-]+\.json$/.test(f)).map((f) => {
          const st = statSync(join(BACKUP_DIR, f))
          return { name: f, size: st.size, at: st.mtime.toISOString(), safety: f.startsWith('vor-') }
        }).sort((a, b) => (b.name.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? b.at).localeCompare(a.name.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? a.at))
        return send(res, 200, list)
      }
      if (route.startsWith('backups/') && req.method === 'GET') {
        const name = route.slice(8)
        if (!/^[\w.-]+\.json$/.test(name) || !existsSync(join(BACKUP_DIR, name))) return send(res, 404, { error: 'nicht gefunden' })
        res.writeHead(200, { 'content-type': 'application/json', 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'no-store' })
        return createReadStream(join(BACKUP_DIR, name)).pipe(res)
      }
      if (route === 'restore' && req.method === 'POST') {
        const body = JSON.parse((await readBody(req)).toString('utf8'))
        let next: unknown = body?.data
        if (typeof body?.backup === 'string') {
          if (!/^[\w.-]+\.json$/.test(body.backup) || !existsSync(join(BACKUP_DIR, body.backup))) return send(res, 404, { error: 'Sicherung nicht gefunden' })
          next = JSON.parse(readFileSync(join(BACKUP_DIR, body.backup), 'utf8'))
        }
        const ok = next && typeof next === 'object' && Array.isArray((next as FarmData).silos) && Array.isArray((next as FarmData).batches) && Array.isArray((next as FarmData).events)
        if (!ok) return send(res, 400, { error: 'Das ist keine Sicherung dieser App.' })
        // Vorher den aktuellen Stand sichern, damit sich die Wiederherstellung rückgängig machen lässt
        writeFileSync(join(BACKUP_DIR, `vor-wiederherstellung-${new Date().toISOString().replace(/[:.]/g, '-')}.json`), JSON.stringify(data))
        const keep = data.appliedOps
        data = normalize(next as FarmData, randomUUID)
        data.appliedOps = keep
        persist(); broadcast()
        return send(res, 200, { ok: true })
      }
      if (route === 'backup' && req.method === 'GET') {
        res.writeHead(200, { 'content-type': 'application/json', 'content-disposition': `attachment; filename="silo-${new Date().toISOString().slice(0, 10)}.json"` })
        return res.end(JSON.stringify(data))
      }
      return send(res, 404, { error: 'nicht gefunden' })
    }
    // Statische Dateien der App; unbekannte Pfade → index.html
    const rel = normPath(path).replace(/^(\.\.[/\\])+/, '')
    const assetIdx = rel.lastIndexOf('/assets/')
    const candidates = [join(WEB_DIR, rel), assetIdx >= 0 ? join(WEB_DIR, rel.slice(assetIdx)) : '', join(WEB_DIR, '/' + rel.split('/').pop())]
    for (const f of candidates) {
      if (f && f.startsWith(WEB_DIR) && existsSync(f) && statSync(f).isFile()) return serveFile(res, f, f.includes('/assets/'))
    }
    return serveFile(res, join(WEB_DIR, 'index.html'), false)
  } catch (e) {
    console.error(e)
    if (!res.headersSent) send(res, 500, { error: String((e as Error).message ?? e) })
    else res.end()
  }
})

// VEZG-Ferkelpreis: beim Start und dann alle 6 Stunden von der öffentlichen Preisseite ablesen (abschalten mit VEZG=off)
async function fetchVezg() {
  try {
    const res = await fetch(process.env.VEZG_URL ?? VEZG_URL, { headers: { 'user-agent': 'Stallbuch (Betriebs-App)' }, signal: AbortSignal.timeout(20_000) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const p = parseVezg(await res.text())
    if (!p) throw new Error('Preis nicht gefunden (Seite geändert?)')
    const before = JSON.stringify(data.pigPrices)
    OPS.savePigPrice(data, [{ week_from: p.week_from, price_eur: p.price_eur, source: 'vezg' }], randomUUID)
    if (p.prev_eur != null) {
      const d = new Date(`${p.week_from}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 7)
      const prevWeek = d.toISOString().slice(0, 10)
      if (!data.pigPrices.some((x) => x.week_from === prevWeek && (x.kind ?? 'kg25') === 'kg25')) OPS.savePigPrice(data, [{ week_from: prevWeek, price_eur: p.prev_eur, source: 'vezg' }], randomUUID)
    }
    if (JSON.stringify(data.pigPrices) !== before) { persist(); broadcast(); console.log(`VEZG-Ferkelpreis ${p.price_eur} € (Woche ab ${p.week_from})`) }
  } catch (e) { console.warn('VEZG-Ferkelpreis nicht abrufbar:', (e as Error).message) }
}
// 8-kg-Basispreis (VEZG Babyferkel) aus der RVV-Preistabelle; dort steht auch der 25-kg-Preis als Ersatz
async function fetchRvv() {
  try {
    const res = await fetch(process.env.RVV_URL ?? RVV_URL, { headers: { 'user-agent': 'Stallbuch (Betriebs-App)' }, signal: AbortSignal.timeout(20_000) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const rows = parseRvv(await res.text(), 4)
    if (!rows.length) throw new Error('Tabelle nicht gefunden (Seite geändert?)')
    const before = JSON.stringify(data.pigPrices)
    for (const r of rows) {
      if (r.kg8 != null) OPS.savePigPrice(data, [{ week_from: r.week_from, price_eur: r.kg8, kind: 'kg8', source: 'rvv' }], randomUUID)
      if (r.kg25 != null && !data.pigPrices.some((x) => x.week_from === r.week_from && (x.kind ?? 'kg25') === 'kg25'))
        OPS.savePigPrice(data, [{ week_from: r.week_from, price_eur: r.kg25, kind: 'kg25', source: 'rvv' }], randomUUID)
    }
    if (JSON.stringify(data.pigPrices) !== before) { persist(); broadcast(); console.log(`RVV-Ferkelpreise: 8 kg ${rows[0].kg8} € (Woche ab ${rows[0].week_from})`) }
  } catch (e) { console.warn('RVV-Preistabelle nicht abrufbar:', (e as Error).message) }
}
if (process.env.VEZG !== 'off') {
  fetchVezg().then(fetchRvv)
  setInterval(() => { fetchVezg().then(fetchRvv) }, 6 * 60 * 60 * 1000)
}

server.listen(PORT, () => console.log(`Stallbuch läuft auf Port ${PORT}, Daten in ${DATA_DIR}`))
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { persist(); process.exit(0) })
