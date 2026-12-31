/* Saber — service worker (offline app shell + update flow).
   Zero dependencies, classic worker script. See docs/PWA.md.

   Strategy:
   - install: precache the app shell (no auto skipWaiting — the in-app update
     bar in pwa.js asks before activating a new version).
   - activate: delete old caches, then claim open clients.
   - message: { type: 'SKIP_WAITING' } → self.skipWaiting().
   - fetch (GET, same-origin only, never range/opaque/cross-origin):
       navigation        → network-first, fall back to cached /index.html
       /api/health       → network-first with offline JSON fallback
       other /api/*      → network-only (not intercepted)
       static assets     → stale-while-revalidate (cache keyed without ?query)
   Bump SW_VERSION whenever PRECACHE or the caching logic changes. */
'use strict';

const SW_VERSION = 'v15';
const CACHE_NAME = 'saber-shell-' + SW_VERSION;
const INDEX_PATH = '/index.html';

const PRECACHE = [
  '/',
  '/index.html',
  '/styles.css',
  '/app.js',
  '/groups.js',
  '/logic.js',
  '/questions.js',
  '/questions-legacy.js',
  '/schedule.js',
  '/i18n.js',
  '/auth.js',
  '/consent.js',
  '/pwa.js',
  '/manifest.webmanifest',
  '/fonts/fraunces-normal-latin.woff2',
  '/fonts/fraunces-normal-latin-ext.woff2',
  '/fonts/fraunces-italic-latin.woff2',
  '/fonts/fraunces-italic-latin-ext.woff2',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-192.png',
  '/icons/icon-maskable-512.png',
  '/favicon.ico',
  '/favicon.svg',
  '/favicon-16.png',
  '/favicon-32.png',
  '/apple-touch-icon.png'
];

const STATIC_DESTINATIONS = { style: true, script: true, font: true, image: true };
const STATIC_EXT = /\.(?:js|css|woff2?|ttf|otf|svg|png|jpe?g|gif|webp|ico|json|webmanifest)$/i;
const OFFLINE_HTML = '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Saber — offline / sin conexión</title></head>' +
  '<body style="margin:0;background:#f5efe3;color:#1b1510;font-family:Georgia,serif">' +
  '<main style="max-width:32rem;margin:0 auto;padding:4rem 1.5rem">' +
  '<h1 style="font-size:2rem;margin:0 0 .75rem">Saber is offline</h1>' +
  '<p lang="en" style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;line-height:1.5;color:#6b6153">' +
  'Open Saber once with a connection so it can be saved for offline play, then try again.</p>' +
  '<h1 lang="es" style="font-size:2rem;margin:1.75rem 0 .75rem">Sin conexión</h1>' +
  '<p lang="es" style="font-family:-apple-system,BlinkMacSystemFont,Segoe UI,sans-serif;line-height:1.5;color:#6b6153">' +
  'Abre Saber una vez con conexión para guardarlo en tu dispositivo y poder jugar sin conexión. Después, inténtalo de nuevo.</p>' +
  '</main></body></html>';

function absoluteUrl(pathname) {
  return new URL(pathname, self.location.origin).href;
}

/* Static cache keys ignore ?v= cache-busting and other query params. */
function stripQuery(input) {
  const url = new URL(input, self.location.origin);
  return url.origin + url.pathname;
}

function isHtmlResponse(response) {
  const headers = response && response.headers;
  const type = headers && typeof headers.get === 'function' ? (headers.get('content-type') || '') : '';
  return type.indexOf('text/html') !== -1;
}

function offlineHtmlResponse() {
  return new Response(OFFLINE_HTML, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  const data = event && event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: SW_VERSION, cache: CACHE_NAME });
  }
});

function isStaticAsset(request, pathname) {
  if (request.destination && STATIC_DESTINATIONS[request.destination]) return true;
  return STATIC_EXT.test(pathname);
}

function apiHealth(request) {
  return fetch(request).catch(() => new Response(JSON.stringify({ ok: false, offline: true }), {
    status: 503,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }
  }));
}

/* Navigation: network-first so deploy updates are picked up while online; any
   successful HTML response (including /?lang=es) refreshes the cached shell. */
function navigate(request) {
  return fetch(request).then((response) => {
    if (response && response.ok && isHtmlResponse(response)) {
      const copy = response.clone();
      return caches.open(CACHE_NAME)
        .then((cache) => cache.put(absoluteUrl(INDEX_PATH), copy))
        .catch(() => {})
        .then(() => response);
    }
    return response;
  }).catch(() => caches.open(CACHE_NAME).then((cache) =>
    cache.match(absoluteUrl(INDEX_PATH))
      .then((cached) => cached || cache.match(absoluteUrl('/')))
  ).then((cached) => cached || offlineHtmlResponse()));
}

/* Static assets: serve the cached copy immediately and refresh it in the
   background; on a cache miss fetch from the network and store successful
   same-origin responses under the query-less key. */
function staleWhileRevalidate(event, request) {
  const key = stripQuery(request.url);
  const network = fetch(request).then((response) => {
    if (response && response.ok && response.type !== 'opaque') {
      const copy = response.clone();
      return caches.open(CACHE_NAME)
        .then((cache) => cache.put(key, copy))
        .then(() => response)
        .catch(() => response);
    }
    return response;
  }).catch(() => null);

  return caches.open(CACHE_NAME).then((cache) => cache.match(key).then((cached) => {
    if (cached) {
      event.waitUntil(network);
      return cached;
    }
    return network.then((response) => response || new Response('', { status: 504, statusText: 'Offline' }));
  }));
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (!request || request.method !== 'GET') return;

  let url;
  try { url = new URL(request.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return; // never intercept or cache cross-origin/opaque responses
  if (request.headers && typeof request.headers.has === 'function' && request.headers.has('range')) return;
  if (url.pathname === '/sw.js') return;

  if (url.pathname.indexOf('/api/') === 0) {
    if (url.pathname === '/api/health') event.respondWith(apiHealth(request));
    return; // other API requests stay network-only
  }

  if (request.mode === 'navigate') {
    event.respondWith(navigate(request));
    return;
  }

  if (isStaticAsset(request, url.pathname)) {
    event.respondWith(staleWhileRevalidate(event, request));
  }
});
