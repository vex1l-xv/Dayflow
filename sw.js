/* Dayflow service worker.
   Only same-origin files are handled here. Firebase / Google / CDN requests (gstatic, googleapis, firebaseapp.com,
   cdnjs) are cross-origin and are never intercepted or cached, so sign-in and Firestore sync always talk to the network directly.

   Updates: a new version installs in the background and then WAITS. The page shows "Update available — Reload"
   and, when the user taps Reload, posts { type: 'SKIP_WAITING' } so the new worker takes over. Nothing reloads by itself. */
const CACHE = 'dayflow-v8';
const ASSETS = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png', './icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  /* cache:'reload' bypasses the HTTP cache so a fresh install never precaches a stale copy of index.html */
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, {cache: 'reload'})))));
  /* no skipWaiting() here: the page asks for it (see the message handler) once the user taps Reload */
});
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('dayflow-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener('message', e => {
  if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;   // leave every cross-origin request alone
  // the manifest is always network first: a stale cached copy keeps old theme/background colours alive in installed apps
  if (new URL(req.url).pathname.endsWith('/manifest.webmanifest')) {
    e.respondWith(
      fetch(req, {cache: 'no-cache'}).then(res => {
        if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
        return res;
      }).catch(() => caches.open(CACHE).then(c => c.match(req)))
    );
    return;
  }
  // pages: network first so updates arrive; fall back to the cached app shell when offline
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(res => {
        if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then(c => c.put('./index.html', copy)); }
        return res;
      }).catch(() => caches.open(CACHE).then(c => c.match('./index.html').then(hit => hit || c.match('./'))))
    );
    return;
  }
  e.respondWith(caches.open(CACHE).then(c => c.match(req).then(hit => hit || fetch(req).then(res => {
    if (res.ok && res.type === 'basic') { const copy = res.clone(); c.put(req, copy); }
    return res;
  }))));
});
