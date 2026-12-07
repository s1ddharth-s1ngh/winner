import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import './index.css'
import App from './App'
import { initTheme } from './app/theme'
import { capturePendingJoin } from './lib/invite'

initTheme()
capturePendingJoin()

// Reload when an updated service worker takes over, including installed iPhone PWAs.
registerSW({ immediate: true })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
