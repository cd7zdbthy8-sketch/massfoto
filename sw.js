// Erst Zwischenspeicher (startet auch bei schlechtem Empfang sofort).
// Bei jeder Änderung an der App CACHE hochzählen, neue Dateien in FILES ergänzen.
const CACHE = 'massfoto-v5';
const FILES = ['./', 'index.html', 'styles.css', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
  ...['main', 'ui', 'model', 'store', 'camera', 'editor', 'render', 'measure', 'geometry', 'pdf', 'report', 'backup', 'colors'].map(n => `js/${n}.js`)];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k.startsWith('massfoto-') && k !== CACHE).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true })).then(hit => hit ?? fetch(e.request)));
});
