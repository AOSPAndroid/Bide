// Static hosts that cannot send the headers of `_headers` (GitHub Pages): a
// service worker adds them to the editor and its workers, so the engines may
// use several processor threads. Where the headers are sent, this does nothing.
if (typeof document === 'undefined') {
  self.addEventListener('install', () => self.skipWaiting());
  self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
  self.addEventListener('fetch', event => {
    const {request} = event, url = new URL(request.url);
    if (url.origin !== self.location.origin || !(request.mode === 'navigate' && /^\/app(\/|$)/.test(url.pathname) || request.destination === 'worker')) return;
    event.respondWith(fetch(request).then(response => {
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
