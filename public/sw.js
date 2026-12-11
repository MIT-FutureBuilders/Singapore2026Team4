// Service worker: caches the app shell (network-first, so deploys show up) and
// model files (cache-first, they're large and versioned by filename).
const VERSION = 'tidymap-v4';
const SHELL = [
  '/', '/index.html', '/styles.css', '/manifest.webmanifest',
  '/fonts/archivo-latin.woff2', '/fonts/archivo-latin-ext.woff2',
  '/icons/icon.svg', '/icons/icon-192.png',
  '/js/app.js', '/js/icons.js', '/js/ui.js', '/js/store.js', '/js/session.js', '/js/config.js', '/js/photo.js', '/js/sample-room.js',
  '/js/api.js', '/js/auth.js', '/js/sync.js', '/js/game.js', '/js/rewards.js', '/js/zip.js', '/js/planner.js', '/js/pipeline.js', '/js/detector.js', '/js/embed.js',
  '/js/views/home.js', '/js/views/storage.js', '/js/views/scan.js', '/js/views/tasks.js', '/js/views/find.js', '/js/views/account.js',
  '/js/views/league.js', '/js/views/commit.js', '/js/views/admin.js', '/js/views/inspect.js', '/js/welcome.js', '/js/pilot.js',
];
const MODEL_CACHE = 'tidymap-models-v1';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== MODEL_CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.pathname.startsWith('/api/')) return;

  const isModel = url.pathname.startsWith('/models/') || url.pathname.startsWith('/vendor/') || /mediapipe|tasks-vision|\.tflite$|\.wasm$|\.onnx$/.test(url.href);
  if (isModel) {
    e.respondWith(caches.open(MODEL_CACHE).then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    }));
    return;
  }
  if (url.origin !== location.origin) return;

  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok) (await caches.open(VERSION)).put(req, res.clone());
      return res;
    } catch {
      const hit = await caches.match(req);
      if (hit) return hit;
      if (req.mode === 'navigate') return caches.match('/index.html');
      throw new Error('offline');
    }
  })());
});
