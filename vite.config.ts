import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  server: { host: '0.0.0.0' },
  define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.0.0') },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon-180x180.png'],
      manifest: {
        name: 'Winner for Life',
        short_name: 'WinLife',
        description: 'Walk more. Sleep earlier. Beat your friends.',
        theme_color: '#f7f7f8',
        background_color: '#f7f7f8',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '.',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // Shortcut installation must download the signed file, even after the PWA
      // starts controlling navigation under the GitHub Pages subdirectory.
      workbox: { importScripts: ['study-notifications.js', 'push-notifications.js'], navigateFallbackDenylist: [/^\/functions\//, /\/shortcuts\//] },
    }),
  ],
  test: { environment: 'node' },
})
