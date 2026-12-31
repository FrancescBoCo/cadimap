// Capes de muntanya: refugis, aigua i aparcaments; pendents; sol i ombra; i perill d'allaus.
const actives = { pois: false, pendent: false, sol: false, allaus: false };
const posaLink = (href, text) => el('a', { href, textContent: text, target: '_blank', rel: 'noopener' });

/* ---------- Relleu: alçades de cada tessel·la ---------- */
const alçades = new Map();
function llegeixDem(z, x, y, signal) {
  const k = `${z}/${x}/${y}`;
  if (!alçades.has(k)) {
    const p = (async () => {
      const { img, cv } = await pixels(await tessella('dem', z, x, y, signal));
      const d = img.data, h = new Float32Array(cv.width * cv.height);
      for (let i = 0; i < h.length; i++) h[i] = -10000 + (d[i * 4] * 65536 + d[i * 4 + 1] * 256 + d[i * 4 + 2]) * 0.1;
      return { n: cv.width, h };
    })();
    p.catch(() => alçades.delete(k));
    alçades.set(k, p);
    if (alçades.size > 40) alçades.delete(alçades.keys().next().value);
  }
  return alçades.get(k);
}
const latDe = (y, z) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / 2 ** z))) * 180 / Math.PI;
const metresPixel = (z, y, n) => 40075016 * Math.cos(latDe(y + .5, z) * Math.PI / 180) / 2 ** z / n;
async function imatge(mida, omple) {
  const cv = new OffscreenCanvas(mida, mida), g = cv.getContext('2d'), out = g.createImageData(mida, mida);
  omple(out.data);
  g.putImageData(out, 0, 0);
  return (await cv.convertToBlob({ type: 'image/png' })).arrayBuffer();
}

/* ---------- Pendents ---------- */
const CLASSES = [[45, [128, 0, 160]], [40, [215, 25, 28]], [35, [245, 124, 0]], [30, [245, 205, 0]]];
async function pendents(z, x, y, signal) {
  const { n, h } = await llegeixDem(z, x, y, signal), m = metresPixel(z, y, n);
  const a = (i, j) => h[Math.max(0, Math.min(n - 1, j)) * n + Math.max(0, Math.min(n - 1, i))];
  return imatge(n, d => {
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const dx = (a(i + 1, j) - a(i - 1, j)) / ((i > 0 && i < n - 1 ? 2 : 1) * m);
      const dy = (a(i, j + 1) - a(i, j - 1)) / ((j > 0 && j < n - 1 ? 2 : 1) * m);
      const graus = Math.atan(Math.hypot(dx, dy)) * 180 / Math.PI;
      const c = CLASSES.find(c => graus >= c[0]);
      if (c) d.set([...c[1], 165], (j * n + i) * 4);
    }
  });
}

/* ---------- Sol i ombra ---------- */
const rad = Math.PI / 180;
// Posició del sol (fórmules astronòmiques aproximades): alçada i azimut des del nord
function sol(data, lat, lon) {
  const d = data / 86400000 - 10957.5;
  const g = (357.529 + 0.98560028 * d) * rad, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad, e = (23.439 - 0.00000036 * d) * rad;
  const ar = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L));
  const H = ((18.697374558 + 24.06570982441908 * d) * 15 + lon) * rad - ar, f = lat * rad;
  return { alt: Math.asin(Math.sin(f) * Math.sin(dec) + Math.cos(f) * Math.cos(dec) * Math.cos(H)),
    az: Math.atan2(-Math.sin(H), Math.tan(dec) * Math.cos(f) - Math.sin(f) * Math.cos(H)) };
}
async function ombres(data, z, x, y, signal) {
  const lon = (x + .5) / 2 ** z * 360 - 180, s = sol(data, latDe(y + .5, z), lon);
  const centre = await llegeixDem(z, x, y, signal), n = centre.n, mida = 256, pas = n / mida;
  // Les muntanyes veïnes també fan ombra
  const veines = {};
  await Promise.all([-1, 0, 1].flatMap(i => [-1, 0, 1].map(async j => {
    veines[`${i},${j}`] = await llegeixDem(z, x + i, y + j, signal).catch(() => null);
  })));
  const a = (i, j) => {
    const ti = Math.floor(i / n), tj = Math.floor(j / n), t = veines[`${ti},${tj}`];
    return t ? t.h[Math.floor(j - tj * n) * n + Math.floor(i - ti * n)] : -1e4;
  };
  const m = metresPixel(z, y, n), ux = Math.sin(s.az), uy = -Math.cos(s.az), t = Math.tan(s.alt);
  const sx = Math.sin(s.az) * Math.cos(s.alt), sy = Math.cos(s.az) * Math.cos(s.alt), sz = Math.sin(s.alt);
  return imatge(mida, d => {
    for (let py = 0; py < mida; py++) for (let px = 0; px < mida; px++) {
      const i = Math.min(n - 2, Math.max(1, px * pas)), j = Math.min(n - 2, Math.max(1, py * pas)), h0 = a(i, j);
      let ombra = s.alt <= 0;
      if (!ombra) {
        const gx = (a(i + 1, j) - a(i - 1, j)) / (2 * m), gn = (a(i, j - 1) - a(i, j + 1)) / (2 * m);
        ombra = -gx * sx - gn * sy + sz <= 0; // el vessant mira a l'altra banda
        for (let r = 2; !ombra && r * m < 5000; r *= 1.1) ombra = a(i + ux * r, j + uy * r) > h0 + r * m * t;
      }
      if (ombra) d.set([25, 35, 80, 125], (py * mida + px) * 4);
    }
  });
}

maplibregl.addProtocol('terreny', async (params, ab) => {
  const [tipus, z, x, y] = params.url.slice('terreny://'.length).split('/');
  return { data: tipus === 'pendent' ? await pendents(+z, +x, +y, ab.signal) : await ombres(+tipus.slice(4), +z, +x, +y, ab.signal) };
});

const hora = min => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
const dataSol = () => new Date().setHours(0, +$('#sol-hora').value, 0, 0);
const urlSol = () => [`terreny://sol-${dataSol()}/{z}/{x}/{y}`];

/* ---------- Refugis, aigua i aparcaments (OpenStreetMap) ---------- */
const celsPois = new Map();
let carregantPois = 0, etiquetesRefugi = [], errorPois = 0;
const clauPois = c => new URL(`pois-cel-${nomCel(c)}.json`, location.href).href;
async function baixaCelPois([i, j], signal) {
  const b = [j * CEL, i * CEL, (j + 1) * CEL, (i + 1) * CEL].join();
  const q = `[out:json][timeout:90];(nwr["tourism"~"^(alpine_hut|wilderness_hut)$"](${b});nwr["amenity"="shelter"]["shelter_type"="basic_hut"](${b});node["natural"="spring"](${b});node["amenity"="drinking_water"](${b});nwr["amenity"="parking"]["access"!~"^(private|no|customers)$"](${b}););out center qt;`;
  const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: q }), signal });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const dades = await r.json();
  if (dades.remark) throw new Error(dades.remark);
  return dades.elements.map(e => {
    const t = e.tags || {};
    const tipus = t.tourism === 'alpine_hut' ? 'guardat' : t.tourism || t.amenity === 'shelter' ? 'lliure'
      : t.amenity === 'parking' ? 'parking' : t.amenity === 'drinking_water' ? 'aigua' : 'font';
    return { type: 'Feature', properties: { id: e.type[0] + e.id, osm: `${e.type}/${e.id}`, tipus, nom: t.name || '', ele: t.ele || '',
      places: t.capacity || '', tel: t.phone || t['contact:phone'] || '', web: t.website || t['contact:website'] || '',
      refinfo: t['ref:refuges.info'] || '' }, geometry: { type: 'Point', coordinates: [e.lon ?? e.center.lon, e.lat ?? e.center.lat] } };
  });
}
async function obtePois(c, signal) {
  const nom = nomCel(c);
  if (celsPois.has(nom)) return;
  const m = await memoria(), desat = m && await m.match(clauPois(c));
  if (desat) return void celsPois.set(nom, await desat.json());
  const l = await baixaCelPois(c, signal);
  celsPois.set(nom, l);
  await m?.put(clauPois(c), new Response(JSON.stringify(l), { headers: { 'Content-Type': 'application/json' } }));
}
async function baixaPois(limits, signal) {
  for (const c of cel·lesDe(limits)) await obtePois(c, signal);
  pintaPois();
}
function carregaPois() {
  if (!actives.pois || carregantPois || map.getZoom() < 10 || Date.now() - errorPois < 30000) return;
  const v = map.getBounds();
  const falten = cel·lesDe([v.getWest(), v.getSouth(), v.getEast(), v.getNorth()]).filter(c => !celsPois.has(nomCel(c))).slice(0, 4);
  if (!falten.length) return;
  carregantPois = falten.length; avisCapes();
  // La mateixa cua que els senders: el servei no vol moltes consultes alhora
  cua = cua.then(async () => {
    for (const c of falten) {
      try { await obtePois(c); pintaPois(); }
      catch (e) { errorPois = Date.now(); console.warn('Refugis no disponibles', e); }
    }
    carregantPois = 0; avisCapes();
  });
}
const tots = () => [...new Map([...celsPois.values()].flat().map(f => [f.properties.id, f])).values()];
function pintaPois() {
  map.getSource('pois')?.setData({ type: 'FeatureCollection', features: tots() });
  etiquetaRefugis();
}
function etiquetaRefugis() {
  etiquetesRefugi.forEach(m => m.remove()); etiquetesRefugi = [];
  if (!actives.pois || map.getZoom() < 12) return;
  const vista = map.getBounds();
  etiquetesRefugi = tots().filter(f => ['guardat', 'lliure'].includes(f.properties.tipus) && f.properties.nom && vista.contains(f.geometry.coordinates))
    .slice(0, esMobil() ? 6 : 12).map(f => new maplibregl.Marker({ element: el('div', { className: 'ref', textContent: f.properties.nom }), anchor: 'bottom', offset: [0, -12] })
      .setLngLat(f.geometry.coordinates).addTo(map));
}
function icona(color, dibuixa) {
  const g = new OffscreenCanvas(48, 48).getContext('2d');
  g.beginPath(); g.arc(24, 24, 21, 0, 7); g.fillStyle = color; g.fill(); g.lineWidth = 4; g.strokeStyle = '#fff'; g.stroke();
  g.fillStyle = '#fff'; dibuixa(g);
  return g.getImageData(0, 0, 48, 48);
}
const casa = g => { g.beginPath(); [[24, 11], [37, 23], [33, 23], [33, 35], [27, 35], [27, 27], [21, 27], [21, 35], [15, 35], [15, 23], [11, 23]].forEach(p => g.lineTo(...p)); g.fill(); };
const gota = g => { g.beginPath(); g.moveTo(24, 10); g.bezierCurveTo(30, 20, 34, 25, 34, 29); g.arc(24, 29, 10, 0, Math.PI); g.bezierCurveTo(14, 25, 18, 20, 24, 10); g.fill(); };
const lletraP = g => { g.font = 'bold 28px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('P', 24, 26); };
const NOMS = { guardat: 'Refugi guardat', lliure: 'Refugi no guardat', aigua: 'Aigua potable', font: 'Font (pot estar seca o no ser potable)', parking: 'Aparcament' };
function capaPois() {
  if (map.getSource('pois')) return;
  for (const [nom, color, fn] of [['guardat', '#c8414b', casa], ['lliure', '#a0521f', casa], ['aigua', '#1a73e8', gota], ['font', '#4aa3df', gota], ['parking', '#47566b', lletraP]])
    map.addImage('poi-' + nom, icona(color, fn), { pixelRatio: 2 });
  map.addSource('pois', { type: 'geojson', data: buit });
  const capa = (id, tipus, minzoom) => map.addLayer({ id, type: 'symbol', source: 'pois', minzoom, filter: ['match', ['get', 'tipus'], tipus, true, false],
    layout: { 'icon-image': ['concat', 'poi-', ['get', 'tipus']], 'icon-allow-overlap': minzoom < 11 } });
  capa('pois-serveis', ['aigua', 'font', 'parking'], 12.5);
  capa('pois-refugis', ['guardat', 'lliure'], 10);
  for (const id of ['pois-serveis', 'pois-refugis']) {
    map.on('click', id, e => fitxaPoi(e.features[0]));
    map.on('mouseenter', id, () => map.getCanvas().style.cursor = 'pointer');
    map.on('mouseleave', id, () => map.getCanvas().style.cursor = '');
  }
}
// Les dades són d'OpenStreetMap: s'escriuen sempre com a text, mai com a HTML
function fitxaPoi(f) {
  const p = f.properties, lloc = f.geometry.coordinates;
  const caixa = el('div', { className: 'fitxa' }, el('b', { textContent: p.nom || NOMS[p.tipus] }));
  caixa.append(el('div', { textContent: [p.nom ? NOMS[p.tipus] : '', p.ele ? `${parseInt(p.ele, 10)} m` : '', p.places ? `${p.places} places` : ''].filter(Boolean).join(' · ') }));
  if (['guardat', 'lliure'].includes(p.tipus) && tots().some(o => ['aigua', 'font'].includes(o.properties.tipus) && Dades.metres(lloc, o.geometry.coordinates) < 200))
    caixa.append(el('div', { className: 'aigua', textContent: 'Aigua a prop' }));
  if (p.tel) caixa.append(el('div', {}, posaLink('tel:' + p.tel.split(';')[0].replace(/[^+\d]/g, ''), p.tel.split(';')[0])));
  if (/^https?:\/\//i.test(p.web)) caixa.append(el('div', {}, posaLink(p.web, 'Web del refugi →')));
  if (/^\d+$/.test(p.refinfo)) caixa.append(el('div', {}, posaLink(`https://www.refuges.info/point/${p.refinfo}/`, 'Fitxa a refuges.info →')));
  caixa.append(el('div', {}, posaLink('https://www.openstreetmap.org/' + p.osm, 'Més dades a OpenStreetMap →')));
  new maplibregl.Popup({ maxWidth: '260px' }).setLngLat(lloc).setDOMContent(caixa).addTo(map);
}

/* ---------- Perill d'allaus: butlletí oficial de l'ICGC ---------- */
const GRAUS = [, ['Feble', '#ccff66'], ['Moderat', '#ffff00'], ['Marcat', '#ff9900'], ['Fort', '#ff3333'], ['Molt fort', '#990000']];
const dia = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
async function butlleti() {
  const caixa = $('#allaus-info');
  caixa.textContent = 'Carregant el butlletí…';
  let l = null;
  try {
    const r = await fetch(`https://bpa.icgc.cat/api/apiext/butlletiglobal?values=${dia(new Date())};1`, { signal: AbortSignal.timeout(10000) });
    l = (await r.json()).map(z => ({ nom: z.nom_zona, g1: +z.grau_perill_primari, g2: +z.grau_perill_secundari, valid: z.datavalidesabutlleti,
      problemes: [...new Set((z.problems || []).map(p => p.tipus_situacio))].join(', ') }));
    if (!l.length) throw new Error('buit');
    try { localStorage.setItem('camins-butlleti', JSON.stringify(l)); } catch { /* sense emmagatzematge */ }
  } catch (e) {
    console.warn('Butlletí no disponible', e);
    try { l = JSON.parse(localStorage.getItem('camins-butlleti')); } catch { l = null; }
  }
  const enllac = el('p', {}, posaLink('https://bpa.icgc.cat/', 'Llegeix el butlletí complet de l’ICGC →'));
  if (!l?.length) return caixa.replaceChildren(el('p', { textContent: 'No s’ha pogut carregar el butlletí.' }), enllac);
  const valid = l[0].valid, caducat = valid < dia(new Date());
  caixa.replaceChildren(
    el('p', { className: caducat ? 'caducat' : '', textContent: `${caducat ? 'ATENCIÓ, butlletí caducat. ' : ''}Vàlid per al ${valid.split('-').reverse().join('/')}` }),
    el('ul', {}, ...l.map(z => {
      const graus = [...new Set([z.g1, z.g2].filter(g => GRAUS[g]))];
      return el('li', {}, ...graus.map(g => { const s = el('span', { className: 'grau', textContent: g }); s.style.background = GRAUS[g][1]; if (g === 5) s.style.color = '#fff'; return s; }),
        el('span', {}, el('b', { textContent: z.nom }), el('small', { textContent: [graus.map(g => GRAUS[g][0]).join(' / ') || 'Sense grau', z.problemes].filter(Boolean).join(' · ') })));
    })), enllac);
}

/* ---------- Menú i capes del mapa ---------- */
function rasterTerreny(id, tiles, maxzoom, opacitat) {
  if (map.getSource(id)) return;
  map.addSource(id, { type: 'raster', tiles, tileSize: 512, minzoom: 9, maxzoom, bounds: LIMITS_CAT });
  map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': opacitat, 'raster-fade-duration': 0 } }, 'vel');
}
const mostra = (id, si) => map.getLayer(id) && map.setLayoutProperty(id, 'visibility', si ? 'visible' : 'none');
function aplicaCapes() {
  if (!map.getLayer('vel')) return;
  if (actives.sol) rasterTerreny('sol', urlSol(), 12, 1);
  if (actives.pendent || actives.allaus) rasterTerreny('pendent', ['terreny://pendent/{z}/{x}/{y}'], 13, .85);
  if (actives.pois) capaPois();
  mostra('sol', actives.sol);
  mostra('pendent', actives.pendent || actives.allaus);
  mostra('pois-serveis', actives.pois); mostra('pois-refugis', actives.pois);
  $('#sol-caixa').hidden = !actives.sol;
  $('#llegenda-pendent').hidden = !(actives.pendent || actives.allaus);
  $('#allaus-caixa').hidden = !actives.allaus;
  $('#bcapes').setAttribute('aria-pressed', Object.values(actives).some(Boolean) || !$('#menu-capes').hidden);
  carregaPois(); etiquetaRefugis(); avisCapes();
}
function avisCapes() {
  const z = map.getZoom(), terreny = actives.sol || actives.pendent || actives.allaus;
  $('#capes-avis').textContent = carregantPois ? 'Carregant refugis…'
    : actives.pois && Date.now() - errorPois < 30000 ? 'No s’han pogut carregar els refugis. Torna-ho a provar.'
    : (actives.pois && z < 10) || (terreny && z < 9) ? 'Apropa’t per veure les capes'
    : actives.pois && z < 12.5 ? 'Apropa’t per veure fonts i aparcaments' : '';
}
$('#bcapes').onclick = () => { $('#menu-capes').hidden = !$('#menu-capes').hidden; aplicaCapes(); };
for (const [id, nom] of [['#c-pois', 'pois'], ['#c-pendent', 'pendent'], ['#c-sol', 'sol'], ['#c-allaus', 'allaus']])
  $(id).onchange = e => {
    actives[nom] = e.target.checked;
    errorPois = 0;
    if (nom === 'allaus' && actives.allaus) butlleti();
    aplicaCapes();
  };
const ara = new Date(), minuts = ara.getHours() * 60 + Math.round(ara.getMinutes() / 30) * 30;
$('#sol-hora').value = minuts >= 9 * 60 && minuts <= 17 * 60 ? minuts : 12 * 60;
let esperaSol = 0;
$('#sol-hora').oninput = () => {
  $('#sol-text').textContent = hora(+$('#sol-hora').value);
  clearTimeout(esperaSol);
  esperaSol = setTimeout(() => map.getSource('sol')?.setTiles(urlSol()), 250);
};
$('#sol-text').textContent = hora(+$('#sol-hora').value);
map.on('zoomend', avisCapes);
map.on('moveend', () => { carregaPois(); etiquetaRefugis(); });
