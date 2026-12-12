import type { Forecast } from './domain'
import type { Silo } from './types'
import { kgText } from './domain'
import type { Api } from './data/api'

/** Beim Öffnen der App: einmal pro Tag und Silo eine Mitteilung zeigen, wenn bestellt werden muss.
 *  Ergänzt die serverseitige Web-Push-Erinnerung, funktioniert auch im Demo-Modus. */
export async function checkLocalReminder(alerts: { silo: Silo; f: Forecast }[]) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return
  const today = new Date().toISOString().slice(0, 10)
  for (const { silo, f } of alerts) {
    const key = `silo-reminded-${silo.id}`
    if (localStorage.getItem(key) === today) continue
    localStorage.setItem(key, today)
    const body = f.emptyDate
      ? `Bestand ${kgText(f.stockKg)}, voraussichtlich leer am ${f.emptyDate.toLocaleDateString('de-DE')}.`
      : `Bestand ${kgText(f.stockKg)} liegt unter dem Meldebestand.`
    const reg = await navigator.serviceWorker?.getRegistration()
    if (reg) reg.showNotification(`Futter bestellen: ${silo.name}`, { body, icon: './icon-192.png', tag: `order-${silo.id}` })
    else new Notification(`Futter bestellen: ${silo.name}`, { body })
  }
}

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
export const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true

/** Mitteilungen erlauben und – falls Cloud + VAPID-Schlüssel vorhanden – Web-Push abonnieren. */
export async function enableNotifications(api: Api): Promise<string> {
  if (!('Notification' in window)) return 'Dieser Browser unterstützt keine Mitteilungen. Auf dem iPhone die App zuerst zum Home-Bildschirm hinzufügen.'
  const perm = await Notification.requestPermission()
  if (perm !== 'granted') return 'Mitteilungen wurden nicht erlaubt. Das lässt sich in den Einstellungen des Geräts ändern.'
  const vapid = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined
  if (api.mode !== 'cloud' || !vapid || !pushSupported()) return 'Mitteilungen sind aktiv. Erinnert wird beim Öffnen der App.'
  const reg = await navigator.serviceWorker.ready
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(vapid) })
  await api.savePushSubscription?.(sub.toJSON())
  return 'Erinnerungen sind aktiv: Jeden Morgen um 7 Uhr kommt eine Mitteilung, solange bestellt werden muss.'
}

function urlBase64ToUint8Array(base64: string) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}
