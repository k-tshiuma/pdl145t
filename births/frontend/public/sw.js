/*
 * Births service worker: keeps the app itself (HTML, scripts, styles, logo) on the device
 * so it opens without a connection. API calls are never cached: registrations made
 * offline go to the encrypted queue in IndexedDB instead (src/offline/).
 *
 * Pages: network first, falling back to the stored copy. Built assets: stored copy first
 * (their names change with every build). Registered by src/main.tsx in production builds.
 */
const CACHE = 'bcs-births-shell-v3';
const IMAGES = ['/logo.png', '/pdl145t-logo.jpg', '/drc-flag.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const page = await fetch('/index.html', { cache: 'no-store' });
    const html = await page.clone().text();
    await cache.put('/index.html', page);
    const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
    await cache.addAll([...new Set(assets), ...IMAGES]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(request);
        if (fresh.ok) (await caches.open(CACHE)).put('/index.html', fresh.clone());
        return fresh;
      } catch {
        return (await caches.match('/index.html', { ignoreVary: true })) ?? Response.error();
      }
    })());
    return;
  }

  event.respondWith((async () => {
    // Module scripts are requested with an Origin header the stored copy lacks; servers that
    // send "Vary: Origin" would make that a cache miss, so Vary is ignored for these files.
    const cached = await caches.match(request, { ignoreVary: true });
    if (cached) return cached;
    const fresh = await fetch(request);
    if (fresh.ok && (url.pathname.startsWith('/assets/') || IMAGES.includes(url.pathname))) {
      (await caches.open(CACHE)).put(request, fresh.clone());
    }
    return fresh;
  })());
});
