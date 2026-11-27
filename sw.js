// オフラインでも動くようにアプリ本体をキャッシュする
const CACHE = 'monthly-todo-v5';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// キャッシュを先に返し、裏で最新版に更新する（stale-while-revalidate）
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const isFont = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (url.origin !== self.location.origin && !isFont) return;

  const network = fetch(req)
    .then(async (res) => {
      if (res && (res.ok || res.type === 'opaque')) {
        const c = await caches.open(CACHE);
        await c.put(req, res.clone());
      }
      return res;
    });

  e.respondWith(
    caches.match(req, { ignoreSearch: !isFont }).then((cached) => cached || network)
      .catch(() => caches.match('./index.html'))
  );
  e.waitUntil(network.catch(() => {}));
});
