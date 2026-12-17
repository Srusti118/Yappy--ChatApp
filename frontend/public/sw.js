const CACHE_NAME = 'yappy-cache-v2'

const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/offline.html',
  '/manifest.json',
  '/favicon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
]

self.addEventListener('install', (event) => {
  self.skipWaiting()
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(ASSETS_TO_CACHE).catch(() => {})
    })
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.keys().then((cacheNames) =>
        Promise.all(
          cacheNames.map((cache) => {
            if (cache !== CACHE_NAME) {
              return caches.delete(cache)
            }
          })
        )
      ),
    ])
  )
})

function isDocumentNavigation(request) {
  const acceptHeader = request.headers.get('accept')
  const isHtml = acceptHeader && acceptHeader.includes('text/html')
  if (request.method !== 'GET' || !isHtml) return false

  const urlObj = new URL(request.url)
  if (urlObj.pathname.startsWith('/api/') || urlObj.pathname.startsWith('/uploads/')) {
    return false
  }
  return !/\.[a-z0-9]{2,4}$/i.test(urlObj.pathname)
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return

  const url = event.request.url
  if (url.includes('/api/') || url.includes('/socket.io/') || url.includes('/uploads/')) {
    return
  }

  if (url.startsWith(self.location.origin)) {
    const isNavigation =
      event.request.mode === 'navigate' ||
      (event.request.headers.get('accept') && event.request.headers.get('accept').includes('text/html'))

    if (isNavigation) {
      event.respondWith(
        fetch(event.request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200) {
              const copy = networkResponse.clone()
              caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy))
            }
            return networkResponse
          })
          .catch(() => {
            return caches.match(event.request, { ignoreSearch: true }).then((cached) => {
              if (cached) return cached
              if (isDocumentNavigation(event.request)) {
                return caches.match('/', { ignoreSearch: true })
              }
              return caches.match('/offline.html', { ignoreSearch: true })
            })
          })
      )
      return
    }

    event.respondWith(
      caches.match(event.request, { ignoreSearch: true }).then((cached) => {
        if (cached) return cached
        return fetch(event.request)
          .then((networkResponse) => {
            if (networkResponse && networkResponse.status === 200 && url.includes('/assets/')) {
              const copy = networkResponse.clone()
              caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy))
            }
            return networkResponse
          })
          .catch((error) => {
            if (isDocumentNavigation(event.request)) {
              return caches.match('/', { ignoreSearch: true })
            }
            throw error
          })
      })
    )
  }
})

// Background Sync: notify active clients to flush queued IndexedDB messages
self.addEventListener('sync', (event) => {
  if (event.tag === 'yappy-sync-messages') {
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        for (const client of clients) {
          client.postMessage({ type: 'FLUSH_OFFLINE_QUEUE' })
        }
      })
    )
  }
})

// Push Notification handler
self.addEventListener('push', (event) => {
  let data = {
    title: 'yappy',
    body: 'You have a new encrypted message',
    url: '/',
  }

  if (event.data) {
    try {
      data = event.data.json()
    } catch {
      data.body = event.data.text()
    }
  }

  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { url: data.url || '/' },
      vibrate: [100, 50, 100],
    })
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const targetUrl = event.notification.data?.url || '/'

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        const clientUrl = new URL(client.url)
        if (clientUrl.origin === self.location.origin) {
          client.focus()
          return client.navigate(targetUrl)
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl)
      }
    })
  )
})
