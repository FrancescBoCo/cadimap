// «Comença la ruta»: et situa al mapa mentre camines i diu quant has fet i quant falta
const jo = new maplibregl.Marker({ element: el('div', { className: 'jo' }) });
let camina = null;

// Punt de la ruta més proper. A les rutes circulars o d'anada i tornada hi ha trams que se sobreposen:
// entre els que queden igual de prop, es tria el més coherent amb el que ja s'havia fet.
function situa(r, p, abans) {
  const kx = 111320 * Math.cos(p[1] * Math.PI / 180), ky = 110540;
  const xy = q => [(q[0] - p[0]) * kx, (q[1] - p[1]) * ky];
  const candidats = [];
  for (let i = 1; i < r.perfil.length; i++) {
    const A = r.perfil[i - 1], B = r.perfil[i];
    if (B.d === A.d) continue; // salt entre dos trams
    const [ax, ay] = xy(A.p), [bx, by] = xy(B.p), dx = bx - ax, dy = by - ay;
    const u = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    candidats.push({ fora: Math.hypot(ax + u * dx, ay + u * dy), d: A.d + (B.d - A.d) * u });
  }
  const min = Math.min(...candidats.map(c => c.fora));
  return candidats.filter(c => c.fora <= min + 25).reduce((a, b) => Math.abs(b.d - abans) < Math.abs(a.d - abans) ? b : a);
}

function posicio({ coords }) {
  if (!camina) return;
  const r = camina.r, p = [coords.longitude, coords.latitude];
  const s = situa(r, p, camina.d);
  const aProp = s.fora <= Math.max(60, coords.accuracy);
  if (aProp) camina.d = s.d;
  jo.setLngLat(p).addTo(map);
  const alt = aDistancia(r, camina.d).h;
  $('#cam-dades').textContent = `Fets ${km(camina.d)} · falten ${km(Math.max(0, r.dist - camina.d))}${aProp && alt != null ? ` · ${Math.round(alt)} m` : ''}`;
  $('#cam-avis').textContent = aProp ? (coords.accuracy > 50 ? `Senyal GPS feble (±${Math.round(coords.accuracy)} m)` : '')
    : `Ets a ${s.fora < 1000 ? Math.round(s.fora) + ' m' : km(s.fora)} de la ruta`;
  if (!camina.segueix) return;
  // Si el primer cop ets lluny, es veuen alhora on ets i la sortida
  if (camina.primer && s.fora > 500) {
    camina.segueix = false;
    map.fitBounds(new maplibregl.LngLatBounds(p, p).extend(r.perfil[0].p), { padding: { top: 80, left: 40, right: 60, bottom: 180 }, pitch: 0, maxZoom: 15 });
  } else map.easeTo({ center: p, zoom: camina.primer ? 16 : map.getZoom(), pitch: 0, duration: 700, padding: { top: 0, left: 0, right: 0, bottom: 130 } }, { seguiment: true });
  camina.primer = false;
}

// Encara que la ubicació del telèfon estigui activada, el navegador necessita el seu propi permís
const AJUDA_PERMIS = /iPhone|iPad|iPod/.test(navigator.userAgent)
  ? 'El navegador no té permís. A l’iPhone: Ajustos › Privacitat i seguretat › Localització › Llocs web de Safari (o Chrome) › «Mentre s’usa». Després torna a carregar la pàgina.'
  : 'El navegador no té permís. Toca el cadenat o la icona del costat de l’adreça › Permisos › Ubicació › Permet. Revisa també que Chrome tingui permís d’ubicació als Ajustos del telèfon.';
function error(e) {
  if (!camina) return;
  $('#cam-dades').textContent = 'No et puc situar';
  $('#cam-avis').textContent = e.code === 1 ? AJUDA_PERMIS : 'Esperant senyal GPS… surt a cel obert.';
}

// La pantalla es manté encesa: amb el mòbil bloquejat el navegador deixa de rebre la posició
async function desperta() {
  try { if (camina) camina.pantalla = await navigator.wakeLock?.request('screen'); } catch { /* no disponible */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') desperta(); });

function comencaRuta() {
  if (!actual || camina) return;
  if (!navigator.geolocation) return alert('Aquest dispositiu no permet saber la ubicació.');
  atura(); punt.remove();
  camina = { r: actual, d: 0, primer: true, segueix: true };
  document.body.classList.add('caminant');
  $('#caminant').hidden = false;
  $('#cam-dades').textContent = 'Buscant la teva posició…';
  $('#cam-avis').textContent = '';
  foto(false); // el mapa topogràfic és el que es pot haver descarregat
  camina.gps = navigator.geolocation.watchPosition(posicio, error, { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
  desperta();
}
function acabaRuta() {
  if (!camina) return;
  navigator.geolocation.clearWatch(camina.gps);
  camina.pantalla?.release().catch(() => {});
  const r = camina.r;
  camina = null; jo.remove();
  document.body.classList.remove('caminant');
  $('#caminant').hidden = true;
  map.setPadding({ top: 0, right: 0, bottom: 0, left: 0 });
  if (actual === r) { perfil(); enquadra([r]); }
}
$('#comenca').onclick = comencaRuta;
$('#cam-atura').onclick = acabaRuta;
$('#cam-centra').onclick = () => {
  if (!camina) return;
  camina.segueix = true;
  if (jo.getLngLat()) map.easeTo({ center: jo.getLngLat(), zoom: 16, pitch: 0, duration: 700 });
};
// Si mous el mapa amb els dits, deixa de seguir-te fins que toquis «Centra'm»
for (const ev of ['dragstart', 'zoomstart', 'rotatestart']) map.on(ev, e => { if (camina && e.originalEvent) camina.segueix = false; });
addEventListener('hashchange', acabaRuta);

// El dit sobre el panell no arrossega la pàgina ni el mapa: només es desplaça la llista
let ditY = 0;
$('#panell').addEventListener('touchstart', e => ditY = e.touches[0].clientY, { passive: true });
$('#panell').addEventListener('touchmove', e => {
  if (e.target.closest('#perfil, select, input')) return;
  const c = $('#cos'), y = e.touches[0].clientY, avall = y > ditY;
  ditY = y;
  const potDesplacar = c.contains(e.target) && (avall ? c.scrollTop > 0 : c.scrollTop + c.clientHeight < c.scrollHeight - 1);
  if (!potDesplacar && e.cancelable) e.preventDefault();
}, { passive: false });
