const CACHE = 'driver-diary-v47';
const CORE = ['./', './index.html', './trailer.html', './schedule.html','./stay.html','./wallet.html','./income.html','./shifts.js', './plan.js', './common.js', './stay.js', './index.css', './app.js', './backup.js', './nav.js', './theme.css', './sub.css', './style.css', './manifest.webmanifest'];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.all(CORE.map(u => fetch(u, {cache:'reload'}).then(r => r.ok && c.put(u, r)).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* Сначала кэш (мгновенно, даже при плохой связи), в фоне — тихое обновление.
   Новая версия файлов приходит с новым номером CACHE: sw.js обновляется сам, install качает всё заново. */
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).origin !== self.location.origin) return;   // курсы валют и прочие внешние запросы не трогаем
  e.respondWith(
    caches.match(e.request, {ignoreSearch:true}).then(hit => {
      const net = fetch(e.request).then(res => {
        if (res && res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
        return res;
      });
      if (hit) { net.catch(() => {}); return hit; }
      return net.catch(() => caches.match('./index.html'));
    })
  );
});
