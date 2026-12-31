// Tots els camins i senders de Catalunya (OpenStreetMap), i a sobre els senyalitzats (GR, PR i locals).
// Es demanen només quan s'activa el botó. Es poden descarregar per zones.
const LIMITS_CAT = [0.15, 40.5, 3.35, 42.9];
const ZOOM_CAMINS = 12; // per sota, les dades encara no porten tots els camins
let senders = false;

/* GR, PR i locals sense connexió: els traçats es baixen d'OpenStreetMap (Overpass) i es desen per zona.
   Les imatges de Waymarked Trails no es descarreguen en bloc: el servei demana que no es faci. */
const clauMarcats = z => new URL(`marcats-${z}.json`, location.href).href;
let marcats = null, etiquetes = [];

async function baixaMarcats(z, [o, s, e, n], signal) {
  const b = `${s},${o},${n},${e}`;
  const q = `[out:json][timeout:90];relation["route"="hiking"]["network"~"^(iwn|nwn|rwn|lwn)$"](${b});out geom(${b});`;
  const r = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: q }), signal });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  if (j.remark) throw new Error(j.remark); // resposta incompleta
  // Un tram pot formar part de diverses rutes: es queda la de més categoria (GR abans que PR)
  const RANG = { iwn: 0, nwn: 1, rwn: 2, lwn: 3 }, trams = new Map();
  for (const rel of j.elements.sort((a, b) => RANG[b.tags.network] - RANG[a.tags.network]))
    for (const m of rel.members) {
      if (m.type !== 'way' || !m.geometry) continue;
      const linies = [[]];
      for (const p of m.geometry) {
        if (!p) { linies.push([]); continue; } // fora de la zona
        const l = linies.at(-1), c = [+p.lon.toFixed(5), +p.lat.toFixed(5)];
        l.push(c);
      }
      const dins = linies.filter(l => l.length > 1);
      if (dins.length) trams.set(m.ref, { type: 'Feature', properties: { gr: RANG[rel.tags.network] < 2, ref: rel.tags.ref || '' },
        geometry: { type: 'MultiLineString', coordinates: dins } });
    }
  const c = await memoria();
  await c.put(clauMarcats(z), new Response(JSON.stringify({ type: 'FeatureCollection', features: [...trams.values()] }),
    { headers: { 'Content-Type': 'application/json' } }));
}

async function carregaMarcats() {
  if (!senders || !map.getSource('camins')) return;
  const z = zona(), c = await memoria(), r = z && c && await c.match(clauMarcats(z));
  marcats = r ? await r.json() : null;
  const dades = marcats || buit;
  if (map.getSource('marcats')) map.getSource('marcats').setData(dades);
  else {
    // Van sota les imatges de Waymarked Trails: es veuen quan aquestes no arriben (sense connexió)
    map.addSource('marcats', { type: 'geojson', data: dades });
    const linia = (id, paint) => map.addLayer({ id, type: 'line', source: 'marcats', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint }, 'senyalitzats');
    linia('marcats-fons', { 'line-color': '#fff', 'line-width': 5 });
    linia('marcats', { 'line-color': ['case', ['get', 'gr'], '#d7191c', '#e8a000'], 'line-width': 2.8 });
  }
  etiquetaMarcats();
}

// Sense connexió, el nom (GR 150, PR-C 124…) es posa damunt d'un punt visible de cada sender
function etiquetaMarcats() {
  etiquetes.forEach(m => m.remove()); etiquetes = [];
  if (!senders || !marcats || navigator.onLine || map.getZoom() < ZOOM_CAMINS) return;
  const vista = map.getBounds(), fets = new Set();
  for (const f of marcats.features) {
    const ref = f.properties.ref;
    if (!ref || fets.has(ref) || fets.size >= 10) continue;
    const p = f.geometry.coordinates.flat().find(p => vista.contains(p));
    if (!p) continue;
    fets.add(ref);
    etiquetes.push(new maplibregl.Marker({ element: el('div', { className: 'ref', textContent: ref }), anchor: 'bottom' }).setLngLat(p).addTo(map));
  }
}

function capesSenders() {
  if (map.getSource('camins')) return;
  map.addSource('camins', { type: 'vector', tiles: ['cadi://camins/{z}/{x}/{y}'], minzoom: 11, maxzoom: 14, bounds: LIMITS_CAT,
    attribution: '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> © <a href="https://openmaptiles.org" target="_blank" rel="noopener">OpenMapTiles</a> © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' });
  map.addSource('senyalitzats', { type: 'raster', tiles: ['https://tile.waymarkedtrails.org/hiking/{z}/{x}/{y}.png'],
    tileSize: 256, maxzoom: 17, bounds: LIMITS_CAT,
    attribution: 'Senders senyalitzats: <a href="https://hiking.waymarkedtrails.org" target="_blank" rel="noopener">Waymarked Trails</a> (CC BY-SA)' });
  const linia = (id, paint) => map.addLayer({ id, type: 'line', source: 'camins', 'source-layer': 'transportation', minzoom: ZOOM_CAMINS - 1,
    filter: ['match', ['get', 'class'], ['path', 'track'], true, false], layout: { 'line-join': 'round' }, paint }, 'vora');
  linia('camins-fons', { 'line-color': '#fff', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 2.5, 17, 6], 'line-opacity': .85 });
  linia('camins', { 'line-color': '#8a3ffc', 'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.2, 17, 3], 'line-dasharray': [3, 1.5] });
  map.addLayer({ id: 'senyalitzats', type: 'raster', source: 'senyalitzats' }, 'vora');
}
function avisSenders() {
  $('#send-avis').textContent = !senders ? '' : !navigator.onLine ? 'Sense connexió: només el que has descarregat'
    : map.getZoom() < ZOOM_CAMINS ? 'Apropa’t per veure tots els camins' : '';
}
$('#bsend').onclick = () => {
  if (!map.getLayer('vora')) return;
  senders = !senders;
  $('#bsend').setAttribute('aria-pressed', senders);
  if (senders) capesSenders();
  for (const id of ['camins-fons', 'camins', 'senyalitzats', 'marcats-fons', 'marcats']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', senders ? 'visible' : 'none');
  avisSenders();
  senders ? carregaMarcats() : etiquetaMarcats();
};
map.on('zoomend', avisSenders);
map.on('moveend', etiquetaMarcats);
addEventListener('hashchange', carregaMarcats);
addEventListener('online', etiquetaMarcats);
addEventListener('offline', etiquetaMarcats);
addEventListener('online', avisSenders);
addEventListener('offline', avisSenders);
