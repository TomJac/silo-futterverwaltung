import React from 'react'
import { createRoot } from 'react-dom/client'
import Root from './Root'
import './styles.css'

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  navigator.serviceWorker.register('./sw.js').catch(() => {})
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><Root /></React.StrictMode>)
