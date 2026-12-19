/* Chat notifications: pushes from the server (supabase/functions/chat-push) and taps on any chat notification. */
self.addEventListener('push', (event) => {
  let n
  try {
    n = event.data.json()
  } catch {
    return
  }
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    // The open app already shows a toast. Safari (iPhone) revokes push for pages that skip a notification,
    // so only other browsers stay quiet while the app is on screen.
    const ua = self.navigator.userAgent
    const strict = /Safari/.test(ua) && !/Chrome|Chromium|Android|Firefox/.test(ua)
    if (!strict && windows.some((w) => w.visibilityState === 'visible')) return
    await self.registration.showNotification(n.title, {
      body: n.body,
      tag: n.tag,
      renotify: true,
      icon: new URL('pwa-192x192.png', self.registration.scope).href,
      data: { path: n.path },
    })
  })())
})

self.addEventListener('notificationclick', (event) => {
  const tag = event.notification.tag || ''
  if (!tag.startsWith('chat-')) return
  event.notification.close()
  event.waitUntil((async () => {
    const url = new URL(`chat/${tag.slice(5)}`, self.registration.scope).href
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const existing = windows.find((client) => client.url.startsWith(self.registration.scope))
    if (existing) {
      const client = await existing.navigate(url)
      await (client ?? existing).focus()
    } else await self.clients.openWindow(url)
  })())
})
