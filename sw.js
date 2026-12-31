// Desa la web al dispositiu perquè s'obri sense cobertura. Puja la versió quan canviïs fitxers.
const VERSIO = 'cadi-web-v64';
const FITXERS = ['./', 'index.html', 'estil.css', 'dades.js', 'contorns.js', 'app.js', 'camina.js', 'senders.js', 'capes.js', 'manifest.webmanifest',
  'vendor/maplibre-gl.js', 'vendor/maplibre-gl.css', 'vendor/fflate.js', 'vendor/shp.min.js',
  'icones/camins-192.png', 'icones/camins-180.png', 'icones/camins-32.png', 'icones/icona.svg', 'icones/camins-512.png', 'rutes/rutes.json', 'punts.json', 'pobles.json', 'municipis.json', 'portada.js'];
self.addEventListener('install', e => e.waitUntil(
  caches.open(VERSIO).then(c => c.addAll(FITXERS)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('cadi-web-') && n !== VERSIO).map(n => caches.delete(n))))
    .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  // Primer la xarxa (per rebre canvis); sense cobertura, la còpia desada
  e.respondWith((async () => {
    const c = await caches.open(VERSIO);
    try {
      const r = await fetch(e.request, { cache: 'no-cache', signal: AbortSignal.timeout(4000) });
      if (r.ok) c.put(e.request, r.clone());
      return r;
    } catch (err) {
      const desat = await c.match(e.request, { ignoreSearch: true });
      if (desat) return desat;
      throw err;
    }
  })());
});
