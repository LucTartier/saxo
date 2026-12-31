// Partitions hors ligne : réseau d'abord (jamais d'ancienne version quand on est connecté), cache en secours
const CACHE = 'partitions-v1';
const CDN = 'https://cdnjs.cloudflare.com/ajax/libs/';
const LIBS = { 'lib/pdf.min.js': CDN + 'pdf.js/3.11.174/pdf.min.js', 'lib/pdf.worker.min.js': CDN + 'pdf.js/3.11.174/pdf.worker.min.js', 'lib/pdf-lib.min.js': CDN + 'pdf-lib/1.17.1/pdf-lib.min.js' };
const bare = url => url.split(/[?#]/)[0];
async function store(url, res) { if (res.ok || res.type === 'opaque') await (await caches.open(CACHE)).put(bare(url), res); }
async function grab(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (res.status === 404) await (await caches.open(CACHE)).delete(bare(url));     // fichier supprimé : on l'oublie
  else await store(url, res.clone());
  return res;
}
self.addEventListener('install', e => {
  const base = f => new URL(f, self.registration.scope).href;
  e.waitUntil(Promise.all([
    ...['./', 'index.html', 'help.html', 'Partitions/index.json'].map(f => grab(base(f)).catch(() => {})),
    ...Object.entries(LIBS).map(([f, cdn]) => grab(base(f)).then(r => { if (!r.ok) return grab(cdn); }).catch(() => {}))
  ]).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('message', e => {       // au démarrage : remet à jour les partitions gardées
  if (e.data !== 'refresh') return;
  e.waitUntil((async () => {
    for (const q of await (await caches.open(CACHE)).keys())
      if (q.url.startsWith(self.registration.scope + 'Partitions/')) await grab(q.url).catch(() => {});
  })());
});
self.addEventListener('fetch', e => {
  const q = e.request, url = q.url;
  if (q.method !== 'GET') return;
  const own = url.startsWith(self.registration.scope), lib = url.startsWith(CDN) || (own && url.includes('/lib/'));
  if (!own && !lib) return;                   // l'API GitHub passe toujours par le réseau
  e.respondWith((async () => {
    const saved = await caches.match(bare(url));
    if (lib && saved) return saved;           // bibliothèques : versions fixes
    if (lib) { const res = await fetch(q); e.waitUntil(store(url, res.clone())); return res; }
    const net = grab(url);
    if (!saved) return net;
    e.waitUntil(net.catch(() => {}));
    const slow = new Promise(ok => setTimeout(() => ok(saved.clone()), 5000));    // réseau très lent : copie gardée
    return Promise.race([net.then(r => r.ok || r.status === 404 ? r : saved), slow]).catch(() => saved);
  })());
});
