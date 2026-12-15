import React from 'react'
import { createRoot } from 'react-dom/client'
import Root from './Root'
import ErrorBoundary from './ErrorBoundary'
import './styles.css'
import './design.css'

// Nachgeladene Teile einer älteren Version fehlen nach einem Update: dann einmal neu laden statt leerer Seite
window.addEventListener('vite:preloadError', () => {
  if (sessionStorage.getItem('silo-reloaded') !== '1') { sessionStorage.setItem('silo-reloaded', '1'); location.reload() }
})
window.addEventListener('load', () => setTimeout(() => sessionStorage.removeItem('silo-reloaded'), 10_000))

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js').catch(() => {})
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><ErrorBoundary><Root /></ErrorBoundary></React.StrictMode>)
