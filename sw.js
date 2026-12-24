/* ==========================================================================
   TKB HUST Service Worker — Fast Offline Support & Safe Vercel Updates
   ========================================================================== */
const CACHE_NAME = 'tkb-hust-web-v3.1';
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-dark.svg',
  './icons/icon-maskable.svg',
  './css/tokens.css',
  './css/base.css',
  './css/components.css',
  './css/calendar.css',
  './css/responsive.css',
  './css/liquid-glass.css',
  './js/utils.js',
  './js/storage.js',
  './js/state.js',
  './js/solver-core.js',
  './js/worker-bridge.js',
  './js/motion.js',
  './js/liquid-ui.js',
  './js/calendar.js',
  './js/drag-swap.js',
  './js/modals.js',
  './js/optimize.js',
  './js/views.js',
  './js/export.js',
  './js/demo-data.js',
  './js/app.js',
  './workers/solver.worker.js',
  './workers/excel.worker.js'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(CORE_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Network-first for same-origin app assets so Vercel deploys reflect immediately
  if (url.origin === self.location.origin) {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (res && res.status === 200 && res.type === 'basic') {
            const clone = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(req, clone)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(req).then(hit => hit || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error())))
    );
    return;
  }

  // Stale-while-revalidate for CDN assets (SheetJS, Inter font)
  if (/cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com/.test(url.hostname)) {
    event.respondWith(
      caches.match(req).then(cached => {
        const net = fetch(req).then(res => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(req, clone)).catch(() => {});
          }
          return res;
        }).catch(() => cached);
        return cached || net;
      })
    );
  }
});
