// Service worker: caches the app shell for offline use. Bump VERSION whenever
// any shell file changes so phones pick up the new copy.
const VERSION = 'v2';
const SHELL_CACHE = `film-recipes-shell-${VERSION}`;
const RUNTIME_CACHE = 'film-recipes-ocr-v1'; // Tesseract assets, cached after first use

const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js',
  'js/model.js',
  'js/parser.js',
  'js/extractor.js',
  'js/duplicates.js',
  'js/starters.js',
  'js/recipefile.js',
  'js/recipepack.js',
  'js/photos.js',
  'js/guided.js',
  'js/store.js',
  'js/theme.js',
  'js/look.js',
  'js/ocr.js',
  'js/icons.js',
  'icons/apple-touch-icon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/favicon-32.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL.map((p) => new Request(p, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((k) => k.startsWith('film-recipes-shell-') && k !== SHELL_CACHE)
        .map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Tesseract.js engine and language data from jsDelivr: cache-first, kept across app updates.
  if (url.hostname === 'cdn.jsdelivr.net') {
    event.respondWith(
      caches.open(RUNTIME_CACHE).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Pages: serve the cached shell so the app opens offline.
  if (req.mode === 'navigate') {
    event.respondWith(
      caches.match('index.html').then((hit) => hit || fetch(req)).catch(() => caches.match('./')),
    );
    return;
  }

  // Shell files: cache first, falling back to the network.
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req)),
  );
});
