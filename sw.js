'use strict';

const cachePrefix = 'counter:' + self.registration.scope + ':';
const oldPrefix = 'ai-counter:' + self.registration.scope + ':';
const cacheName = cachePrefix + 'v7';
const appShell = new URL('./index.html', self.registration.scope).href;
const assets = [
  appShell,
  './counter.js?v=7',
  './manifest.webmanifest',
  './icons/apple-touch-icon.png?v=4',
  './icons/icon-192.png?v=4',
  './icons/icon-512.png?v=4',
  './icons/maskable-512.png?v=4',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll(assets.map((url) => new Request(url, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(oldPrefix) || (name.startsWith(cachePrefix) && name !== cacheName)) {
        await caches.delete(name);
      }
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;

  if (request.mode === 'navigate') {
    const { pathname } = new URL(request.url);
    const scopePath = new URL(self.registration.scope).pathname;
    if (pathname === scopePath || pathname === new URL(appShell).pathname) {
      event.respondWith(caches.open(cacheName).then(async (cache) =>
        (await cache.match(appShell)) ?? fetch(request)));
    }
    return;
  }

  event.respondWith(caches.open(cacheName).then(async (cache) =>
    (await cache.match(request)) ?? fetch(request)));
});
