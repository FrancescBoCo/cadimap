/* Lectura de fitxers, càlculs i emmagatzematge de rutes */
'use strict';
const Dades = (() => {
  const R = 6371008.8, rad = d => d * Math.PI / 180;
  function metres(a, b) {
    const dLat = rad(b[1] - a[1]), dLon = rad(b[0] - a[0]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  // ETRS89 / UTM 31N -> lon,lat
  function utm31([e, n, z]) {
    const a = 6378137, f = 1 / 298.257222101, e2 = f * (2 - f), ep = e2 / (1 - e2), k = 0.9996;
    const mu = n / k / (a * (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256));
    const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
    const p = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu) + (151 * e1 ** 3 / 96) * Math.sin(6 * mu);
    const C = ep * Math.cos(p) ** 2, T = Math.tan(p) ** 2, s = 1 - e2 * Math.sin(p) ** 2;
    const N = a / Math.sqrt(s), M = a * (1 - e2) / s ** 1.5, D = (e - 500000) / (N * k);
    const lat = p - (N * Math.tan(p) / M) * (D ** 2 / 2 - (5 + 3 * T + 10 * C - 4 * C ** 2 - 9 * ep) * D ** 4 / 24 + (61 + 90 * T + 298 * C + 45 * T ** 2 - 252 * ep - 3 * C ** 2) * D ** 6 / 720);
    const lon = (D - (1 + 2 * T + C) * D ** 3 / 6 + (5 - 2 * C + 28 * T - 3 * C ** 2 + 8 * ep + 24 * T ** 2) * D ** 5 / 120) / Math.cos(p);
    const out = [3 + lon * 180 / Math.PI, lat * 180 / Math.PI];
    if (Number.isFinite(z)) out.push(z);
    return out;
  }
  const net = p => {
    if (!Array.isArray(p)) return null;
    let q = p.map(Number);
    if (Math.abs(q[0]) > 1000) q = utm31(q);
    if (!Number.isFinite(q[0]) || !Number.isFinite(q[1]) || Math.abs(q[0]) > 180 || Math.abs(q[1]) > 90) return null;
    return Number.isFinite(q[2]) ? [q[0], q[1], q[2]] : [q[0], q[1]];
  };
  const net_segs = segs => segs.map(s => s.map(net).filter(Boolean)).filter(s => s.length > 1);

  const tags = (el, n) => Array.from(el.getElementsByTagNameNS('*', n));
  const fill = (el, n) => Array.from(el.children).find(c => c.localName === n)?.textContent.trim() || '';

  function xml(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('XML mal format');
    return doc;
  }
  function gpx(text, base) {
    const d = xml(text), out = [];
    const punt = p => {
      const e = fill(p, 'ele');
      return [p.getAttribute('lon'), p.getAttribute('lat'), ...(e === '' ? [] : [e])];
    };
    const trks = tags(d, 'trk');
    for (const t of trks) out.push({ nom: fill(t, 'name'), segs: tags(t, 'trkseg').map(s => tags(s, 'trkpt').map(punt)) });
    if (!trks.length) for (const r of tags(d, 'rte')) out.push({ nom: fill(r, 'name'), segs: [tags(r, 'rtept').map(punt)] });
    if (out.length === 1) out[0].nom ||= base;
    return out;
  }
  function kml(text) {
    const d = xml(text), out = [];
    for (const pm of tags(d, 'Placemark')) {
      const segs = tags(pm, 'LineString').map(l => (tags(l, 'coordinates')[0]?.textContent || '').trim().split(/\s+/).map(c => c.split(',')));
      for (const t of tags(pm, 'Track')) segs.push(tags(t, 'coord').map(c => c.textContent.trim().split(/\s+/)));
      if (segs.length) out.push({ nom: fill(pm, 'name'), segs });
    }
    return out;
  }
  function geojson(obj) {
    const out = [];
    const visita = (g, props) => {
      if (!g) return;
      if (g.type === 'FeatureCollection') g.features.forEach(f => visita(f));
      else if (g.type === 'Feature') visita(g.geometry, g.properties || {});
      else if (g.type === 'GeometryCollection') g.geometries.forEach(x => visita(x, props));
      else if (g.type === 'LineString' || g.type === 'MultiLineString') {
        const k = Object.keys(props || {}).find(k => /^(name|nom|nom_?ruta|itinerari|title|titol)$/i.test(k));
        out.push({ nom: k ? String(props[k] ?? '') : '', segs: g.type === 'LineString' ? [g.coordinates] : g.coordinates });
      }
    };
    visita(obj);
    return out;
  }
  function agrupa(rutes, base) {
    const m = new Map();
    rutes.forEach((r, i) => {
      const clau = r.nom || `#${i}`;
      if (!m.has(clau)) m.set(clau, { nom: r.nom || (rutes.length > 1 ? `${base} ${i + 1}` : base), segs: [] });
      m.get(clau).segs.push(...r.segs);
    });
    return [...m.values()];
  }

  async function llegeix(nomFitxer, buf) {
    const ext = nomFitxer.split('.').pop().toLowerCase();
    const base = nomFitxer.replace(/^.*\//, '').replace(/\.[^.]+$/, '').replace(/_+/g, ' ');
    const txt = () => new TextDecoder().decode(buf);
    let out;
    if (ext === 'gpx') out = gpx(txt(), base);
    else if (ext === 'kml') out = kml(txt());
    else if (ext === 'geojson' || ext === 'json') out = geojson(JSON.parse(txt()));
    else if (ext === 'zip' || ext === 'kmz') {
      const z = fflate.unzipSync(new Uint8Array(buf));
      const noms = Object.keys(z).filter(n => !n.startsWith('__MACOSX'));
      if (noms.some(n => /\.shp$/i.test(n))) {
        const g = await shp(buf);
        out = [].concat(g).flatMap(geojson);
      } else {
        out = [];
        for (const n of noms.filter(n => /\.(gpx|kml|kmz|geojson|json)$/i.test(n)))
          out.push(...await llegeix(/doc\.kml$/i.test(n) ? base + '.kml' : n, z[n].slice().buffer));
        return out;
      }
    } else throw new Error('format no admès');
    out = out.map(r => ({ nom: r.nom, segs: net_segs(r.segs) })).filter(r => r.segs.length);
    return agrupa(out, base);
  }

  function identificador(r) {
    const s = r.nom + JSON.stringify(r.segs.map(x => [x.length, x[0].slice(0, 2), x.at(-1).slice(0, 2)]));
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return 'r' + (h >>> 0).toString(36);
  }

  // Calcula distància, desnivell, temps i dificultat. altitud(lon,lat) omple els punts sense cota.
  async function calcula(r, altitud) {
    const tots = r.segs.flat();
    if (tots.filter(p => p.length > 2 && p[2] !== 0).length < tots.length * 0.9) {
      for (const s of r.segs) for (let i = 0; i < s.length; i++) {
        const h = await altitud(s[i][0], s[i][1]);
        s[i] = h == null ? s[i].slice(0, 2) : [s[i][0], s[i][1], Math.round(h)];
      }
    }
    let dist = 0, puja = 0, baixa = 0, ref = null, min = Infinity, max = -Infinity;
    const perfil = [];
    for (const s of r.segs) {
      ref = null;
      s.forEach((p, i) => {
        if (i) dist += metres(s[i - 1], p);
        const h = p.length > 2 ? p[2] : null;
        if (h != null) {
          min = Math.min(min, h); max = Math.max(max, h);
          if (ref == null) ref = h;
          else if (Math.abs(h - ref) >= 5) { h > ref ? puja += h - ref : baixa += ref - h; ref = h; }
        }
        perfil.push({ d: dist, h, p: [p[0], p[1]] });
      });
    }
    const teCota = Number.isFinite(min);
    const th = dist / 4000, tv = puja / 400 + baixa / 600;
    const esforc = dist / 1000 + puja / 100;
    return {
      ...r, dist, puja: teCota ? puja : null, baixa: teCota ? baixa : null,
      min: teCota ? min : null, max: teCota ? max : null,
      temps: Math.max(th, tv) + Math.min(th, tv) / 2,
      dificultat: esforc < 8 ? 'Fàcil' : esforc < 17 ? 'Moderada' : 'Exigent',
      perfil
    };
  }

  // IndexedDB: només es desa nom i geometria
  const obre = () => new Promise((ok, ko) => {
    const q = indexedDB.open('cadi', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('rutes', { keyPath: 'id' });
    q.onsuccess = () => ok(q.result); q.onerror = () => ko(q.error);
  });
  async function magatzem(mode, fn) {
    const db = await obre();
    return new Promise((ok, ko) => {
      const t = db.transaction('rutes', mode), q = fn(t.objectStore('rutes'));
      t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => ko(t.error);
    });
  }

  return {
    metres, llegeix, calcula, identificador,
    desa: r => magatzem('readwrite', s => s.put({ id: r.id, nom: r.nom, segs: r.segs })),
    totes: () => magatzem('readonly', s => s.getAll()),
    elimina: id => magatzem('readwrite', s => s.delete(id)),
    buida: () => magatzem('readwrite', s => s.clear())
  };
})();
