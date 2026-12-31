// Tots els camins i senders de Catalunya (OpenStreetMap), i a sobre els senyalitzats (GR, PR i locals).
// Es demanen a internet només quan s'activa el botó; no entren a la descàrrega sense connexió.
const LIMITS_CAT = [0.15, 40.5, 3.35, 42.9];
const ZOOM_CAMINS = 12; // per sota, les dades encara no porten tots els camins
let senders = false;

function capesSenders() {
  if (map.getSource('camins')) return;
  map.addSource('camins', { type: 'vector', url: 'https://tiles.openfreemap.org/planet', bounds: LIMITS_CAT });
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
  $('#send-avis').textContent = !senders ? '' : !navigator.onLine ? 'Els senders necessiten connexió.'
    : map.getZoom() < ZOOM_CAMINS ? 'Apropa’t per veure tots els camins' : '';
}
$('#bsend').onclick = () => {
  if (!map.getLayer('vora')) return;
  senders = !senders;
  $('#bsend').setAttribute('aria-pressed', senders);
  if (senders) capesSenders();
  for (const id of ['camins-fons', 'camins', 'senyalitzats']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', senders ? 'visible' : 'none');
  avisSenders();
};
map.on('zoomend', avisSenders);
addEventListener('online', avisSenders);
addEventListener('offline', avisSenders);
