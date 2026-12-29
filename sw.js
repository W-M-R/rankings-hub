const revision="6008271218c684dd89e0c54913d0dd1be8747291c1cde0a7c8aeaba19827a22f",shell=["index.html","app/main.js","app/ui.js","app/preferences.js","app/style.css","app/mark.svg","app/client-v1.js","app/pack-v1.js","app/contract-v1.js","app/seed-v1.js"];
// Only intercept this app's shell. The v1 reader owns data integrity and rollback.
const scope = new URL(self.registration.scope);
const prefix = 'rankings-hub:' + scope.pathname + ':';
const cacheName = prefix + revision;
const files = new Set(shell.map((name) => new URL(name, scope).href));
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      await cache.addAll([...files].map((url) => new Request(url, { cache: 'reload' })));
    })(),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k.startsWith(prefix) && k !== cacheName).map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  url.search = '';
  url.hash = '';
  if (url.href === scope.href) url.pathname += 'index.html';
  if (!files.has(url.href)) return;
  event.respondWith(
    (async () => {
      const cached = await (await caches.open(cacheName)).match(url.href);
      return cached || fetch(event.request);
    })(),
  );
});
