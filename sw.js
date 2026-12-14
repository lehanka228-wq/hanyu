/* Service worker: кэширует оболочку приложения для работы без интернета. */
const CACHE = 'hanyu-chongci-v1';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon.svg',
  './css/styles.css',
  './js/data/dc1-words.js',
  './js/data/demo-words.js',
  './js/core/utils.js',
  './js/core/icons.js',
  './js/core/storage.js',
  './js/core/srs.js',
  './js/core/speech.js',
  './js/core/ui.js',
  './js/core/charts.js',
  './js/views/home.js',
  './js/views/study.js',
  './js/views/dictionary.js',
  './js/views/import.js',
  './js/views/exam.js',
  './js/views/stats.js',
  './js/views/settings.js',
  './js/app.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

// Сначала сеть (чтобы обновления подхватывались), при отсутствии сети — кэш.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('./index.html')))
  );
});
