'use strict';
const $ = s => document.querySelector(s);
const ICGC = 'https://geoserveis.icgc.cat/servei/catalunya/';
const CAPES = {
  topo: (z, x, y) => `${ICGC}mapa-base/wmts/topografic/MON3857NW/${z}/${x}/${y}.png`,
  orto: (z, x, y) => `${ICGC}mapa-base/wmts/orto/MON3857NW/${z}/${x}/${y}.png`,
  dem: (z, x, y) => `${ICGC}contextmaps-terreny-5m-rgb/wmts/${z}/${x}/${y}.png`,
  camins: (z, x, y) => `https://tiles.openfreemap.org/planet/desat/${z}/${x}/${y}.pbf`
};
const MEMORIA = 'cadi-mapes-v1';
const PARC = [1.40, 42.17, 2.04, 42.40];
// Portada: sense zona a l'adreça es trien les zones; amb #cadi, #costa o #aigues s'entra al mapa
const ZONES = {
  cadi: { nom: 'Cadí Moixeró' },
  costa: { nom: 'Costa Brava', limits: [[2.75, 41.65], [3.35, 42.45]] },
  aigues: { nom: 'Aigüestortes', limits: [[.76, 42.49], [1.1, 42.65]], web: 'https://parcsnaturals.gencat.cat/ca/xarxa-de-parcs/aiguestortes/' },
  delta: { nom: 'Delta de l’Ebre', limits: [[.58, 40.54], [.89, 40.81]] },
  garrotxa: { nom: 'La Garrotxa', limits: [[2.44, 42.05], [2.63, 42.24]] },
  montserrat: { nom: 'Montserrat', limits: [[1.75, 41.56], [1.87, 41.64]] }
};
const zona = () => Object.hasOwn(ZONES, location.hash.slice(1)) ? location.hash.slice(1) : null;
// Zones que encara no tenen rutes
const senseRutes = () => !!ZONES[zona()]?.limits;
function portada() {
  const z = zona();
  document.getElementById('portada').hidden = !!z;
  if (!z) return;
  document.querySelector('.marca span').textContent = ZONES[z].nom;
  document.body.classList.toggle('sense-rutes', senseRutes());
  document.getElementById('aviat-web').hidden = !ZONES[z].web;
  if (ZONES[z].web) document.getElementById('aviat-web').href = ZONES[z].web;
}
portada();
let zonaOberta = zona();
addEventListener('hashchange', () => {
  portada(); atura();
  const z = zona();
  if (!z || z === zonaOberta) return;
  zonaOberta = z;
  if (actual) $('#enrere').click();
  vesAZona();
});
// Els límits només orienten a la vista general: desapareixen en apropar-se un nivell
function amagaContornAprop() {
  const punts = (CONTORNS[zona()] || []).flat();
  if (!punts.length || !map.getLayer('contorn')) return;
  const x = punts.map(p => p[0]), y = punts.map(p => p[1]);
  const vista = map.cameraForBounds([[Math.min(...x), Math.min(...y)], [Math.max(...x), Math.max(...y)]], { padding: marge() });
  if (vista) for (const id of ['vel', 'contorn-fons', 'contorn', 'contorn-aprox']) map.setLayerZoomRange(id, 0, vista.zoom + 1);
}
function vesAZona() {
  map.getSource('contorn')?.setData(contorn(zona()));
  amagaContornAprop();
  pinta();
  const l = ZONES[zona()]?.limits;
  if (l) map.fitBounds(l, { padding: marge(), pitch: 0, bearing: 0, duration: 0 });
  else enquadra(rutes, { duration: 0 });
}
// Color de cada ruta segons la dificultat
const COLORS = { 'Molt fàcil': '#1a9641', 'Fàcil': '#1a9641', 'Moderada': '#f2c500', 'Exigent': '#f57c00', 'Molt exigent': '#d7191c' };

// El relleu de l'ICGC s'acaba a la frontera: Andorra i França s'omplen amb Terrain Tiles (dades obertes)
const RELLEU_MON = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;
const clau = (capa, z, x, y) => CAPES[capa](z, x, y) + (capa === 'dem' ? '?relleu=2' : '');

// OpenFreeMap publica les dades amb un número de versió a l'adreça, que canvia sovint
let plantillaCamins = null;
async function adreca(capa, z, x, y, signal) {
  if (capa !== 'camins') return CAPES[capa](z, x, y);
  plantillaCamins ||= fetch('https://tiles.openfreemap.org/planet', { signal }).then(r => r.json()).then(j => j.tiles[0])
    .catch(e => { plantillaCamins = null; throw e; });
  return (await plantillaCamins).replace('{z}', z).replace('{x}', x).replace('{y}', y);
}

async function pixels(buf, mida) {
  const img = await createImageBitmap(new Blob([buf]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const cv = new OffscreenCanvas(mida || img.width, mida || img.height), g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  return { cv, g, img: g.getImageData(0, 0, cv.width, cv.height), w: img.width };
}

async function completaRelleu(buf, z, x, y, signal) {
  const icgc = buf && await pixels(buf);
  const n = icgc ? icgc.cv.width : 512, d = icgc?.img.data;
  const buida = i => !d || -10000 + (d[i] * 65536 + d[i + 1] * 256 + d[i + 2]) * 0.1 < -100;
  let falten = !d;
  for (let i = 0; d && i < d.length && !falten; i += 4) falten = buida(i);
  if (!falten) return buf;
  const r = await fetch(RELLEU_MON(z, x, y), { signal });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const mon = await pixels(await r.arrayBuffer()), m = mon.w, s = mon.img.data;
  const h = (px, py) => { const i = (py * m + px) * 4; return s[i] * 256 + s[i + 1] + s[i + 2] / 256 - 32768; };
  const cv = icgc ? icgc.cv : new OffscreenCanvas(n, n), g = icgc ? icgc.g : cv.getContext('2d');
  const out = icgc ? icgc.img : g.createImageData(n, n);
  for (let py = 0; py < n; py++) for (let px = 0; px < n; px++) {
    const i = (py * n + px) * 4;
    if (!buida(i)) continue;
    const fx = Math.max(0, Math.min(m - 1, (px + 0.5) * m / n - 0.5)), fy = Math.max(0, Math.min(m - 1, (py + 0.5) * m / n - 0.5));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(m - 1, x0 + 1), y1 = Math.min(m - 1, y0 + 1), u = fx - x0, t = fy - y0;
    const alt = (h(x0, y0) * (1 - u) + h(x1, y0) * u) * (1 - t) + (h(x0, y1) * (1 - u) + h(x1, y1) * u) * t;
    const v = Math.round((alt + 10000) * 10);
    out.data[i] = v >> 16; out.data[i + 1] = (v >> 8) & 255; out.data[i + 2] = v & 255; out.data[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  return (await cv.convertToBlob({ type: 'image/png' })).arrayBuffer();
}

/* ---------- Tessel·les: primer la memòria del dispositiu, després la xarxa ---------- */
async function memoria() { try { return await caches.open(MEMORIA); } catch { return null; } }

async function ampliaAntecessor(c, capa, z, x, y) {
  for (let n = 1; n <= 6 && z - n >= 0; n++) {
    const r = await c.match(clau(capa, z - n, x >> n, y >> n));
    if (!r) continue;
    const img = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const mida = img.width / 2 ** n;
    const cv = new OffscreenCanvas(img.width, img.height), g = cv.getContext('2d');
    g.imageSmoothingEnabled = capa !== 'dem'; // el relleu codificat no es pot interpolar
    g.drawImage(img, (x % 2 ** n) * mida, (y % 2 ** n) * mida, mida, mida, 0, 0, img.width, img.height);
    return (await cv.convertToBlob({ type: 'image/png' })).arrayBuffer();
  }
  return null;
}

async function tessella(capa, z, x, y, signal) {
  const k = clau(capa, z, x, y), c = await memoria();
  const desat = c && await c.match(k);
  if (desat) return desat.arrayBuffer();
  try {
    let buf = null;
    try {
      const r = await fetch(await adreca(capa, z, x, y, signal), { signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      buf = await r.arrayBuffer();
    } catch (e) {
      if (capa !== 'dem' || signal?.aborted) throw e;
    }
    if (capa === 'dem') buf = await completaRelleu(buf, z, x, y, signal);
    if (c) c.put(k, new Response(buf.slice(0), { headers: { 'Content-Type': 'image/png' } })).catch(() => {});
    return buf;
  } catch (e) {
    const alt = c && capa !== 'camins' && await ampliaAntecessor(c, capa, z, x, y);
    if (alt) return alt;
    throw e;
  }
}
maplibregl.addProtocol('cadi', async (params, ab) => {
  const [capa, z, x, y] = params.url.slice(7).split('/');
  return { data: await tessella(capa, +z, +x, +y, ab.signal) };
});

/* ---------- Altitud a partir del model del terreny ---------- */
const reixes = new Map();
const tx = (lon, z) => (lon + 180) / 360 * 2 ** z;
const ty = (lat, z) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * 2 ** z;
async function altitud(lon, lat) {
  const z = 13, fx = tx(lon, z), fy = ty(lat, z), x = Math.floor(fx), y = Math.floor(fy), k = x + '/' + y;
  if (!reixes.has(k)) reixes.set(k, (async () => {
    const buf = await tessella('dem', z, x, y);
    const img = await createImageBitmap(new Blob([buf]), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const g = new OffscreenCanvas(img.width, img.height).getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    return g.getImageData(0, 0, img.width, img.height);
  })().catch(() => { setTimeout(() => reixes.delete(k), 5000); return null; }));
  const d = await reixes.get(k);
  if (!d) return null;
  const i = (Math.floor((fy - y) * d.height) * d.width + Math.floor((fx - x) * d.width)) * 4;
  const h = -10000 + (d.data[i] * 65536 + d.data[i + 1] * 256 + d.data[i + 2]) * 0.1;
  return h > -100 && h < 4000 ? h : null;
}

/* ---------- Mapa ---------- */
const raster = capa => ({ type: 'raster', tiles: [`cadi://${capa}/{z}/{x}/{y}`], tileSize: 256, maxzoom: 17,
  attribution: '© <a href="https://www.icgc.cat" target="_blank" rel="noopener">Institut Cartogràfic i Geològic de Catalunya</a> (CC BY 4.0)' });
const buit = { type: 'FeatureCollection', features: [] };
// Delimita al mapa la zona triada: contorn i, fora del parc, un vel suau
function contorn(z) {
  const features = [], mon = [[-10, 30], [15, 30], [15, 55], [-10, 55], [-10, 30]];
  const anelles = (CONTORNS[z] || []).map(l => [...l, l[0]]);
  for (const anella of anelles) features.push({ type: 'Feature', properties: { tipus: 'vora', aprox: z === 'costa' }, geometry: { type: 'LineString', coordinates: anella } });
  if (anelles.length && z !== 'costa') features.push({ type: 'Feature', properties: { tipus: 'vel' }, geometry: { type: 'Polygon', coordinates: [mon, ...anelles] } });
  return { type: 'FeatureCollection', features };
}
const map = new maplibregl.Map({
  container: 'mapa', center: [1.72, 42.285], zoom: 11.2, minZoom: 8, maxZoom: 19.5, maxPitch: 85,
  maxBounds: [[-0.2, 40.2], [3.8, 43.1]], attributionControl: { compact: true },
  style: {
    version: 8,
    sky: { 'sky-color': '#8fc0ea', 'horizon-color': '#e8f1f8', 'fog-color': '#dfe8ee', 'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 0.75 },
    sources: {
      topo: raster('topo'), orto: raster('orto'),
      dem: { type: 'raster-dem', tiles: ['cadi://dem/{z}/{x}/{y}'], tileSize: 512, maxzoom: 13, encoding: 'mapbox',
        attribution: '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Relleu exterior: Terrain Tiles</a>' },
      // Amb internet: foto aèria i malla del relleu més detallades. Sense, les normals, que són les descarregades
      'orto-hd': { ...raster('orto'), tileSize: 128, maxzoom: 19 },
      'dem-hd': { type: 'raster-dem', tiles: ['cadi://dem/{z}/{x}/{y}'], tileSize: 256, maxzoom: 13, encoding: 'mapbox' },
      rutes: { type: 'geojson', data: buit },
      contorn: { type: 'geojson', data: contorn(zona()) }
    },
    layers: [
      { id: 'topo', type: 'raster', source: 'topo' },
      { id: 'orto', type: 'raster', source: 'orto', layout: { visibility: 'none' } },
      { id: 'orto-hd', type: 'raster', source: 'orto-hd', layout: { visibility: 'none' } },
      { id: 'vel', type: 'fill', source: 'contorn', filter: ['==', ['get', 'tipus'], 'vel'], paint: { 'fill-color': '#1f3d2b', 'fill-opacity': .16 } },
      { id: 'contorn-fons', type: 'line', source: 'contorn', filter: ['==', ['get', 'tipus'], 'vora'], layout: { 'line-join': 'round' }, paint: { 'line-color': '#fff', 'line-width': 6, 'line-opacity': .85 } },
      { id: 'contorn', type: 'line', source: 'contorn', filter: ['all', ['==', ['get', 'tipus'], 'vora'], ['!', ['get', 'aprox']]], layout: { 'line-join': 'round' }, paint: { 'line-color': '#1f5c36', 'line-width': 3 } },
      { id: 'contorn-aprox', type: 'line', source: 'contorn', filter: ['all', ['==', ['get', 'tipus'], 'vora'], ['get', 'aprox']], paint: { 'line-color': '#1f5c36', 'line-width': 3, 'line-dasharray': [2, 2] } },
      { id: 'vora', type: 'line', source: 'rutes', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#fff', 'line-width': 6, 'line-opacity': .8 } },
      { id: 'linia', type: 'line', source: 'rutes', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': 3.5 } }
    ]
  }
});
map.on('load', () => amagaContornAprop());
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right');
map.addControl(new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true, showUserHeading: true }), 'top-right');
if (!matchMedia('(max-width:700px), (pointer:coarse)').matches) map.addControl(new maplibregl.ScaleControl(), 'bottom-right');

let preparat = new Promise(ok => map.once('style.load', ok));
let rutes = [], actual = null, marcadors = [];

// Alta definició només amb internet i si el mòbil no demana estalviar dades
const altaDefinicio = () => navigator.onLine && !navigator.connection?.saveData;
function relleu(si, exageracio = 1.25) {
  $('#b3d').setAttribute('aria-pressed', si);
  map.setTerrain(si ? { source: altaDefinicio() ? 'dem-hd' : 'dem', exaggeration: exageracio } : null);
}
$('#b3d').onclick = () => {
  const si = !map.getTerrain();
  relleu(si);
  map.easeTo({ pitch: si ? 62 : 0, bearing: si ? map.getBearing() : 0, duration: 900 });
};
function foto(si) {
  $('#borto').setAttribute('aria-pressed', si);
  // La normal es queda a sota: es veu mentre arriba la detallada i si la xarxa falla
  map.setLayoutProperty('orto', 'visibility', si ? 'visible' : 'none');
  map.setLayoutProperty('orto-hd', 'visibility', si && altaDefinicio() ? 'visible' : 'none');
  mostraPunts();
}
$('#borto').onclick = () => foto($('#borto').getAttribute('aria-pressed') !== 'true');
function canviXarxa() {
  if (map.getTerrain()) relleu(true, map.getTerrain().exaggeration);
  if (map.getLayer('orto-hd')) foto($('#borto').getAttribute('aria-pressed') === 'true');
}
addEventListener('online', canviXarxa);
addEventListener('offline', canviXarxa);

// El mateix criteri que a estil.css: un mòbil en vertical porta el panell a baix, encara que demani la web d'escriptori
const esMobil = () => matchMedia('(max-width:700px), (pointer:coarse) and (orientation:portrait)').matches;
const marge = () => esMobil()
  ? { top: 70, left: 30, right: 50, bottom: $('#panell').offsetHeight + 20 }
  : { top: 60, left: $('#panell').offsetWidth + 40, right: 70, bottom: 40 };

/* ---------- Llista i fitxa ---------- */
const km = m => (m / 1000).toFixed(1).replace('.', ',') + ' km';
const hores = h => { const m = Math.round(h * 60); return m < 60 ? m + ' min' : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`; };
const numero = r => r.nom.match(/^\s*(?:ruta|itinerari)?\s*(\d{1,3})(?!\d)/i)?.[1];
const el = (tag, props = {}, ...fills) => { const e = Object.assign(document.createElement(tag), props); e.append(...fills); return e; };

function ordena() {
  rutes.sort((a, b) => a.nom.localeCompare(b.nom, 'ca', { numeric: true }));
  rutes.forEach((r, i) => { r.color = COLORS[r.dificultat] || '#666'; r.etiqueta = numero(r) || String(i + 1); });
}
// Cerca per número, per nom de la ruta o per poble (rutes que hi passen a prop)
let pobles = [], trobat = null, memo = { clau: null, l: [] };
const senseAccents = t => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const senseArticle = t => t.replace(/^(el|la|les|els|l) /, '');
function buscaPoble(q) {
  if (q.length < 2) return [];
  const exacte = pobles.filter(p => senseArticle(p.pla) === senseArticle(q));
  if (exacte.length) return exacte;
  if (q.length < 3) return [];
  const comencen = pobles.filter(p => senseArticle(p.pla).startsWith(senseArticle(q)));
  return new Set(comencen.map(p => p.nom)).size === 1 ? comencen : [];
}
const distanciaA = (r, llocs) => Math.min(...llocs.map(l => r.perfil.reduce((m, q) => Math.min(m, Dades.metres(l.p, q.p)), Infinity)));
// Rutes favorites, desades en aquest dispositiu
const CLAU_FAV = 'camins-favorits';
let favorits = new Set(), nomesFav = false;
try { favorits = new Set(JSON.parse(localStorage.getItem(CLAU_FAV)) || []); } catch { /* sense emmagatzematge */ }
function botoFav() {
  const si = !!actual && favorits.has(actual.id);
  $('#fav').setAttribute('aria-pressed', si);
  $('#fav').textContent = si ? '★ A favorites' : '☆ Desa a favorites';
}
function filtrades() {
  const q = senseAccents($('#cerca').value), f = $('#filtre').value, o = $('#ordre').value;
  const clau = [q, f, o, pobles.length, nomesFav, ...favorits, ...rutes.map(r => r.id)].join();
  if (clau === memo.clau) return memo.l.slice();
  let l = rutes.filter(r => (!f || r.dificultat === f) && (!nomesFav || favorits.has(r.id)));
  trobat = null;
  l.forEach(r => r.aProp = null);
  if (/^\d+$/.test(q)) l = l.filter(r => +r.etiqueta === +q);
  else if (q) {
    const mots = q.split(' '), pelNom = l.filter(r => { const n = senseAccents(r.nom); return mots.every(m => n.includes(m)); });
    const llocs = buscaPoble(q);
    if (llocs.length) {
      const d = new Map(l.map(r => [r, distanciaA(r, llocs)]));
      // Primer a 2 km; si no n'hi ha cap, s'eixampla fins a 5 km
      const radi = l.some(r => d.get(r) <= 2000) ? 2000 : 5000;
      const properes = l.filter(r => d.get(r) <= radi);
      properes.forEach(r => r.aProp = d.get(r));
      l = [...properes.sort((a, b) => a.aProp - b.aProp), ...pelNom.filter(r => !properes.includes(r))];
      trobat = { nom: llocs[0].nom, p: llocs[0].p, radi };
    } else l = pelNom;
  }
  if (o === 'dist') l.sort((a, b) => a.dist - b.dist);
  if (o === 'desn') l.sort((a, b) => a.puja - b.puja);
  memo = { clau, l };
  return l.slice();
}
// En cercar un poble, el mapa va cap a les rutes trobades i en marca el lloc
const marcaPoble = new maplibregl.Marker({ element: el('div', { className: 'ref v cercat' }), anchor: 'bottom', offset: [0, -20], opacityWhenCovered: '1' });
let esperaPoble = 0;
function mostraPoble() {
  clearTimeout(esperaPoble);
  marcaPoble.remove();
  filtrades();
  if (!trobat || actual) return;
  marcaPoble.getElement().textContent = trobat.nom;
  marcaPoble.setLngLat(trobat.p).addTo(map);
  esperaPoble = setTimeout(() => {
    const l = filtrades().filter(r => r.aProp != null);
    if (trobat && !actual) enquadra(l.length ? l : filtrades());
  }, 700);
}
async function carregaPobles() {
  try {
    const l = await (await fetch('pobles.json')).json();
    pobles = l.map(([nom, lon, lat]) => ({ nom, pla: senseAccents(nom), p: [lon, lat] }));
    if ($('#cerca').value) { pinta(); mostraPoble(); }
  } catch (e) { console.warn('Llista de pobles no disponible', e); }
}
// Color segons el pendent en el sentit del traçat (mitjana d'uns 100 m per evitar soroll del GPS)
const TRAMS = [[15, '#d7191c'], [9, '#f57c00'], [4, '#f2c500'], [-Infinity, '#1a9641']];
function colorPendent(r, d) {
  const a = aDistancia(r, Math.max(0, d - 50)), b = aDistancia(r, Math.min(r.dist, d + 50));
  const m = Math.min(r.dist, d + 50) - Math.max(0, d - 50);
  if (a.h == null || b.h == null || m <= 0) return r.color;
  const p = (b.h - a.h) / m * 100;
  return TRAMS.find(t => p > t[0])[1];
}
// Parteix la ruta oberta en trams d'un sol color
function tramsPendent(r) {
  const out = [];
  let k = 0;
  for (const s of r.segs) {
    let tram = null;
    for (let i = 1; i < s.length; i++) {
      const color = colorPendent(r, (r.perfil[k + i - 1].d + r.perfil[k + i].d) / 2);
      if (tram?.properties.color !== color) {
        tram = { type: 'Feature', properties: { id: r.id, color }, geometry: { type: 'LineString', coordinates: [r.perfil[k + i - 1].p] } };
        out.push(tram);
      }
      tram.geometry.coordinates.push(r.perfil[k + i].p);
    }
    k += s.length;
  }
  return out;
}
function badge(r) {
  const b = el('span', { className: 'num', textContent: r.etiqueta });
  b.style.background = r.color;
  if (r.color === '#f2c500') b.style.color = '#22201f';
  return b;
}
function pinta() {
  mostraPunts();
  const l = actual ? [actual] : filtrades();
  $('#llista').replaceChildren(...filtrades().map(r => el('li', {}, el('button', { onclick: () => tria(r) }, badge(r),
    el('span', {}, el('b', { textContent: (favorits.has(r.id) ? '★ ' : '') + r.nom }),
      el('small', { textContent: `${r.aProp == null ? '' : r.aProp < 100 ? 'passa pel poble · ' : (r.aProp < 1000 ? Math.round(r.aProp / 50) * 50 + ' m' : (r.aProp / 1000).toFixed(1).replace('.', ',') + ' km') + ' del poble · '}${km(r.dist)} · ${r.puja == null ? '' : '+' + Math.round(r.puja) + ' m · '}${r.dificultat}` }))))));
  $('#buit').hidden = rutes.length > 0;
  const n = filtrades().length;
  $('#recompte').textContent = !rutes.length ? '' : nomesFav && !favorits.size ? 'Encara no tens cap favorita: obre una ruta i toca «Desa a favorites».' : trobat ? `${n} rutes per «${trobat.nom}» (a menys de ${trobat.radi / 1000} km)` : `${n} de ${rutes.length} rutes`;
  map.setPaintProperty('linia', 'line-width', actual ? 5 : 3.5);
  map.setPaintProperty('vora', 'line-width', actual ? 8 : 6);
  pintaMapa();
}
// Per sota d'aquest zoom les rutes s'agrupen; per sobre es veuen les que són a la pantalla
const ZOOM_DETALL = 11.5;
// Punts repartits al llarg de la ruta: el 80 % han de ser dins de la zona visible
function aLaVista(r) {
  r.mostra ||= Array.from({ length: 40 }, (_, i) => aDistancia(r, r.dist * (i + .5) / 40).p);
  const { clientWidth: w, clientHeight: h } = map.getContainer(), m = marge();
  const x0 = esMobil() ? 0 : m.left - 20, y1 = esMobil() ? h - m.bottom + 20 : h;
  const limits = map.getBounds();
  return r.mostra.filter(p => {
    if (!limits.contains(p)) return false;
    const q = map.project(p);
    return q.x >= x0 && q.x <= w && q.y >= 0 && q.y <= y1;
  }).length >= 32;
}
function marcadorRuta(r) {
  const b = badge(r);
  b.title = r.nom;
  b.onclick = e => { e.stopPropagation(); tria(r); };
  return new maplibregl.Marker({ element: b }).setLngLat(r.perfil[0].p).addTo(map);
}
function marcadorGrup(g) {
  if (g.rutes.length === 1) return marcadorRuta(g.rutes[0]);
  const b = el('span', { className: 'grup', textContent: g.rutes.length, title: `${g.rutes.length} rutes` });
  const inicis = g.rutes.map(r => r.perfil[0].p);
  const centre = [0, 1].map(k => inicis.reduce((t, p) => t + p[k], 0) / inicis.length);
  b.onclick = e => { e.stopPropagation(); map.easeTo({ center: centre, zoom: Math.min(14, Math.max(ZOOM_DETALL + .1, map.getZoom() + 1.5)), padding: marge(), duration: 900 }); };
  return new maplibregl.Marker({ element: b }).setLngLat(centre).addTo(map);
}
let pintat = '';
function pintaMapa(siCanvia) {
  const detall = map.getZoom() >= ZOOM_DETALL;
  const l = senseRutes() ? [] : actual ? [actual] : detall ? filtrades().filter(aLaVista) : filtrades();
  // Agrupa els inicis que a la pantalla queden a menys de 55 píxels
  const grups = [];
  for (const r of l) {
    const xy = map.project(r.perfil[0].p);
    const g = !actual && !detall && grups.find(g => Math.hypot(g.x - xy.x, g.y - xy.y) < 55);
    g ? g.rutes.push(r) : grups.push({ x: xy.x, y: xy.y, rutes: [r] });
  }
  const clau = grups.map(g => g.rutes.map(r => r.id).join()).join('|');
  if (siCanvia && clau === pintat) return;
  pintat = clau;
  const linies = actual ? tramsPendent(actual) : !detall ? [] : l.map(r => ({
    type: 'Feature', properties: { id: r.id, color: r.color },
    geometry: { type: 'MultiLineString', coordinates: r.segs.map(s => s.map(p => [p[0], p[1]])) } }));
  map.getSource('rutes').setData({ type: 'FeatureCollection', features: linies });
  marcadors.forEach(m => m.remove());
  marcadors = grups.map(marcadorGrup);
}
map.on('moveend', () => { if (!actual && map.getSource('rutes')) pintaMapa(true); });
function enquadra(llista, opts = {}) {
  if (!llista.length) return;
  const b = new maplibregl.LngLatBounds();
  llista.forEach(r => r.perfil.forEach(q => b.extend(q.p)));
  const cam = map.cameraForBounds(b, { padding: marge(), maxZoom: 14.5 });
  if (!cam) return;
  // Amb la càmera inclinada cal allunyar-se una mica perquè la ruta hi càpiga sencera
  const p = map.getTerrain() ? 45 : 0;
  map.easeTo({ ...cam, zoom: cam.zoom - (p ? 0.45 : 0), pitch: p, duration: 900, ...opts });
}
// Previsió oficial de Meteocat (giny) del municipi més proper a l'inici de la ruta
let municipis = null;
async function temps(r) {
  const caixa = $('#temps');
  caixa.replaceChildren();
  if (!navigator.onLine) return caixa.append(el('p', { textContent: 'La previsió del temps necessita connexió.' }));
  try { municipis ||= await (await fetch('municipis.json')).json(); } catch { return; }
  if (actual !== r) return;
  const lluny = m => Dades.metres(r.perfil[0].p, [m[1], m[2]]);
  const [codi, , , nom] = municipis.reduce((a, b) => lluny(b) < lluny(a) ? b : a);
  caixa.replaceChildren(el('div', { className: 'giny' }, el('iframe', { title: `Previsió del temps a ${nom}`,
    src: `https://static-m.meteo.cat/ginys/municipal8d?location=${codi}&language=ca&color=2c3e50&tempFormat=%C2%BAC&target=_blank` })));
}
function tria(r) {
  atura(); actual = r;
  $('#vista-llista').hidden = true; $('#vista-ruta').hidden = false;
  $('#panell').classList.remove('plegat');
  $('#r-nom').textContent = r.nom;
  const d = [['Distància', km(r.dist)], ['Temps aproximat', hores(r.temps)],
    ['Desnivell +', r.puja == null ? '—' : Math.round(r.puja) + ' m'], ['Desnivell −', r.baixa == null ? '—' : Math.round(r.baixa) + ' m'],
    ['Altitud mín. i màx.', r.min == null ? '—' : `${Math.round(r.min)} – ${Math.round(r.max)} m`], [r.oficial ? 'Dificultat' : 'Dificultat orientativa', r.dificultat]];
  $('#r-dades').replaceChildren(...d.map(([t, v]) => el('div', {}, el('dt', { textContent: t }), el('dd', { textContent: v }))));
  pinta(); perfil(); relleu(true); temps(r); botoFav();
  // Sense connexió es manté el mapa topogràfic: la foto pot no estar descarregada
  if (navigator.onLine) foto(true);
  // Vista general de tota la ruta; la visualització només comença amb el botó
  enquadra([r], { duration: 1800 });
}
$('#fav').onclick = () => {
  favorits.has(actual.id) ? favorits.delete(actual.id) : favorits.add(actual.id);
  try { localStorage.setItem(CLAU_FAV, JSON.stringify([...favorits])); } catch { /* només fins que es tanqui */ }
  botoFav(); pinta();
};
$('#nomes-fav').onclick = () => {
  nomesFav = !nomesFav;
  $('#nomes-fav').setAttribute('aria-pressed', nomesFav);
  pinta(); enquadra(filtrades());
};
$('#enrere').onclick = () => {
  atura(); actual = null; punt.remove(); foto(false); if (map.getTerrain()) relleu(true);
  $('#vista-llista').hidden = false; $('#vista-ruta').hidden = true;
  pinta(); enquadra(rutes);
};
['#cerca', '#filtre', '#ordre'].forEach(s => $(s).addEventListener('input', pinta));
$('#cerca').addEventListener('input', mostraPoble);
$('#plega').onclick = () => $('#panell').classList.toggle('plegat');
map.on('click', 'linia', e => { const r = rutes.find(x => x.id === e.features[0].properties.id); if (r && r !== actual) tria(r); });
map.on('mouseenter', 'linia', () => map.getCanvas().style.cursor = 'pointer');
map.on('mouseleave', 'linia', () => map.getCanvas().style.cursor = '');

/* ---------- Perfil d'altitud ---------- */
const punt = new maplibregl.Marker({ element: el('div', { className: 'punt' }) });
function perfil(cursor) {
  const cv = $('#perfil'), w = cv.clientWidth, h = cv.clientHeight, k = devicePixelRatio || 1;
  if (!w || !actual) return;
  cv.width = w * k; cv.height = h * k;
  const g = cv.getContext('2d'); g.scale(k, k);
  const P = actual.perfil.filter(q => q.h != null);
  g.font = '12px system-ui'; g.fillStyle = '#6d6663';
  if (P.length < 2) return g.fillText('Sense dades d’altitud', 12, 24);
  const lo = actual.min - 20, hi = Math.max(actual.max + 20, lo + 100);
  const X = d => 6 + d / actual.dist * (w - 12), Y = v => h - 18 - (v - lo) / (hi - lo) * (h - 46);
  g.beginPath(); g.moveTo(X(P[0].d), h - 18);
  P.forEach(q => g.lineTo(X(q.d), Y(q.h)));
  g.lineTo(X(P.at(-1).d), h - 18);
  g.fillStyle = '#0000000d'; g.fill();
  g.lineWidth = 2.5; g.lineCap = 'round';
  P.forEach((q, i) => {
    if (!i) return;
    g.beginPath(); g.moveTo(X(P[i - 1].d), Y(P[i - 1].h)); g.lineTo(X(q.d), Y(q.h));
    g.strokeStyle = colorPendent(actual, (P[i - 1].d + q.d) / 2); g.stroke();
  });
  g.fillStyle = '#6d6663';
  g.fillText('0', 6, h - 5); g.textAlign = 'right'; g.fillText(km(actual.dist), w - 6, h - 5);
  if (cursor == null) return;
  // On som: quilòmetre i altitud, dins del mateix gràfic
  const alt = aDistancia(actual, cursor).h;
  g.fillStyle = '#22201f'; g.fillRect(X(cursor), 24, 1.5, h - 42);
  g.font = '600 13px system-ui'; g.textAlign = 'left';
  g.fillText(`${km(cursor)}${alt == null ? '' : ' · ' + Math.round(alt) + ' m d’altitud'}`, 8, 17);
}
function aDistancia(r, d) {
  const P = r.perfil;
  let a = 0, b = P.length - 1;
  while (b - a > 1) { const m = (a + b) >> 1; P[m].d <= d ? a = m : b = m; }
  const u = P[b].d > P[a].d ? Math.min(1, Math.max(0, (d - P[a].d) / (P[b].d - P[a].d))) : 0;
  return { p: [P[a].p[0] + (P[b].p[0] - P[a].p[0]) * u, P[a].p[1] + (P[b].p[1] - P[a].p[1]) * u],
    h: P[a].h == null || P[b].h == null ? null : P[a].h + (P[b].h - P[a].h) * u };
}
function marca(d) {
  const q = aDistancia(actual, d);
  punt.setLngLat(q.p).addTo(map);
  perfil(d);
}
const alPerfil = e => {
  if (!actual) return;
  atura();
  const b = $('#perfil').getBoundingClientRect();
  marca(Math.min(1, Math.max(0, (e.clientX - b.left - 6) / (b.width - 12))) * actual.dist);
};
$('#perfil').addEventListener('pointermove', alPerfil);
$('#perfil').addEventListener('pointerdown', alPerfil);
addEventListener('resize', () => perfil());

/* ---------- Vol 3D ---------- */
// Icones del botó: un camí entre dos punts, o les barres de pausa
const ICONA = {
  ruta: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="19" r="2.5"/><path d="M8.5 19H16a3.5 3.5 0 0 0 0-7H8a3.5 3.5 0 0 1 0-7h7.5"/><circle cx="18" cy="5" r="2.5"/></svg>',
  pausa: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5v14M15 5v14"/></svg>'
};
const botoVol = volant => { $('#vola').innerHTML = volant ? ICONA.pausa + 'Atura' : ICONA.ruta + 'Visualitza la ruta'; };
botoVol(false);
let vol = null;
function atura() {
  if (vol) { cancelAnimationFrame(vol.id); clearTimeout(vol.espera); map.stop(); map.setCenterClampedToGround(true); }
  vol = null; botoVol(false);
  map.setPadding({ top: 0, right: 0, bottom: 0, left: 0 });
}
const rumbCap = (a, b) => Math.atan2((b[0] - a[0]) * Math.cos(a[1] * Math.PI / 180), b[1] - a[1]) * 180 / Math.PI;
/* Vol a ras de ruta: la càmera va 25 m per damunt del camí i mira el que vindrà */
const ALCADA = 25, VELOCITAT_VOL = 60; // metres per sobre del terra i metres per segon a 1×
// Punt mitjà d'un tros de ruta: suavitza les ziga-zagues perquè la vista no tremoli
function mitjana(r, de, a) {
  let x = 0, y = 0;
  for (let i = 0; i <= 8; i++) { const p = aDistancia(r, Math.min(r.dist, Math.max(0, de + (a - de) * i / 8))).p; x += p[0]; y += p[1]; }
  return [x / 9, y / 9];
}
const terra = (p, reserva) => map.queryTerrainElevation(p) ?? reserva ?? 0;
function camera(r, d, abans) {
  let de = mitjana(r, d - 90, d - 20), cap = mitjana(r, d + 80, d + 280);
  const ara = aDistancia(r, d);
  if (d < 60) { // a la sortida encara no hi ha camí al darrere
    const b = rumbCap(ara.p, cap) * Math.PI / 180;
    de = [ara.p[0] - Math.sin(b) * 60 / (111320 * Math.cos(ara.p[1] * Math.PI / 180)), ara.p[1] - Math.cos(b) * 60 / 110540];
  }
  if (Dades.metres(de, cap) < 60) cap = mitjana(r, d + 250, d + 450);
  const k = abans ? Math.min(1, abans.dt * 1.5) : 1, suau = (v, n) => v == null ? n : v + (n - v) * k;
  de = [suau(abans?.de[0], de[0]), suau(abans?.de[1], de[1])];
  cap = [suau(abans?.cap[0], cap[0]), suau(abans?.cap[1], cap[1])];
  const terraAra = terra(ara.p, ara.h);
  const z = suau(abans?.z, Math.max(terra(de, ara.h), terraAra) + ALCADA);
  // Mai per sota del terreny, i la mirada sempre una mica cap avall
  const alt = Math.max(z, terra(de, ara.h) + ALCADA * 0.6);
  const lluny = Math.max(60, Dades.metres(de, cap));
  const zc = suau(abans?.zc, Math.min(terra(cap, ara.h), alt - lluny * 0.11));
  const cam = map.calculateCameraOptionsFromTo(new maplibregl.LngLat(...de), alt, new maplibregl.LngLat(...cap), Math.min(zc, alt - lluny * 0.11));
  return { cam: { ...cam, padding: marge() }, estat: { de, cap, z, zc } };
}
$('#vola').onclick = () => vol ? atura() : vola();
function vola() {
  const r = actual;
  relleu(true, 1); // alçades reals: sense exagerar el relleu
  map.setCenterClampedToGround(false);
  let d = 0, abans = 0, estat = null;
  const pas = ara => {
    const dt = Math.min(0.1, Math.max(0, (ara - abans) / 1000)); abans = ara;
    d = Math.min(r.dist, d + VELOCITAT_VOL * dt);
    const c = camera(r, d, estat && { ...estat, dt });
    estat = c.estat;
    map.jumpTo(c.cam);
    marca(d);
    if (d < r.dist) vol.id = requestAnimationFrame(pas); else { atura(); relleu(true); enquadra([r]); }
  };
  // Primer baixa fins al punt de sortida i després avança
  map.easeTo({ ...camera(r, 0).cam, duration: 2000 });
  vol = { espera: setTimeout(() => { abans = performance.now(); vol.id = requestAnimationFrame(pas); }, 2100) };
  botoVol(true);
}
['mousedown', 'touchstart', 'wheel'].forEach(ev => map.getCanvas().addEventListener(ev, () => vol && atura(), { passive: true }));

/* ---------- Importació, exportació i esborrat ---------- */
const estat = t => $('#estat').textContent = t;
async function afegeix(nom, segs, oficial) {
  const r = { nom: nom.trim().slice(0, 120), segs };
  r.id = Dades.identificador(r);
  if (rutes.some(x => x.id === r.id)) return null;
  const c = await Dades.calcula(r, altitud);
  // Les xifres de la fitxa oficial passen davant de les calculades amb el traçat
  if (oficial) Object.assign(c, oficial, { oficial });
  rutes.push(c);
  return c;
}
async function importa(fitxers) {
  await preparat;
  const errors = []; let noves = 0;
  for (const f of fitxers) {
    try {
      const trobades = await Dades.llegeix(f.name, await f.arrayBuffer());
      if (!trobades.length) errors.push(`${f.name}: no hi ha cap traçat`);
      for (const t of trobades) {
        estat(`Llegint ${noves + 1}…`);
        const r = await afegeix(t.nom, t.segs);
        if (r) { await Dades.desa(r); noves++; }
      }
    } catch (e) { errors.push(`${f.name}: ${e.message}`); }
  }
  estat('');
  if (actual) $('#enrere').click();
  ordena(); pinta(); enquadra(rutes);
  alert(`${noves} rutes afegides.` + (errors.length ? `\n\nNo s'han pogut llegir:\n${errors.slice(0, 10).join('\n')}` : ''));
}
addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('arrossega'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('arrossega'); });
addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('arrossega'); importa([...e.dataTransfer.files]); });

$('#exporta').onclick = () => {
  if (!rutes.length) return alert('Primer afegeix rutes.');
  const fc = { type: 'FeatureCollection', features: rutes.map(r => ({ type: 'Feature', properties: { nom: r.nom, oficial: r.oficial },
    geometry: { type: 'MultiLineString', coordinates: r.segs } })) };
  const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(fc)], { type: 'application/json' })), download: 'rutes.json' });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
$('#esborra-tot').onclick = async () => {
  if (!confirm('Vols esborrar totes les rutes que has afegit en aquest dispositiu?')) return;
  await Dades.buida(); location.reload();
};

/* ---------- Descàrrega per fer servir sense dades ---------- */
function pla(nivell, orto, camins) {
  const max = nivell === 'max';
  // El Cadí porta el seu rectangle i les rutes; les altres zones, els seus límits
  const limits = ZONES[zona()]?.limits;
  const caixa = limits ? limits.flat() : PARC;
  const [o, s, e, n] = caixa;
  const caixes = [caixa];
  const perCapa = new Map(); // clau -> [capa,z,x,y]
  const posa = (capa, z, x, y) => perCapa.set(`${capa}/${z}/${x}/${y}`, [capa, z, x, y]);
  const capes = orto ? ['topo', 'orto'] : ['topo'];
  const rectangle = (capa, z, [o, s, e, n]) => {
    for (let x = Math.floor(tx(o, z)); x <= Math.floor(tx(e, z)); x++)
      for (let y = Math.floor(ty(n, z)); y <= Math.floor(ty(s, z)); y++) posa(capa, z, x, y);
  };
  for (const c of caixes) {
    for (const capa of capes) for (let z = 8; z <= (max ? 15 : 14); z++) rectangle(capa, z, c);
    for (let z = 8; z <= 13; z++) rectangle('dem', z, c);
    if (camins) for (let z = 11; z <= 14; z++) rectangle('camins', z, c);
  }
  // Al voltant de cada ruta: un nivell de detall més, i tot el necessari si surt del parc
  const fi = max ? 16 : 15;
  for (const r of limits ? [] : rutes) for (let d = 0; d <= r.dist + 100; d += 100) {
    const [lon, lat] = aDistancia(r, Math.min(d, r.dist)).p;
    const fora = lon < o || lon > e || lat < s || lat > n;
    for (const capa of [...capes, 'dem'])
      for (let z = fora ? 11 : (capa === 'dem' ? 14 : fi); z <= (capa === 'dem' ? 13 : fi); z++) {
        const x = Math.floor(tx(lon, z)), y = Math.floor(ty(lat, z));
        for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) posa(capa, z, x + i, y + j);
      }
  }
  return [...perCapa.values()];
}
const PES = { topo: 0.1, orto: 0.12, dem: 0.3, camins: 0.04 }; // MB per tessel·la, estimació
function estimacio() {
  for (const n of ['normal', 'max']) {
    const mb = pla(n, $('#amb-orto').checked, $('#amb-camins').checked).reduce((s, t) => s + PES[t[0]], 0);
    $('#mida-' + n).textContent = `(uns ${Math.round(mb / 10) * 10} MB)`;
  }
}
let cancela = null;
$('#obre-offline').onclick = () => {
  estimacio();
  $('#off-zona').textContent = ZONES[zona()]?.nom || '';
  $('#progres').hidden = true; $('#off-info').textContent = '';
  $('#offline').showModal();
};
$('#amb-orto').onchange = $('#amb-camins').onchange = estimacio;
$('#tanca-off').onclick = () => $('#offline').close();
$('#offline').addEventListener('close', () => cancela?.abort());
$('#baixa').onclick = async () => {
  if (cancela) return cancela.abort();
  const c = await memoria();
  if (!c) return $('#off-info').textContent = 'Aquest navegador no permet desar mapes. Obre la web amb https i fora del mode privat.';
  navigator.storage?.persist?.();
  const llista = pla(document.querySelector('[name=nivell]:checked').value, $('#amb-orto').checked, $('#amb-camins').checked);
  const ab = cancela = new AbortController();
  const barra = $('#progres'); barra.hidden = false; barra.max = llista.length;
  $('#baixa').textContent = 'Cancel·la';
  let fets = 0, fallats = 0, i = 0, ple = false;
  const treballador = async () => {
    while (i < llista.length && !ab.signal.aborted) {
      const [capa, z, x, y] = llista[i++], k = clau(capa, z, x, y);
      try {
        if (!await c.match(k)) {
          const r = await fetch(await adreca(capa, z, x, y, ab.signal), { signal: ab.signal });
          if (capa === 'dem') {
            const buf = await completaRelleu(r.ok ? await r.arrayBuffer() : null, z, x, y, ab.signal);
            await c.put(k, new Response(buf, { headers: { 'Content-Type': 'image/png' } }));
          } else {
            if (!r.ok) throw new Error(r.status);
            await c.put(k, r);
          }
        }
      } catch (e) {
        if (ab.signal.aborted) return;
        if (e.name === 'QuotaExceededError') { ple = true; ab.abort(); return; }
        fallats++;
      }
      barra.value = ++fets;
      $('#off-info').textContent = `${fets} de ${llista.length} fragments`;
    }
  };
  await Promise.all(Array.from({ length: 4 }, treballador));
  let senseMarques = false;
  if ($('#amb-camins').checked && !ab.signal.aborted) {
    $('#off-info').textContent = 'Desant els senders GR i PR i els refugis…';
    try { const l = ZONES[zona()]?.limits?.flat() || PARC; await baixaMarcats(l, ab.signal); await baixaPois(l, ab.signal); }
    catch (e) { senseMarques = !ab.signal.aborted; console.warn('Senders no descarregats', e); }
  }
  cancela = null; $('#baixa').textContent = 'Descarrega';
  $('#off-info').textContent = ple ? 'No queda espai al dispositiu. Prova el nivell Normal sense foto aèria.'
    : ab.signal.aborted ? 'Descàrrega cancel·lada.'
    : fallats ? `Han fallat ${fallats} fragments. Torna a prémer «Descarrega» per completar-los.`
    : senseMarques ? 'El mapa s’ha desat, però els GR, PR o refugis no. Torna a prémer «Descarrega» d’aquí a una estona.'
    : 'Fet. Comprova-ho ara: activa el mode avió i torna a obrir la web.';
};

/* ---------- Punts de referència: pics, pobles i refugis (OpenStreetMap) ---------- */
let punts = [], atribuit = false, pendentPunts = 0;
async function carregaPunts() {
  try {
    const llista = await (await fetch('punts.json')).json();
    punts = llista.map(([tipus, nom, lon, lat, extra]) => {
      const e = el('div', { className: 'ref ' + tipus, textContent: tipus === 'p' ? `${nom} ${extra} m` : nom });
      // Ordre de preferència quan no hi caben tots: poblacions grans, cims alts, la resta
      const ordre = tipus === 'v' ? (extra ? 0 : 3) : tipus === 'r' ? 2 : extra >= 2400 ? 1 : 4;
      return { p: [lon, lat], ordre, visible: false,
        marcador: new maplibregl.Marker({ element: e, anchor: 'bottom', opacityWhenCovered: '0.7' }).setLngLat([lon, lat]) };
    });
    mostraPunts();
  } catch (e) { console.warn('Punts de referència no disponibles', e); }
}
// Es veuen amb una ruta oberta o amb la foto aèria, que no porta noms
function mostraPunts() {
  if (pendentPunts) return;
  pendentPunts = setTimeout(() => { pendentPunts = 0; collocaPunts(); }, 150);
}
function collocaPunts() {
  if (!punts.length) return;
  const si = actual || $('#borto').getAttribute('aria-pressed') === 'true';
  const { clientWidth: w, clientHeight: h } = map.getContainer(), m = marge();
  const c = map.getCenter().toArray(), baix = map.getPitch() > 70, rumb = map.getBearing();
  // En vol baix només es mira cap endavant: es descarta el que queda darrere de la càmera
  const r = rumb * Math.PI / 180, ull = [c[0] - Math.sin(r) * 400 / (111320 * Math.cos(c[1] * Math.PI / 180)), c[1] - Math.cos(r) * 400 / 110540];
  const caixes = [], max = esMobil() ? 8 : 16;
  const candidats = !si ? [] : punts.map(q => ({ q, d: Dades.metres(c, q.p) }))
    .filter(({ q, d }) => d < (baix ? 14000 : 40000) && (!baix || Math.abs(((rumbCap(ull, q.p) - rumb + 540) % 360) - 180) < 50))
    .sort((x, y) => (x.q.ordre * 2500 + x.d) - (y.q.ordre * 2500 + y.d));
  const tria = new Set();
  for (const { q } of candidats) {
    if (tria.size >= max) break;
    const xy = map.project(q.p), ample = q.marcador.getElement().textContent.length * 3.6 + 16;
    const caixa = [xy.x - ample, xy.y - 30, xy.x + ample, xy.y + 2];
    // Fora de la pantalla, sota el panell o trepitjant una altra etiqueta
    if (caixa[0] < (esMobil() ? 0 : m.left - 10) || caixa[2] > w || caixa[1] < 0 || caixa[3] > (esMobil() ? h - m.bottom + 20 : h)) continue;
    // Tampoc sota els botons de dalt a la dreta
    if (caixa[2] > w - 240 && caixa[1] < 62) continue;
    if (caixes.some(o => caixa[0] < o[2] && caixa[2] > o[0] && caixa[1] < o[3] && caixa[3] > o[1])) continue;
    caixes.push(caixa); tria.add(q);
  }
  for (const q of punts) {
    if (tria.has(q) === q.visible) continue;
    q.visible = !q.visible;
    q.visible ? q.marcador.addTo(map) : q.marcador.remove();
  }
  if (typeof etiquetaRefugis === 'function') etiquetaRefugis();
  if (tria.size && !atribuit) {
    atribuit = true;
    map.addSource('osm', { type: 'geojson', data: buit, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' });
    map.addLayer({ id: 'osm', type: 'circle', source: 'osm' });
  }
}
map.on('move', mostraPunts);
map.on('idle', mostraPunts);

/* ---------- Inici ---------- */
(async () => {
  await preparat;
  let publicades = [];
  const oficials = new Map();
  try {
    const r = await fetch('rutes/rutes.json', { cache: 'no-cache' });
    if (r.ok) {
      const dades = await r.arrayBuffer();
      for (const f of JSON.parse(new TextDecoder().decode(dades)).features || []) oficials.set(f.properties?.nom, f.properties?.oficial);
      publicades = await Dades.llegeix('rutes.json', dades);
    }
  } catch { /* encara no n'hi ha */ }
  let desades = [];
  try { desades = await Dades.totes(); } catch { /* mode privat */ }
  for (const t of [...publicades, ...desades]) await afegeix(t.nom, t.segs, oficials.get(t.nom));
  ordena(); pinta(); enquadra(rutes, { duration: 0 });
  if (senseRutes()) vesAZona();
  carregaPobles(); carregaPunts();
})();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
