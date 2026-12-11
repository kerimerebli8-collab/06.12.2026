const CACHE_NAME = 'faraway-pwa-v2'
const APP_SHELL = ['./', './index.html', './manifest.webmanifest', './app-icon-192.png', './app-icon-512.png']

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  const url = new URL(event.request.url)
  if (url.origin !== self.location.origin) return

  event.respondWith((async () => {
    if (event.request.mode === 'navigate') {
      try {
        const response = await fetch(event.request)
        const cache = await caches.open(CACHE_NAME)
        await cache.put('./index.html', response.clone())
        return response
      } catch {
        return (await caches.match('./index.html')) || Response.error()
      }
    }

    const cached = await caches.match(event.request)
    if (cached) return cached

    const response = await fetch(event.request)
    if (response.status === 200) {
      const cache = await caches.open(CACHE_NAME)
      await cache.put(event.request, response.clone())
    }
    return response
  })())
})
