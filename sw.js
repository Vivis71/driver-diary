const CACHE = 'driver-diary-v162';
const CORE = ['./', './index.html', './trailer.html', './points/index.html', './ver.js', './points/app.js', './schedule.html','./stay.html','./wallet.html','./income.html','./shifts.js', './plan.js', './common.js', './stay.js', './index.css', './app.js', './kassa.js', './rest.js', './backup.js', './nav.js', './theme.css', './sub.css', './style.css', './manifest.webmanifest'];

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
/* Страница должна открываться всегда, даже если фоновое обновление или кэш подвели:
   - ответ из кэша с признаком «redirected» браузеры (Firefox, Chrome) не принимают для перехода между страницами — пересобираем его начисто;
   - любой сбой даёт запасной ответ, а не ошибку загрузки страницы;
   - фоновое обновление держит воркер живым (waitUntil), чтобы на слабых телефонах его не обрывало на полуслове. */
function clean(res) {
  if (!res || !res.redirected) return res;
  return new Response(res.body, {status: res.status, statusText: res.statusText, headers: res.headers});
}
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).origin !== self.location.origin) return;   // курсы валют и прочие внешние запросы не трогаем
  e.respondWith((async () => {
    let hit = null;
    try { hit = await caches.match(e.request, {ignoreSearch:true}); } catch (_) {}
    const net = fetch(e.request).then(res => {
      if (res && res.ok && !res.redirected) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)).catch(() => {}); }
      return res;
    });
    if (hit) { e.waitUntil(net.catch(() => {})); return clean(hit); }
    try { return await net; }
    catch (_) {
      const fb = await caches.match('./index.html').catch(() => null);
      return clean(fb) || new Response('Нет сети. Откройте приложение ещё раз.', {status: 503, headers: {'Content-Type': 'text/plain; charset=utf-8'}});
    }
  })());
});
