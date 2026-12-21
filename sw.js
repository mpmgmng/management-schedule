/* MPMG MUSIC 스케줄 Service Worker (고정 캐시 + HTML 네트워크 우선) */
const STATIC_CACHE = 'mpmg-schedule-static';
const STATIC_ASSETS = [
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(STATIC_ASSETS).catch(() => {}))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== STATIC_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isHtml =
    req.mode === 'navigate' ||
    url.pathname.endsWith('/') ||
    url.pathname.endsWith('.html') ||
    url.searchParams.has('_vchk');

  if (isHtml) {
    event.respondWith(
      fetch(new Request(req, { cache: 'no-store' })).catch(() => caches.match('./index.html'))
    );
    return;
  }

  if (STATIC_ASSETS.some((p) => url.pathname.endsWith(p.replace('./', '/')))) {
    event.respondWith(
      caches.match(req).then((cached) => {
        const networkFetch = fetch(req)
          .then((res) => {
            if (res && res.ok) {
              const copy = res.clone();
              caches.open(STATIC_CACHE).then((c) => c.put(req, copy)).catch(() => {});
            }
            return res;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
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
