// Macht die App offline nutzbar. VERSION setzt "node tests/version.mjs" aus dem Inhalt der Dateien.
// Einträge liegen nicht hier, sondern in der Datenbank des Browsers: ein Update berührt sie nicht.
const VERSION = '5db89111cd';
const FILES = ['./', 'app.css', 'js/dates.js', 'js/store.js', 'js/logic.js', 'js/sync.js', 'js/post.js', 'js/app.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
const CACHE = 'mein-jahr-' + VERSION;
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('mein-jahr-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async (c) => (await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })) || fetch(e.request)));
});
