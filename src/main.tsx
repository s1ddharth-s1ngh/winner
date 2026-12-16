import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import './index.css'
import App from './App'
import { initTheme } from './app/theme'
import { capturePendingJoin } from './lib/invite'

initTheme()
capturePendingJoin()

// Owner request: no zoom. iOS ignores user-scalable=no for pinch, so block the gesture events.
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(type, (e) => e.preventDefault())
}

// Reload when an updated service worker takes over, including installed iPhone PWAs.
registerSW({ immediate: true })

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
