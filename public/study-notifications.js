/* A study notification returns to the saved session, including under /winner/. */
self.addEventListener('notificationclick', (event) => {
  if (event.notification.tag !== 'winner-study') return
  event.notification.close()
  event.waitUntil((async () => {
    const url = new URL('?study=1', self.registration.scope).href
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    const existing = windows.find((client) => client.url.startsWith(self.registration.scope))
    if (existing) {
      const client = await existing.navigate(url)
      await client?.focus()
    } else await self.clients.openWindow(url)
  })())
})
