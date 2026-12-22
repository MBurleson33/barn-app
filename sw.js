// Network-first for the app's own files, so updates show up on the next open
// without bumping a cache version. Falls back to the cached copy when offline.
// Supabase requests are never cached.
const CACHE = 'barn-shell';
const SHELL = ['./', './index.html', './app.js', './config.js', './native.js', './manifest.webmanifest',
  './img/logo.png', './img/barn.jpg', './img/icon-192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request).then(r => r || caches.match('./index.html')))
  );
});
