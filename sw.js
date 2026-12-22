/* Dayflow service worker.
   Only same-origin files are handled here. Firebase / Google / CDN requests (gstatic, googleapis, firebaseapp.com,
   cdnjs) are cross-origin and are never intercepted or cached, so sign-in and Firestore sync always talk to the network directly.

   Updates: a new version installs in the background and then WAITS. The page shows "Update available — Reload"
   and, when the user taps Reload, posts { type: 'SKIP_WAITING' } so the new worker takes over. Nothing reloads by itself.

   User-picked media (profile photo, banner, MP4 background) is cached in IndexedDB on the device and is rendered from blob: URLs.
   It never goes through the network or Cache Storage, and must never be listed in ASSETS. Range requests and partial (206)
   responses are never cached either, so video seeking and streaming always go straight to the browser. */
const CACHE = 'dayflow-v16';
const ASSETS = ['./', './index.html', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png', './icons/apple-touch-icon.png'];
/* bundled decorative image: cached best-effort so a missing file can never block installation */
const OPTIONAL = ['./cover.jpg'];

const isMedia = req => req.destination === 'video' || req.destination === 'audio' || /\.(mp4|m4v|mov|webm|mp3|m4a|ogg)(\?|#|$)/i.test(req.url);
/* only complete, same-origin 200 responses go into Cache Storage (never 206 / Content-Range partials) */
const cacheable = res => !!res && res.status === 200 && res.type === 'basic' && !res.headers.has('content-range');
const store = (c, key, res) => { try { c.put(key, res).catch(() => {}); } catch (e) {} };

self.addEventListener('install', e => {
  /* cache:'reload' bypasses the HTTP cache so a fresh install never precaches a stale copy of index.html */
  e.waitUntil(
    caches.open(CACHE).then(c =>
      c.addAll(ASSETS.map(u => new Request(u, {cache: 'reload'})))
        .then(() => Promise.all(OPTIONAL.map(u => c.add(new Request(u, {cache: 'reload'})).catch(() => {}))))
    )
  );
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
  if (req.headers.has('range') || isMedia(req)) return;                              // media and partial requests: browser handles them, nothing is cached
  // pages: network first so updates arrive; fall back to the cached app shell when offline
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(res => {
        if (cacheable(res)) { const copy = res.clone(); caches.open(CACHE).then(c => store(c, './index.html', copy)).catch(() => {}); }
        return res;
      }).catch(() => caches.open(CACHE).then(c => c.match('./index.html').then(hit => hit || c.match('./'))))
    );
    return;
  }
  e.respondWith(caches.open(CACHE).then(c => c.match(req).then(hit => hit || fetch(req).then(res => {
    if (cacheable(res)) store(c, req, res.clone());
    return res;
  }))));
});
