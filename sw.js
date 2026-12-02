// Bump the version whenever a file in the shell changes.
const prefix = 'start-shell:' + self.registration.scope;
const cacheName = prefix + ':v2';
const resolve = path => new URL(path, self.registration.scope).href;
const home = resolve('./');
const index = resolve('./index.html');
const files = [
  './index.html', './styles.css', './manifest.webmanifest',
  './src/app.js', './src/model.js', './src/store.js', './src/icons.js', './src/drag.js',
  './assets/icon-192.png', './assets/icon-512.png', './assets/icon-maskable.png',
].map(resolve);
const shell = new Set(files);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll(files.map(url => new Request(url, { cache: 'reload' })))));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(prefix + ':') && name !== cacheName)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  url.search = '';
  const navigation = request.mode === 'navigate' && [home, index].includes(url.href);
  if (!navigation && !shell.has(request.url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    return (await cache.match(navigation ? index : request)) ?? fetch(request);
  })());
});
