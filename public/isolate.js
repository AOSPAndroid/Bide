// Static hosts that cannot send the headers of `_headers` (GitHub Pages): a
// service worker adds them to the editor and its workers, so the engines may
// use several processor threads. Where the headers are sent, this does nothing.
// It also keeps the files of /assets/ (their names change with their content):
// GitHub Pages lets browsers keep them ten minutes, so each visit asked again.
if (typeof document === 'undefined') {
  self.addEventListener('install', () => self.skipWaiting());
  self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
  const CACHE = 'bide-assets-v1', KEPT = 240;
  const kept = async (event, request) => {
    let cache;
    try { cache = await caches.open(CACHE); const saved = await cache.match(request.url); if (saved) return saved; } catch { /* storage refused: the network serves */ }
    const response = await fetch(request);
    if (cache && response.status === 200 && response.type === 'basic') {
      const copy = response.clone();
      event.waitUntil(cache.put(request.url, copy).then(() => cache.keys()).then(keys => Promise.all(keys.slice(0, -KEPT).map(key => cache.delete(key)))).catch(() => {}));
    }
    return response;
  };
  self.addEventListener('fetch', event => {
    const {request} = event, url = new URL(request.url);
    if (url.origin !== self.location.origin || request.method !== 'GET') return;
    const asset = url.pathname.startsWith('/assets/') && !request.headers.has('range'), isolated = request.mode === 'navigate' && /^\/app(\/|$)/.test(url.pathname) || request.destination === 'worker';
    if (!asset && !isolated) return;
    const answer = asset ? kept(event, request) : fetch(request);
    event.respondWith(!isolated ? answer : answer.then(response => {
      if (!response.status || response.redirected || response.type === 'opaqueredirect') return response;
      const headers = new Headers(response.headers);
      headers.set('Cross-Origin-Opener-Policy', 'same-origin');
      headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
      return new Response(response.body, {status:response.status, statusText:response.statusText, headers});
    }));
  });
} else if (!window.crossOriginIsolated && window.isSecureContext && navigator.serviceWorker) {
  // The first visit loads once more, straight away; later than that it waits for the next visit, so no work is interrupted.
  const start = performance.now(), key = 'bide.isolated';
  navigator.serviceWorker.register('/isolate.js', {scope:'/'}).then(() => navigator.serviceWorker.ready).then(() => {
    try { if (sessionStorage.getItem(key) || performance.now() - start > 2500) return; sessionStorage.setItem(key, '1'); } catch { return; }
    location.reload();
  }).catch(() => {});
}
