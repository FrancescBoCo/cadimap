// Tots els camins i senders de Catalunya (OpenStreetMap), dibuixats com les marques de pintura:
// GR vermell i blanc, PR groc i blanc, trams compartits groc i vermell, i la resta en lila.
// Es demanen només quan s'activa el botó i queden desats al dispositiu.
const LIMITS_CAT = [0.15, 40.5, 3.35, 42.9];
const ZOOM_CAMINS = 12; // per sota, les dades encara no porten tots els camins
const ZOOM_MARQUES = 10;
const CEL = 0.5; // els senders senyalitzats es demanen per quadrícules de mig grau
const LILA = '#8a3ffc';
let senders = false;
const cel·les = new Map(); // nom -> trams
let carregant = 0, fallades = new Map(), etiquetes = [], cua = Promise.resolve();

/* ---------- Dades dels senders senyalitzats (Overpass) ---------- */
const nomCel = ([i, j]) => `${i}-${j}`;
const clauCel = c => new URL(`senders-cel-${nomCel(c)}.json`, location.href).href;
function cel·lesDe([o, s, e, n]) {
  const out = [];
  o = Math.max(o, LIMITS_CAT[0]); s = Math.max(s, LIMITS_CAT[1]); e = Math.min(e, LIMITS_CAT[2]); n = Math.min(n, LIMITS_CAT[3]);
  for (let i = Math.floor(o / CEL); i * CEL < e; i++) for (let j = Math.floor(s / CEL); j * CEL < n; j++) out.push([i, j]);
  return out;
}

async function baixaCel([i, j], signal) {
  const b = [j * CEL, i * CEL, (j + 1) * CEL, (i + 1) * CEL].join();
  const q = `[out:json][timeout:90];relation["route"="hiking"]["network"~"^(iwn|nwn|rwn|lwn)$"](${b})->.r;way(r.r)(${b});out geom qt;.r out body qt;`;
  const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: q }), signal });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j2 = await r.json();
  if (j2.remark) throw new Error(j2.remark); // resposta incompleta
  // De cada camí: si hi passa algun GR, algun PR, i quins noms porta
  const marques = new Map();
  for (const rel of j2.elements.filter(e => e.type === 'relation')) {
    const ref = rel.tags.ref || '', gr = /^GR/i.test(ref), pr = /^PR/i.test(ref);
    for (const m of rel.members) {
      if (m.type !== 'way') continue;
      const v = marques.get(m.ref) || { gr: false, pr: false, ref: '' };
      v.gr ||= gr; v.pr ||= pr;
      if (ref && (!v.ref || gr)) v.ref = ref;
      marques.set(m.ref, v);
    }
  }
  return j2.elements.filter(e => e.type === 'way' && e.geometry).map(w => {
    const v = marques.get(w.id) || { gr: false, pr: false, ref: '' };
    return { type: 'Feature', id: w.id, properties: { marca: v.gr ? (v.pr ? 'grpr' : 'gr') : v.pr ? 'pr' : 'altre', ref: v.ref },
      geometry: { type: 'LineString', coordinates: w.geometry.map(p => [+p.lon.toFixed(5), +p.lat.toFixed(5)]) } };
  });
}

// Primer el que hi ha desat al dispositiu; si no, la xarxa
async function obteCel(c, signal) {
  const nom = nomCel(c);
  if (cel·les.has(nom)) return;
  const m = await memoria(), desat = m && await m.match(clauCel(c));
  if (desat) return void cel·les.set(nom, await desat.json());
  const trams = await baixaCel(c, signal);
  cel·les.set(nom, trams);
  await m?.put(clauCel(c), new Response(JSON.stringify(trams), { headers: { 'Content-Type': 'application/json' } }));
}

// Per a la descàrrega d'una zona: totes les quadrícules que toca, d'una en una
async function baixaMarcats(limits, signal) {
  const m = await memoria();
  for (const c of cel·lesDe(limits)) {
    await obteCel(c, signal);
    if (!await m.match(clauCel(c))) await m.put(clauCel(c), new Response(JSON.stringify(cel·les.get(nomCel(c)))));
  }
  pintaMarcats();
}

function carregaMarcats() {
  if (!senders || map.getZoom() < ZOOM_MARQUES) return;
  const v = map.getBounds();
  const falten = cel·lesDe([v.getWest(), v.getSouth(), v.getEast(), v.getNorth()])
    .filter(c => !cel·les.has(nomCel(c)) && !(Date.now() - fallades.get(nomCel(c)) < 30000)).slice(0, 4);
  if (!falten.length || carregant) return;
  carregant = falten.length; avisSenders();
  cua = cua.then(async () => {
    for (const c of falten) {
      try { await obteCel(c); pintaMarcats(); }
      catch (e) { fallades.set(nomCel(c), Date.now()); console.warn('Senders no disponibles', e); }
      carregant--;
    }
    avisSenders();
  });
}

/* ---------- Capes ---------- */
function capesSenders() {
  if (map.getSource('camins')) return;
  map.addSource('camins', { type: 'vector', tiles: ['cadi://camins/{z}/{x}/{y}'], minzoom: 11, maxzoom: 14, bounds: LIMITS_CAT,
    attribution: '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://openmaptiles.org" target="_blank" rel="noopener">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' });
  map.addSource('marcats', { type: 'geojson', data: buit });
  const ample = (a, b) => ['interpolate', ['linear'], ['zoom'], 10, a, 17, b];
  const linia = (capa, paint) => map.addLayer({ type: 'line', layout: { 'line-join': 'round' }, paint, ...capa }, 'vora');
  linia({ id: 'camins', source: 'camins', 'source-layer': 'transportation', minzoom: ZOOM_CAMINS - 1,
    filter: ['match', ['get', 'class'], ['path', 'track'], true, false] },
    { 'line-color': LILA, 'line-width': ample(1, 3), 'line-opacity': .55, 'line-dasharray': [3, 2] });
  const marca = filtre => ({ source: 'marcats', filter: ['match', ['get', 'marca'], filtre, true, false] });
  linia({ id: 'sender-altre', ...marca(['altre']) }, { 'line-color': LILA, 'line-width': ample(1.6, 4), 'line-opacity': .65, 'line-dasharray': [3, 2] });
  // Fons seguit d'un color i ratlles de l'altre
  linia({ id: 'sender-fons', ...marca(['gr', 'pr', 'grpr']) },
    { 'line-color': ['match', ['get', 'marca'], 'grpr', '#f5c400', '#ffffff'], 'line-width': ample(2.6, 6), 'line-opacity': .65 });
  linia({ id: 'sender-ratlles', ...marca(['gr', 'pr', 'grpr']) },
    { 'line-color': ['match', ['get', 'marca'], 'pr', '#f5c400', '#e0191e'], 'line-width': ample(2.6, 6), 'line-opacity': .75, 'line-dasharray': [2, 2] });
}
const CAPES_SENDERS = ['camins', 'sender-altre', 'sender-fons', 'sender-ratlles'];

function pintaMarcats() {
  if (!map.getSource('marcats')) return;
  const trams = new Map();
  for (const l of cel·les.values()) for (const f of l) trams.set(f.id, f);
  map.getSource('marcats').setData({ type: 'FeatureCollection', features: [...trams.values()] });
  etiquetaMarcats();
}

// El nom (GR 150, PR-C 124…) damunt d'un punt visible de cada sender
function etiquetaMarcats() {
  etiquetes.forEach(m => m.remove()); etiquetes = [];
  if (!senders || map.getZoom() < ZOOM_CAMINS) return;
  const vista = map.getBounds(), fets = new Set(), max = esMobil() ? 6 : 12;
  for (const l of cel·les.values()) for (const f of l) {
    const { ref, marca } = f.properties;
    if (fets.size >= max) return;
    if (!ref || marca === 'altre' || fets.has(ref)) continue;
    const p = f.geometry.coordinates.find(p => vista.contains(p));
    if (!p) continue;
    fets.add(ref);
    etiquetes.push(new maplibregl.Marker({ element: el('div', { className: 'ref', textContent: ref }), anchor: 'bottom' }).setLngLat(p).addTo(map));
  }
}

function avisSenders() {
  const z = map.getZoom();
  $('#send-avis').textContent = !senders ? '' : carregant ? 'Carregant els senders…'
    : z < ZOOM_MARQUES ? 'Apropa’t per veure els senders'
    : !navigator.onLine ? 'Sense connexió: només el que has descarregat'
    : fallades.size && [...fallades.values()].some(t => Date.now() - t < 30000) ? 'No s’han pogut carregar els GR i PR. Torna-ho a provar.'
    : z < ZOOM_CAMINS ? 'Apropa’t per veure tots els camins' : '';
}
$('#bsend').onclick = () => {
  if (!map.getLayer('vora')) return;
  senders = !senders;
  $('#bsend').setAttribute('aria-pressed', senders);
  if (senders) { fallades.clear(); capesSenders(); }
  for (const id of CAPES_SENDERS) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', senders ? 'visible' : 'none');
  carregaMarcats(); etiquetaMarcats(); avisSenders();
};
map.on('zoomend', avisSenders);
map.on('moveend', () => { carregaMarcats(); etiquetaMarcats(); });
addEventListener('online', avisSenders);
addEventListener('offline', avisSenders);
