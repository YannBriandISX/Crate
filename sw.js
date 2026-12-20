// Service worker : app utilisable hors ligne (coquille + pochettes déjà vues).
const VERSION = 'crate-v1.0.1';
const SHELL = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/auth.js', 'js/api.js', 'js/db.js', 'js/suggest.js', 'js/demo.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== 'covers').map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;

  // Pochettes Spotify : cache d'abord.
  if (url.hostname.endsWith('scdn.co') || url.hostname.endsWith('spotifycdn.com')) {
    e.respondWith(caches.open('covers').then(async (c) => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const res = await fetch(e.request);
      if (res.ok || res.type === 'opaque') c.put(e.request, res.clone());
      return res;
    }));
    return;
  }

  if (url.origin !== location.origin) return; // API Spotify / Last.fm : réseau direct

  // Navigation : réseau d'abord (pour récupérer ?code=), repli sur la coquille en cache.
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.match('index.html')));
    return;
  }
  // Fichiers de l'app : cache, mis à jour en arrière-plan.
  e.respondWith(caches.match(e.request).then((hit) => {
    const net = fetch(e.request).then((res) => {
      if (res.ok) caches.open(VERSION).then((c) => c.put(e.request, res.clone()));
      return res;
    }).catch(() => hit);
    return hit || net;
  }));
});
