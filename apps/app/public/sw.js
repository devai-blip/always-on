// Always On service worker: push notifications (calls ring even when the app is closed),
// notification clicks, and an offline app shell. Works under any base path (e.g. /always-on/).
const SHELL = 'ao-shell-v2';
const scoped = (p) => new URL(p.replace(/^\//, ''), self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll([scoped('/'), scoped('/manifest.webmanifest'), scoped('/icon-192.png')])).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== SHELL).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') event.respondWith(fetch(req).catch(() => caches.match(scoped('/'))));
});

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { title: 'Always On', body: event.data && event.data.text() }; }
  const urgent = !!d.urgent;
  event.waitUntil(self.registration.showNotification(d.title || 'Always On', {
    body: d.body || '',
    tag: d.tag || 'ao',
    renotify: urgent,
    requireInteraction: urgent,
    icon: scoped('/icon-192.png'),
    badge: scoped('/icon-192.png'),
    vibrate: urgent ? [400, 200, 400, 200, 400, 200, 400] : [100],
    data: { url: scoped(d.url || '/') },
    actions: urgent ? [{ action: 'open', title: 'Jawab' }, { action: 'dismiss', title: 'Tolak' }] : [],
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') return;
  const url = (event.notification.data && event.notification.data.url) || scoped('/');
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) {
      if ('focus' in c) { c.navigate(url).catch(() => {}); return c.focus(); }
    }
    return self.clients.openWindow(url);
  }));
});
