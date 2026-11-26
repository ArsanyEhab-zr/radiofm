const CACHE_NAME = 'church-radio-shell-v5';
const SHELL_ASSETS = [
  '/',
  '/logo-cutout.png',
  '/radio-logo.png',
  '/icon-192.png',
  '/icon-192-maskable.png',
  '/icon-512.png',
  '/icon-512-maskable.png',
  '/icon-admin-192.png',
  '/icon-admin-512.png',
  '/icon-admin-maskable.png',
  '/apple-touch-icon.png',
  '/favicon.png',
  '/favicon.ico',
];

const AUDIO_EXT_PATTERN = /\.(mp3|m4a|ogg|aac|wav|opus|flac|m3u8|pls)$/i;
const BYPASS_HOSTS = [
  'supabase.co',
  'supabase.in',
  'github.com',
  'githubusercontent.com',
  'zeno.fm',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Only handle http(s) requests on the exact app origin
  if (
    (url.protocol !== 'https:' && url.protocol !== 'http:') ||
    url.origin !== self.location.origin
  ) {
    return;
  }

  // Strictly bypass Supabase, GitHub Releases, live audio hosts, Service Worker script, and any audio/Range requests
  if (
    BYPASS_HOSTS.some(
      (host) => url.hostname === host || url.hostname.endsWith(`.${host}`)
    ) ||
    url.pathname.startsWith('/rest/v1') ||
    url.pathname.startsWith('/auth/v1') ||
    url.pathname.startsWith('/realtime/') ||
    url.pathname.startsWith('/functions/v1') ||
    url.pathname.startsWith('/downloads/') ||
    url.pathname === '/privacy' ||
    url.pathname === '/privacy.html' ||
    url.pathname === '/sw.js' ||
    request.destination === 'audio' ||
    request.destination === 'video' ||
    request.headers.has('range') ||
    AUDIO_EXT_PATTERN.test(url.pathname)
  ) {
    return;
  }

  // SPA navigation: network-first, fallback to cached shell '/'
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok && url.pathname === '/') {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/', clone));
          }
          return response;
        })
        .catch(() => caches.match('/'))
    );
    return;
  }

  // Static shell assets (Vite hashed bundles, icons, CSS, manifest)
  const isStaticShellAsset =
    url.pathname.startsWith('/assets/') ||
    url.pathname === '/logo-cutout.png' ||
    url.pathname === '/radio-logo.png' ||
    url.pathname === '/icon-192.png' ||
    url.pathname === '/icon-192-maskable.png' ||
    url.pathname === '/icon-512.png' ||
    url.pathname === '/icon-512-maskable.png' ||
    url.pathname === '/icon-admin-192.png' ||
    url.pathname === '/icon-admin-512.png' ||
    url.pathname === '/icon-admin-maskable.png' ||
    url.pathname === '/apple-touch-icon.png' ||
    url.pathname === '/favicon.png' ||
    url.pathname === '/favicon.ico' ||
    url.pathname === '/manifest.webmanifest' ||
    url.pathname === '/manifest-admin.webmanifest';

  if (!isStaticShellAsset) {
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok && response.type === 'basic') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return response;
      });
    })
  );
});
