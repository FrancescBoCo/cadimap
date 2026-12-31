// Mapes en relleu de la portada: el parc alçat i amb ombra sobre el terreny, en verd i blanc.
// Es dibuixen al navegador amb dades d'elevació (Terrain Tiles) i es desen per al proper cop.
(() => {
  const punts = t => t.split(' ').map(p => p.split(',').map(n => n / 1000));
  const ZONES = {
    cadi: CONTORNS.cadi[0],
    aigues: CONTORNS.aigues[0],
    costa: CONTORNS.costa[0],
    garrotxa: CONTORNS.garrotxa[0],
    montserrat: CONTORNS.montserrat[0]
  };
  // El Delta: termes municipals d'OpenStreetMap (segueixen la costa), retallats per la banda de terra endins
  const DELTA = ['600,40713 600,40707 617,40706 674,40721 687,40713 754,40710 778,40696 793,40694 817,40706 864,40721 846,40728 850,40728 851,40731 860,40733 867,40728 862,40736 858,40737 856,40737 852,40736 859,40737 847,40731 840,40731 828,40734 772,40789 747,40794 733,40793 727,40790 725,40787 733,40790 783,40773 785,40769 762,40762 737,40767 722,40778 717,40778 708,40766 701,40770 632,40731 613,40719 612,40712 600,40713',
    '673,40720 684,40710 679,40700 695,40688 706,40687 795,40657 856,40685 866,40694 877,40717 873,40730 861,40719 843,40716 791,40694 769,40700 754,40710 687,40713 673,40720',
    '533,40679 544,40656 539,40647 562,40643 576,40649 602,40642 627,40653 657,40635 663,40626 683,40636 708,40636 733,40640 751,40635 795,40657 706,40687 695,40688 679,40700 684,40710 674,40721 619,40706 593,40709 579,40716 568,40747 551,40746 545,40719 533,40694 533,40679',
    '534,40641 573,40623 580,40604 605,40609 598,40620 607,40623 608,40617 663,40626 657,40635 627,40653 602,40642 576,40649 561,40643 539,40647 534,40641',
    '592,40579 598,40564 617,40552 639,40552 668,40559 701,40580 751,40635 743,40635 708,40591 684,40589 672,40593 638,40582 617,40586 615,40579 602,40576 592,40579',
    '642,40821 654,40804 674,40782 708,40766 712,40775 721,40779 705,40791 701,40807 712,40812 736,40824 721,40843 691,40851 669,40833 659,40823 642,40821',
    '613,40809 630,40779 640,40755 641,40736 701,40770 672,40784 654,40804 646,40821 613,40809',
    '573,40733 579,40716 600,40707 612,40712 613,40719 641,40736 640,40756 630,40779 615,40802 607,40807 610,40786 604,40780 611,40762 588,40752 588,40735 573,40733'].map(punts);
  const LLACUNA = punts('640,40643 654,40639 667,40641 676,40646 686,40652 678,40653 670,40659 653,40655 648,40643 640,40643');
  const RIU = punts('570,40712 600,40709 617,40706 674,40721 687,40713 754,40710 778,40696 793,40694 817,40706 864,40721 885,40724');
  const TALL = punts('715,40860 700,40795 640,40750 575,40712 585,40660 600,40620 560,40500 1000,40500 1000,40860');
  ZONES.delta = TALL.slice(0, 6).concat(punts('625,40552 877,40700 733,40824'));
  const W = 800, H = 480, ALT = 9;
  const VERD = [[0, 47, 125, 79], [.3, 95, 174, 118], [.62, 191, 227, 198], [.85, 236, 247, 238], [1, 255, 255, 255]];
  const mx = lon => (lon + 180) / 360;
  const my = lat => (1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2;
  const llenc = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
  const imatge = url => new Promise((ok, ko) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = ko; i.src = url; });

  async function dibuixa(id) {
    const P = ZONES[id].map(([lon, lat]) => [mx(lon), my(lat)]);
    const xs = P.map(p => p[0]), ys = P.map(p => p[1]);
    let w = (Math.max(...xs) - Math.min(...xs)) * 1.18, h = (Math.max(...ys) - Math.min(...ys)) * 1.18;
    if (w / h > W / H) h = w * H / W; else w = h * W / H;
    const x0 = (Math.max(...xs) + Math.min(...xs) - w) / 2, y0 = (Math.max(...ys) + Math.min(...ys) - h) / 2;
    const z = Math.max(8, Math.min(12, Math.ceil(Math.log2(W / (256 * w))))), n = 256 * 2 ** z;
    const tx = Math.floor(x0 * n / 256), ty = Math.floor(y0 * n / 256);
    const nx = Math.floor((x0 + w) * n / 256) - tx + 1, ny = Math.floor((y0 + h) * n / 256) - ty + 1;
    const mosaic = llenc(nx * 256, ny * 256), gm = mosaic.getContext('2d', { willReadFrequently: true });
    const peticions = [];
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++)
      peticions.push(imatge(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${tx + i}/${ty + j}.png`).then(im => gm.drawImage(im, i * 256, j * 256)));
    await Promise.all(peticions);
    const D = gm.getImageData(0, 0, mosaic.width, mosaic.height).data, MW = mosaic.width;
    const cota = (x, y) => { const k = (y * MW + x) * 4; return D[k] * 256 + D[k + 1] + D[k + 2] / 256 - 32768; };
    const E = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const u = (x0 + x / W * w) * n - tx * 256, v = (y0 + y / H * h) * n - ty * 256;
      const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
      E[y * W + x] = cota(i, j) * (1 - a) * (1 - b) + cota(i + 1, j) * a * (1 - b) + cota(i, j + 1) * (1 - a) * b + cota(i + 1, j + 1) * a * b;
    }
    // Retall: dins del límit (i, a la costa, per sobre del mar)
    const retall = llenc(W, H), gr = retall.getContext('2d', { willReadFrequently: true });
    const pinta = llista => { gr.beginPath(); llista.forEach(([x, y]) => gr.lineTo((x - x0) / w * W, (y - y0) / h * H)); gr.fill(); };
    const merc = l => l.map(([lon, lat]) => [mx(lon), my(lat)]);
    if (id === 'delta') {
      DELTA.forEach(l => pinta(merc(l)));
      gr.globalCompositeOperation = 'destination-in'; pinta(merc(TALL));
      gr.globalCompositeOperation = 'destination-out'; pinta(merc(LLACUNA));
    } else pinta(P);
    const M = gr.getImageData(0, 0, W, H).data;
    const pla = id === 'delta';
    const dins = i => M[i * 4 + 3] > 127 && (pla || E[i] > .5);
    const cotes = []; for (let i = 0; i < W * H; i += 7) if (dins(i)) cotes.push(E[i]);
    cotes.sort((a, b) => a - b);
    const lo = cotes[Math.floor(cotes.length * .02)] ?? 0, hi = cotes[Math.floor(cotes.length * .99)] ?? 1;
    // Metres per píxel, per a l'ombrejat
    const lat = ZONES[id][0][1], mpp = w / W * 40075016 * Math.cos(lat * Math.PI / 180);
    const fons = llenc(W, H), relleu = llenc(W, H), silueta = llenc(W, H);
    const F = new ImageData(W, H), R = new ImageData(W, H), S = new ImageData(W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, k = i * 4;
      const dx = (E[y * W + Math.min(W - 1, x + 1)] - E[y * W + Math.max(0, x - 1)]) / (2 * mpp) * 3;
      const dy = (E[Math.min(H - 1, y + 1) * W + x] - E[Math.max(0, y - 1) * W + x]) / (2 * mpp) * 3;
      // Llum des del nord-oest, a 45°
      const llum = Math.max(0, (dx * .5 + dy * .5 + .707) / Math.sqrt(dx * dx + dy * dy + 1));
      const mar = E[i] <= .5 && !(pla && dins(i));
      const o = mar ? 1 : .8 + .27 * llum;
      F.data.set(mar ? [205, 233, 211, 255] : [240 * o, 247 * o, 241 * o, 255], k);
      if (!dins(i)) continue;
      const t = pla ? .34 : Math.max(0, Math.min(1, (E[i] - lo) / (hi - lo || 1)));
      const s = VERD.findIndex(c => c[0] >= t), b = VERD[Math.max(1, s)], a = VERD[Math.max(1, s) - 1];
      const f = (t - a[0]) / (b[0] - a[0]), m = pla ? 1 : .58 + .62 * llum;
      R.data.set([1, 2, 3].map(c => Math.min(255, (a[c] + (b[c] - a[c]) * f) * m)).concat(255), k);
      S.data.set([38, 100, 63, 255], k);
    }
    fons.getContext('2d').putImageData(F, 0, 0);
    relleu.getContext('2d').putImageData(R, 0, 0);
    silueta.getContext('2d').putImageData(S, 0, 0);
    const c = llenc(W, H), g = c.getContext('2d');
    g.drawImage(fons, 0, 0);
    g.save(); g.shadowColor = 'rgba(31,92,54,.5)'; g.shadowBlur = 18; g.shadowOffsetX = 16; g.shadowOffsetY = 18;
    g.drawImage(silueta, 0, 0); g.restore();
    for (let d = 1; d < ALT; d++) g.drawImage(silueta, 0, -d);
    g.drawImage(relleu, 0, -ALT);
    if (pla) {
      g.beginPath();
      RIU.forEach(([lon, lat]) => g.lineTo((mx(lon) - x0) / w * W, (my(lat) - y0) / h * H - ALT));
      g.globalCompositeOperation = 'source-over'; g.strokeStyle = '#eef8f0'; g.lineWidth = 7; g.lineJoin = g.lineCap = 'round'; g.stroke();
    }
    return new Promise(ok => c.toBlob(ok, 'image/jpeg', .9));
  }

  async function mostra(li) {
    const id = li.dataset.zona, clau = new URL(`relleu-${id}-${id === 'delta' ? 4 : 2}.jpg`, location.href).href;
    const cau = await caches.open('cadi-mapes-v1').catch(() => null);
    let desat = await cau?.match(clau), blob = desat && await desat.blob();
    if (!blob) {
      blob = await dibuixa(id);
      cau?.put(clau, new Response(blob, { headers: { 'content-type': 'image/jpeg' } })).catch(() => {});
    }
    const img = Object.assign(new Image(), { src: URL.createObjectURL(blob), alt: '', className: 'mapa-zona' });
    li.querySelector('svg')?.replaceWith(img);
  }
  // Si no es pot (sense connexió el primer cop), es queda el dibuix
  let fet = false;
  const comenca = () => {
    if (fet || location.hash === '#cadi') return;
    fet = true;
    document.querySelectorAll('.zones li[data-zona]').forEach(li => mostra(li).catch(e => console.warn('Mapa de zona no disponible', e)));
  };
  addEventListener('hashchange', comenca);
  comenca();
})();

// Botó «i» del peu: obre i tanca el requadre amb les fonts de dades
(() => {
  const boto = document.querySelector('#b-fonts'), caixa = document.querySelector('#fonts');
  const obre = si => { caixa.hidden = !si; boto.setAttribute('aria-expanded', si); };
  boto.onclick = () => obre(caixa.hidden);
  document.addEventListener('click', e => { if (!caixa.hidden && e.target !== boto && !caixa.contains(e.target)) obre(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') obre(false); });
})();
