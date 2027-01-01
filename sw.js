// (2026-07-13) bump cache v298 for automatic daily Psalm background sync & Auto-Today toggle; prev: v297
const CACHE_NAME = 'songbook-shell-v298';
const SHELL_FILES = [
  './index.html',
  './css/fonts.css',
  './css/style.css',
  './fonts/jetbrains-mono-latin-2.woff2',
  './fonts/jetbrains-mono-latin-ext-1.woff2',
  './fonts/manrope-latin-10.woff2',
  './fonts/manrope-latin-ext-11.woff2',
  './fonts/montserrat-latin-20.woff2',
  './fonts/montserrat-latin-ext-19.woff2',
  './js/lyrics-tools.js',
  './js/app.js',
  './js/firebase-config.js',
  './manifest.json',
  './data/psalms-seed.json',
  './favicon.ico',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/shrine-logo.webp',
  './icons/choir-logo-white.webp',
  './MASS%20SONGS%20BOGO%20-%20JPI.gsma',
  './MISA%20DE%20GALLO%20BOGO%20CEBU%20-%20JPI.gsma',
  './PERSONAL%20SONGS%20-%20JPI.gsma',
  './audio/piano/A2.mp3?v=4',
  './audio/piano/A3.mp3?v=4',
  './audio/piano/A4.mp3?v=4',
  './audio/piano/A5.mp3?v=4',
  './audio/piano/C3.mp3?v=4',
  './audio/piano/C4.mp3?v=4',
  './audio/piano/C5.mp3?v=4',
  './audio/piano/C6.mp3?v=4',
  './audio/piano/Ds3.mp3?v=4',
  './audio/piano/Ds4.mp3?v=4',
  './audio/piano/Ds5.mp3?v=4',
  './audio/piano/Fs3.mp3?v=4',
  './audio/piano/Fs4.mp3?v=4',
  './audio/piano/Fs5.mp3?v=4'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  // (2026-07-13) cache each shell file individually so one miss never aborts font caching; prev: cache.addAll
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled([...new Set(SHELL_FILES)].map((f) => cache.add(f).catch(() => {})))
    ).catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(names.filter(n => n !== CACHE_NAME).map(n => caches.delete(n)))
    ).then(() => self.clients.claim())
  );
});

// (2026-07-13) ignore non-http schemes in fetch cache; prev: uncaught chrome-ext
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (url.origin.includes('firestore.googleapis.com') || url.origin.includes('identitytoolkit.googleapis.com') || url.origin.includes('securetoken.googleapis.com') || url.origin.includes('sulugoon.com') || url.origin.includes('universalis.com')) {
    return;
  }
  // (2026-07-13) network-first for html/js/css so updates load on 1st refresh; prev: cache-first
  const isCodeAsset = url.origin === self.location.origin && /\.(?:html|js|css)$|^\/$/i.test(url.pathname);
  if (isCodeAsset) {
    event.respondWith(
      fetch(event.request).then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
        }
        return networkResponse;
      }).catch(() => caches.match(event.request, { ignoreSearch: true }))
    );
    return;
  }
  const matchOpts = (url.origin === self.location.origin) ? { ignoreSearch: true } : { ignoreSearch: false };
  event.respondWith(
    caches.match(event.request, matchOpts).then((cachedResponse) => {
      const fetchPromise = fetch(event.request).then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
        }
        return networkResponse;
      }).catch(() => cachedResponse);
      return cachedResponse || fetchPromise;
    })
  );
});

