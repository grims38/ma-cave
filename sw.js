// Cache de l'app pour qu'elle s'ouvre même hors-ligne.
const CACHE = 'ma-cave-v4';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'store.js', 'claude.js', 'config.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-180.png'];
const CDN = ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.origin === location.origin) {
    // réseau d'abord (pour recevoir les mises à jour), cache si hors-ligne
    e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true })));
  } else if (CDN.includes(url.hostname)) {
    // librairies versionnées : cache d'abord
    e.respondWith(caches.match(e.request).then(m => m || fetch(e.request).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return r; })));
  }
  // tout le reste (Supabase, API Claude) passe directement par le réseau
});
