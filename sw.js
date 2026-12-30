'use strict';

// Sube este número cuando cambies los archivos estáticos para renovar el caché de forma limpia.
const CACHE_VERSION = 'v11';
const CACHE_PREFIX = 'apuntes-cache-';
const CACHE_NAME = CACHE_PREFIX + CACHE_VERSION;

const PRECACHE_URLS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './auth.js',
  './sync.js',
  './manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME).then(function (cache) {
      return Promise.all(
        PRECACHE_URLS.map(function (url) {
          return fetch(new Request(url, { cache: 'reload' })).then(function (response) {
            if (response && response.ok) {
              return cache.put(url, response.clone());
            }
          });
        })
      );
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys
          .filter(function (key) { return key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME; })
          .map(function (key) { return caches.delete(key); })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('message', function (event) {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function isNavigationOrAppShell(request, url) {
  if (request.mode === 'navigate') return true;
  const accept = request.headers.get('accept') || '';
  if (accept.includes('text/html')) return true;
  const path = url.pathname;
  return path.endsWith('/') || path.endsWith('/index.html') || path.endsWith('/styles.css') || path.endsWith('/app.js') || path.endsWith('/auth.js') || path.endsWith('/sync.js') || path.endsWith('/manifest.webmanifest');
}

function networkFirst(request, fallbackUrl) {
  return fetch(request).then(function (response) {
    if (response && response.ok && response.type === 'basic') {
      const copy = response.clone();
      caches.open(CACHE_NAME).then(function (cache) {
        cache.put(request, copy);
      });
    }
    return response;
  }).catch(function () {
    return caches.match(request).then(function (cached) {
      if (cached) return cached;
      if (fallbackUrl) return caches.match(fallbackUrl);
      return undefined;
    });
  });
}

function cacheFirstWithRefresh(request) {
  return caches.match(request).then(function (cached) {
    const fetchPromise = fetch(request).then(function (response) {
      if (response && response.ok && response.type === 'basic') {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(function (cache) {
          cache.put(request, copy);
        });
      }
      return response;
    }).catch(function () {
      return cached;
    });
    return cached || fetchPromise;
  });
}

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Nunca interceptar el propio sw.js para que el navegador detecte siempre nuevas versiones
  if (url.pathname.endsWith('/sw.js')) return;

  if (isNavigationOrAppShell(request, url)) {
    const fallback = request.mode === 'navigate' || (request.headers.get('accept') || '').includes('text/html')
      ? './index.html'
      : null;
    event.respondWith(networkFirst(request, fallback));
    return;
  }

  event.respondWith(cacheFirstWithRefresh(request));
});
