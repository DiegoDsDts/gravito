// version and files are injected by scripts/cache.mjs after the Vite build.
const prefix = 'gravito-' + self.registration.scope
const cacheName = prefix + version
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName)
    await cache.addAll(files.map(file => new Request(file, { cache: 'reload' })))
    await self.skipWaiting()
  })())
})
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})
self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET' || new URL(request.url).pathname.startsWith('/api/') || !request.url.startsWith(self.registration.scope)) return
  const key = request.mode === 'navigate' ? self.registration.scope : request
  event.respondWith(caches.open(cacheName).then(async cache => (await cache.match(key, { ignoreVary: true })) || fetch(request)))
})
