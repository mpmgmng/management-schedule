/* MPMG MUSIC 스케줄 Service Worker (v42) */
const CACHE_NAME = 'mpmg-schedule-static-v42';
const STATIC_ASSETS = ['./manifest.json', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('.html')) {
    event.respondWith(
      fetch(req, { cache: 'no-store' }).catch(() => caches.match('./index.html'))
    );
    return;
  }

  if (STATIC_ASSETS.some((p) => url.pathname.endsWith(p.replace('./', '/')))) {
    event.respondWith(
      caches.match(req).then((cached) => cached || fetch(req))
    );
  }
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'MPMG MUSIC 스케줄',
    body: '새로운 스케줄 알림이 도착했습니다.',
    url: './',
    tag: 'mpmg-general',
    scheduleId: '',
  };
  try {
    if (event.data) {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    }
  } catch (_) {
    if (event.data) {
      payload.body = event.data.text() || payload.body;
    }
  }

  const options = {
    body: payload.body || '',
    icon: './icon-192.png',
    badge: './icon-192.png',
    tag: payload.tag || 'mpmg-general',
    renotify: true,
    data: {
      url: payload.url || './',
      scheduleId: payload.scheduleId || '',
    },
  };

  event.waitUntil(
    self.registration.showNotification(payload.title || 'MPMG MUSIC 스케줄', options)
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const scheduleId = data.scheduleId || '';
  const targetUrl = scheduleId
    ? new URL(`./?openSchedule=${encodeURIComponent(scheduleId)}`, self.registration.scope).href
    : new URL(data.url || './', self.registration.scope).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.startsWith(self.registration.scope)) {
          if (scheduleId) {
            client.postMessage({ type: 'OPEN_SCHEDULE', scheduleId });
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
