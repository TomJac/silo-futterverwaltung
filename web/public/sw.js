// Service Worker: App-Shell offline verfügbar machen und Web-Push-Mitteilungen anzeigen.
const CACHE = 'silo-v6'

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['./', './index.html', './manifest.webmanifest', './icon.svg'])))
  self.skipWaiting()
})

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))))
  self.clients.claim()
})

// Netzwerk zuerst, bei fehlender Verbindung aus dem Cache (nur eigene GET-Anfragen).
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return
  // Daten und Live-Meldungen des lokalen Servers nie zwischenspeichern (das macht die App selbst)
  if (url.pathname.includes('/api/') && !url.pathname.endsWith('/api/health')) return
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        // Nur vollständige, gültige Antworten merken (keine Fehlerseiten oder abgelaufenen Links)
        if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)) }
        return res
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('./index.html'))),
  )
})

self.addEventListener('push', (e) => {
  let data = { title: 'Stallbuch', body: '' }
  try { data = e.data.json() } catch { if (e.data) data.body = e.data.text() }
  e.waitUntil(self.registration.showNotification(data.title, { body: data.body, icon: './icon-192.png', badge: './icon-192.png', tag: data.tag }))
})

self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((list) => (list[0] ? list[0].focus() : self.clients.openWindow('./'))))
})
