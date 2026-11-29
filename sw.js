const scope = self.registration.scope;
const prefix = 'tteoksang-shell:' + scope + ':';
const cacheName = prefix + 'v8';
const index = new URL('./index.html', scope).href;
const shell = new Set([
  './index.html', './manifest.webmanifest', './css/app.css', './icons/icon-192.png', './icons/icon-512.png', './sample/sample.json',
  './js/app.js', './js/db.js', './js/dom.js', './js/preview.js', './js/thumb.js',
  './js/api/gemini.js', './js/api/suggest.js', './js/api/youtube.js',
  './js/core/aiTitles.js', './js/core/backup.js', './js/core/channel.js', './js/core/experiment.js', './js/core/ledger.js',
  './js/core/layout.js', './js/core/quota.js', './js/core/score.js', './js/core/signal.js', './js/core/text.js', './js/core/watch.js',
  './js/core/discovery.js', './js/core/format.js',
  './js/ui/components.js', './js/ui/charts.js', './js/ui/shell.js',
  './js/pages/channel.js', './js/pages/keys-guide.js', './js/pages/lab.js', './js/pages/ledger.js', './js/pages/settings.js',
  './js/pages/signal.js', './js/pages/trending.js', './js/pages/watch.js', './js/pages/home.js', './js/pages/golden.js'
].map(path => new URL(path, scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll([...shell])));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(prefix) && key !== cacheName)
    .map(key => caches.delete(key)))));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  url.search = '';
  const href = url.href;
  if (request.mode === 'navigate' && (href === scope || href === index)) {
    event.respondWith(caches.match(index, { cacheName }).then(cached => cached || fetch(request)));
  } else if (shell.has(href)) {
    event.respondWith(caches.match(href, { cacheName }).then(cached => cached || fetch(request)));
  }
});
