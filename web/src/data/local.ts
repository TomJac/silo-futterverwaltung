import type { Api } from './api'
import type { FarmData } from '../types'
import { OPS, normalize, type OpName } from './ops'
import { uid } from './api'

/**
 * Lokaler Betrieb: Die App spricht mit dem eigenen Server im Hof-Netz
 * (Docker-Container neben Home Assistant). Alle Pfade relativ, damit es auch hinter einem Proxy läuft.
 *
 * Offline: Ist der Server nicht erreichbar, arbeitet das Gerät mit dem zuletzt geladenen Stand weiter.
 * Neue Einträge landen in einer Warteschlange im Gerät und werden der Reihe nach nachgereicht,
 * sobald der Server wieder erreichbar ist. IDs vergibt das Gerät selbst, jede Aktion hat eine eigene
 * Kennung, damit der Server nichts doppelt übernimmt.
 */
const base = new URL('./', location.href)
const url = (p: string) => new URL(p, base).toString()
const CACHE_KEY = 'silo-local-cache'
const QUEUE_KEY = 'silo-local-queue'

interface QueuedOp { opId: string; op: OpName; args: unknown[]; ids: string[]; at: string }

export async function localServerAvailable(): Promise<boolean> {
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 2500)
    const r = await fetch(url('api/health'), { signal: ctl.signal, cache: 'no-store' }); clearTimeout(t)
    if (r.ok && (await r.json()).app === 'silo') return true
  } catch { /* offline */ }
  // Server gerade nicht erreichbar, aber dieses Gerät lief schon lokal: offline weiterarbeiten
  return localStorage.getItem(CACHE_KEY) != null
}

const readQueue = (): QueuedOp[] => JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]')
const writeQueue = (q: QueuedOp[]) => localStorage.setItem(QUEUE_KEY, JSON.stringify(q))

/** Aktion lokal anwenden und die dabei vergebenen IDs merken */
function applyLocal(d: FarmData, op: OpName, args: unknown[], ids?: string[]): string[] {
  const used: string[] = []; const given = ids ? [...ids] : null
  OPS[op](d, args, () => { const id = given?.shift() ?? uid(); used.push(id); return id })
  return used
}

export function createLocalApi(userName: string): Api & { offlineInfo(): { offline: boolean; pending: number } } {
  let offline = false
  let flushing: Promise<void> | null = null
  const listeners = new Set<() => void>()
  const notify = () => listeners.forEach((cb) => cb())

  const send = async (q: QueuedOp) => {
    const r = await fetch(url('api/op'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(q) })
    if (r.status >= 500 || r.status === 0) throw new Error(`Server: ${r.status}`)
    // 4xx: Aktion ist ungültig geworden, nicht endlos wiederholen
  }

  /** Warteschlange der Reihe nach abarbeiten */
  const run = async () => {
    try {
      let q = readQueue()
      while (q.length) {
        const first = q[0]
        await send(first)
        q = readQueue().filter((x) => x.opId !== first.opId); writeQueue(q)
      }
      if (offline) { offline = false; notify() }
    } catch {
      offline = true
    }
  }
  const flush = () => {
    if (!flushing) flushing = run().finally(() => { flushing = null })
    return flushing
  }

  const call = async (op: OpName, ...args: unknown[]) => {
    // Sofort im Gerät anwenden (zählt auch offline), dann an den Server
    const cache = cachedData()
    const ids = cache ? applyLocal(cache, op, args) : []
    if (cache) saveCache(cache)
    writeQueue([...readQueue(), { opId: uid(), op, args, ids, at: new Date().toISOString() }])
    await flush()
  }

  setInterval(() => { if (readQueue().length || offline) flush().then(() => { if (!offline) notify() }) }, 15_000)
  addEventListener('online', () => flush().then(notify))

  return {
    mode: 'local',
    userName,
    offlineInfo: () => ({ offline, pending: readQueue().length }),
    async load() {
      await flush()
      try {
        const r = await fetch(url('api/data'), { cache: 'no-store' })
        if (!r.ok) throw new Error(`Server: ${r.status}`)
        const d = normalize((await r.json()) as FarmData, () => uid())
        // Noch nicht übertragene Einträge obendrauf, damit nichts verschwindet
        for (const q of readQueue()) applyLocal(d, q.op, q.args, q.ids)
        saveCache(d); offline = false
        return d
      } catch (e) {
        const d = cachedData()
        if (!d) throw e
        offline = true
        return d
      }
    },
    subscribe(cb) {
      listeners.add(cb)
      let es: EventSource | null = null, closed = false, timer: ReturnType<typeof setTimeout> | undefined
      const open = () => {
        if (closed) return
        es = new EventSource(url('api/events'))
        es.addEventListener('change', () => cb())
        es.onopen = () => { if (offline || readQueue().length) flush().then(cb) }
        es.onerror = () => { es?.close(); timer = setTimeout(open, 5000) }
      }
      open()
      return () => { closed = true; listeners.delete(cb); clearTimeout(timer); es?.close() }
    },
    updatePeople: (p, m) => call('updatePeople', p, m),
    savePigPrice: (p) => call('savePigPrice', p),
    deletePigPrice: (id) => call('deletePigPrice', id),
    updateSilo: (s) => call('updateSilo', s),
    async addDelivery(d, scan) {
      let path: string | null = null
      if (scan) {
        // Fotos nur online (zu groß für den Gerätespeicher); die Lieferung selbst wird auch offline erfasst
        try {
          const r = await fetch(url('api/scan'), { method: 'POST', headers: { 'content-type': scan.type || 'image/jpeg' }, body: scan })
          if (r.ok) path = (await r.json()).path
        } catch { /* offline: ohne Foto */ }
      }
      await call('addDelivery', d, path)
    },
    deleteDelivery: (id) => call('deleteDelivery', id),
    addMix: (m) => call('addMix', m),
    conveyMix: (id, f, at) => call('conveyMix', id, f, at),
    updateFeedSilos: (f) => call('updateFeedSilos', f),
    updatePrices: (p) => call('updatePrices', p),
    saveEnergy: (x) => call('saveEnergy', x),
    deleteEnergy: (id) => call('deleteEnergy', id),
    importBatches: (items) => call('importBatches', items),
    backups: {
      async list() { const r = await fetch(url('api/backups'), { cache: 'no-store' }); if (!r.ok) throw new Error('Sicherungen nicht erreichbar'); return r.json() },
      url: (name) => url(`api/backups/${encodeURIComponent(name)}`),
      async restore(from) {
        const r = await fetch(url('api/restore'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(from) })
        if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? 'Wiederherstellen fehlgeschlagen')
      },
    },
    saveManure: (x) => call('saveManure', x),
    deleteManure: (id) => call('deleteManure', id),
    deleteMix: (id) => call('deleteMix', id),
    addCorrection: (c) => call('addCorrection', c),
    saveTask: (t) => call('saveTask', t),
    deleteTask: (id) => call('deleteTask', id),
    addJournal: (j) => call('addJournal', j),
    deleteJournal: (id) => call('deleteJournal', id),
    updateJournal: (j) => call('updateJournal', j),
    updateBatch: (b) => call('updateBatch', b),
    updateDelivery: (x) => call('updateDelivery', x),
    updateMix: (m) => call('updateMix', m),
    updateCorrection: (c) => call('updateCorrection', c),
    deleteCorrection: (id) => call('deleteCorrection', id),
    updateEvent: (e) => call('updateEvent', e),
    addEvent: (e) => call('addEvent', e),
    deleteEvent: (id) => call('deleteEvent', id),
    addBatch: (b) => call('addBatch', b),
    deleteBatch: (id) => call('deleteBatch', id),
    updateGrowth: (g) => call('updateGrowth', g),
    updateMixPlan: (p) => call('updateMixPlan', p),
    async scanUrl(path) { return url(`api/scan/${encodeURIComponent(path)}`) },
  }
}

function cachedData(): FarmData | null { return JSON.parse(localStorage.getItem(CACHE_KEY) || 'null') }
function saveCache(d: FarmData) { try { localStorage.setItem(CACHE_KEY, JSON.stringify(d)) } catch { /* Speicher voll */ } }
