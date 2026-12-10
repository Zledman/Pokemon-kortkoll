// Service worker: appen startar även utan nät, och kortbilder sparas för snabbare laddning.
const V = 'kortkoll-v5';
const SHELL = ['./', 'index.html', 'styles.css?v=5', 'app.js?v=5', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V && k !== 'kortkoll-img' && k !== 'kortkoll-ocr').map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Egna filer: nätet först så uppdateringar syns direkt, cache som reserv.
  // Textigenkänningen (stora filer som aldrig ändras): cache först.
  if (u.origin === location.origin && u.pathname.includes('/vendor/')) {
    e.respondWith(caches.open('kortkoll-ocr').then(async c => { const hit = await c.match(e.request); if (hit) return hit; const r = await fetch(e.request); if (r.ok) c.put(e.request, r.clone()); return r; }));
    return;
  }
  if (u.origin === location.origin) {
    e.respondWith(fetch(e.request, { cache: 'no-store' }).then(r => { const c = r.clone(); caches.open(V).then(x => x.put(e.request, c)); return r; })
      .catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
    return;
  }
  // Kortbilder: cache först.
  if (/images\.pokemontcg\.io|assets\.tcgdex\.net/.test(u.host)) {
    e.respondWith(caches.open('kortkoll-img').then(async c => {
      const hit = await c.match(e.request); if (hit) return hit;
      const r = await fetch(e.request); if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r;
    }));
  }
  // Priser och växelkurs går alltid direkt mot nätet.
});
