/* KasaTrace map: every map on the website, citizen and staff, comes from here. It shows one of three:
     google  Google Maps, when config.js has a key
     tiles   OpenStreetMap: no key, or Google cannot load or refuses the key
     drawn   the drawn RR Nagar map that the app supplies: tiles are off, or cannot load
   Markers and lines use latitude/longitude in all three. */
(function(){
'use strict';
const TS = 256, MINZ = 3, MAXZ = 19;
const TILE_URL = (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
const rad = d => d * Math.PI / 180;
function project(lat, lng, z){
  const s = TS * Math.pow(2, z), sin = Math.min(0.9999, Math.max(-0.9999, Math.sin(rad(lat))));
  return [(lng + 180) / 360 * s, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * s];
}
function unproject(x, y, z){
  const s = TS * Math.pow(2, z), n = Math.PI - 2 * Math.PI * y / s;
  return [180 / Math.PI * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))), x / s * 360 - 180];
}
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const okLL = p => p && isFinite(+p[0]) && isFinite(+p[1]) && Math.abs(+p[0]) <= 90 && Math.abs(+p[1]) <= 180;

/* ---------- Google Maps ---------- */
const GKEY = String((window.KTConfig || {}).googleMapsKey || '').trim();
const GMAXZ = 21, GWAIT = 8000;
let gmaps = null;                     // google.maps, once it has loaded
let gState = GKEY ? 'idle' : 'off';   // idle, loading, ready; slow: still loading after GWAIT; off: no key, or not usable on this visit
const gUsers = new Set();             // the maps on the screen that use Google or wait for it
const spare = [];                     // Google maps that left the screen, ready to be shown again

function loadGoogle(){
  if (gState !== 'idle') return;
  gState = 'loading';
  window.gm_authFailure = () => googleOff(true);   // Google calls this by name when it refuses the key
  window.ktGoogleReady = () => google.maps.importLibrary('maps').then(() => {
    if (gState === 'off') return;
    gmaps = google.maps; gState = 'ready'; [...gUsers].forEach(u => u.start());
  }, () => googleOff());
  const s = document.createElement('script');
  s.async = true; s.onerror = () => googleOff();
  s.src = 'https://maps.googleapis.com/maps/api/js?' + new URLSearchParams({key: GKEY, v: 'weekly', loading: 'async', callback: 'ktGoogleReady', region: 'IN', language: document.documentElement.lang || 'en'});
  document.head.appendChild(s);
  setTimeout(() => { if (gState === 'loading'){ gState = 'slow'; [...gUsers].forEach(u => u.leave()); } }, GWAIT);   // the next map tries Google again
}
function googleOff(keyProblem){
  if (gState === 'off') return;
  gState = 'off'; spare.length = 0;
  console.warn('KasaTrace: the map shows OpenStreetMap, because ' + (keyProblem ? 'Google did not accept the key in config.js. Google\'s own message above says why: often it is the key\'s website restriction, billing, or the Maps JavaScript API not being enabled.' : 'Google Maps could not load.'));
  [...gUsers].forEach(u => u.leave());
}
/* Google bills each map it makes, and the app rebuilds its screens often. So a map that leaves the screen is kept and
   shown again by the next one: usually one Google map for a whole visit, however many screens show it. */
function takeGoogle(el, center, zoom){
  const scheme = document.documentElement.dataset.mode === 'dark' ? 'DARK' : 'LIGHT';   // cannot change once the map is made
  const view = {center: {lat: center[0], lng: center[1]}, zoom}, i = spare.findIndex(x => x.scheme === scheme);
  if (i >= 0){ const g = spare.splice(i, 1)[0]; el.prepend(g.box); g.map.moveCamera(view); return g; }
  const box = document.createElement('div'), div = document.createElement('div');
  box.className = 'km-gbox'; box.appendChild(div); el.prepend(box);
  const g = {box, scheme, user: null, panes: null};   // user: the screen that shows it now
  g.map = new gmaps.Map(div, Object.assign({colorScheme: scheme, backgroundColor: getComputedStyle(el).backgroundColor, disableDefaultUI: true, clickableIcons: false,
    gestureHandling: 'greedy', minZoom: MINZ, maxZoom: GMAXZ}, view));
  const moved = () => { const c = g.map.getCenter(); if (g.user && c) g.user.moved([c.lat(), c.lng()], g.map.getZoom()); };
  g.map.addListener('center_changed', moved); g.map.addListener('zoom_changed', moved);
  g.map.addListener('click', e => { if (g.user) g.user.tap(e.latLng.lat(), e.latLng.lng()); });
  g.ov = new gmaps.OverlayView();     // carries our markers and lines, so they move with the map
  g.ov.onAdd = () => { g.panes = g.ov.getPanes(); if (g.user) g.user.attach(); };
  g.ov.draw = () => { if (g.user) g.user.draw(); };
  g.ov.onRemove = () => {};
  g.ov.setMap(g.map);
  // for some problems, such as billing, Google does not call gm_authFailure: it darkens the map and adds a dialog with this help link
  new MutationObserver(() => { if (div.querySelector('a[href*="/javascript/error-messages"]')) googleOff(true); }).observe(div, {childList: true});
  return g;
}

function create(el, opts){
  opts = Object.assign({center: [12.9268, 77.5212], zoom: 15, tiles: true, toXY: null, drawn: null, onTap: null, label: 'Map', attribution: true}, opts || {});
  let center = opts.center.slice(), zoom = Math.round(opts.zoom), W = 0, H = 0, raf = 0, dead = false;
  let mode = !opts.tiles ? 'drawn' : gState === 'off' || gState === 'slow' ? 'tiles' : 'google', tileOk = 0, tileBad = 0, fitted = false;
  let g = null, placedFor = '';   // the Google map shown here, and the view its markers were last placed for
  let markers = [], lines = [], picking = false;
  el.classList.add('km'); el.innerHTML = '';
  el.setAttribute('role', 'region'); el.setAttribute('aria-label', opts.label);
  const tilesL = document.createElement('div'); tilesL.className = 'km-tiles';
  const svgNS = 'http://www.w3.org/2000/svg';
  const linesL = document.createElementNS(svgNS, 'svg'); linesL.setAttribute('class', 'km-lines'); linesL.setAttribute('aria-hidden', 'true');
  const marksL = document.createElement('div'); marksL.className = 'km-marks';
  const ui = document.createElement('div'); ui.className = 'km-ui';
  el.append(tilesL, linesL, marksL, ui);
  const tileEls = new Map();

  function setMode(m){
    mode = m; el.classList.toggle('km-drawn', m === 'drawn'); el.classList.toggle('km-tiled', m === 'tiles'); el.classList.toggle('km-google', m === 'google');
    tilesL.innerHTML = ''; tileEls.clear();
    if (m === 'drawn') tilesL.innerHTML = opts.drawn ? opts.drawn() : '';
    ui.innerHTML = (m !== 'drawn' ? `<div class="km-zoom"><button type="button" data-z="1" aria-label="Zoom in">+</button><button type="button" data-z="-1" aria-label="Zoom out">−</button></div>` : '')
      + (m === 'google' ? '<span class="km-load"><span class="spin"></span></span>' : '')
      + (opts.attribution && m === 'tiles' ? `<a class="km-attr" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>` : '');
    if (m === 'google') el.removeAttribute('tabindex'); else el.tabIndex = 0;   // Google's map takes the keyboard itself
    draw();
  }

  /* ---------- this map on Google Maps ---------- */
  const user = {
    start(){
      if (dead || g || mode !== 'google') return;
      g = takeGoogle(el, center, zoom); g.user = user; placedFor = '';
      g.map.setOptions({draggableCursor: picking ? 'crosshair' : null});
      const w = ui.querySelector('.km-load'); if (w) w.remove();
      if (g.panes){ user.attach(); draw(); }
    },
    attach(){ g.panes.overlayLayer.appendChild(linesL); g.panes.overlayMouseTarget.appendChild(marksL); },
    draw(){   // Google asks for this often; markers only need placing again when the map's own pixels have moved
      const c = opts.center, k = pos(c[0], c[1]).concat(pos(c[0] + 0.01, c[1] + 0.01)).join();
      if (k !== placedFor){ placedFor = k; draw(); }
    },
    moved(c, z){ center = c; zoom = z; },
    tap(lat, lng){ if (opts.onTap) opts.onTap({lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6}); },
    leave(){ if (dead || mode !== 'google') return; dropGoogle(); zoom = Math.min(MAXZ, Math.round(zoom)); setMode('tiles'); }
  };
  function dropGoogle(){
    gUsers.delete(user); if (!g) return;
    el.insertBefore(linesL, ui); el.insertBefore(marksL, ui);
    g.user = null; g.box.remove(); if (gState !== 'off') spare.push(g); g = null;
  }
  const canPlace = () => mode !== 'google' || !!(g && g.panes);

  /* ---------- where things go ---------- */
  function origin(){ const c = project(center[0], center[1], zoom); return [c[0] - W / 2, c[1] - H / 2]; }
  function pos(lat, lng, xy){
    if (mode === 'drawn'){
      if (!xy) xy = opts.toXY ? opts.toXY(lat, lng) : [0, 0];
      return [xy[0] / 360 * W, xy[1] / 460 * H];
    }
    if (mode === 'google'){ const q = g.ov.getProjection().fromLatLngToDivPixel({lat: +lat, lng: +lng}); return [q.x, q.y]; }
    const o = origin(), p = project(lat, lng, zoom);
    return [p[0] - o[0], p[1] - o[1]];
  }
  function toLL(px, py){
    if (mode === 'drawn') return window.KTSeed ? window.KTSeed.toLL(px / W * 360, py / H * 460) : center;
    const o = origin(); return unproject(o[0] + px, o[1] + py, zoom);
  }

  /* ---------- drawing ---------- */
  function drawTiles(){
    if (mode !== 'tiles') return;
    const o = origin(), n = Math.pow(2, zoom);
    const x0 = Math.floor(o[0] / TS), x1 = Math.floor((o[0] + W) / TS), y0 = Math.max(0, Math.floor(o[1] / TS)), y1 = Math.min(n - 1, Math.floor((o[1] + H) / TS));
    const want = new Set();
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++){
      const wx = ((tx % n) + n) % n, key = zoom + '/' + wx + '/' + ty;
      want.add(key + '@' + tx);
      let img = tileEls.get(key + '@' + tx);
      if (!img){
        img = new Image(); img.className = 'km-tile'; img.alt = ''; img.draggable = false; img.decoding = 'async';
        img.referrerPolicy = 'strict-origin-when-cross-origin';
        img.onload = () => { tileOk++; img.classList.add('in'); };
        img.onerror = () => { tileBad++; img.remove(); if (!tileOk && tileBad >= 3 && opts.drawn) setMode('drawn'); };
        img.src = TILE_URL(zoom, wx, ty);
        tileEls.set(key + '@' + tx, img); tilesL.appendChild(img);
      }
      img.style.transform = `translate(${Math.round(tx * TS - o[0])}px,${Math.round(ty * TS - o[1])}px)`;
    }
    for (const [k, img] of tileEls) if (!want.has(k)){ img.remove(); tileEls.delete(k); }
  }
  function drawLines(){
    if (!canPlace()) return;
    linesL.setAttribute('width', W); linesL.setAttribute('height', H); linesL.setAttribute('viewBox', `0 0 ${W} ${H}`);
    linesL.innerHTML = lines.filter(l => Array.isArray(l.path) && l.path.length > 1).map(l => {
      // the drawn map has its own street positions for a line (xy), when the app gives them
      const useXY = mode === 'drawn' && Array.isArray(l.xy) && l.xy.length === l.path.length;
      const pts = (useXY ? l.xy.map(q => pos(0, 0, q)) : l.path.filter(okLL).map(p => pos(+p[0], +p[1]))).map(q => q.map(v => v.toFixed(1)).join(',')).join(' ');
      const w = l.width || 5, dash = l.dash ? ` stroke-dasharray="${esc(l.dash)}"` : '';
      return `<polyline points="${pts}" fill="none" stroke="${l.dash ? 'var(--km-band,#fff)' : 'var(--km-halo,#fff)'}" stroke-width="${w + 3}" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>`
        + `<polyline points="${pts}" fill="none" stroke="${esc(l.color || '#0B7A47')}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${dash} opacity="${l.opacity || 0.9}"/>`
        + (l.dots ? l.path.filter(okLL).map((p, i) => { const q = useXY ? pos(0, 0, l.xy[i]) : pos(+p[0], +p[1]); return `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="5" fill="#fff" stroke="${esc(l.color || '#0B7A47')}" stroke-width="2.5"/>`; }).join('') : '');
    }).join('');
  }
  const mkEls = new Map();
  /* How far each pin stands from its own place. Places and homes (m.solid) never move. The sign of a street (m.along: points of the street to choose from) stands
     just above or below it, where it hides least and is not on another street. A report (m.aside) that would hide under another pin steps aside, as little as
     needed. All of this depends on the zoom, not on where the map has been moved to, so it is worked out once per zoom. */
  let rev = 0, arranged = null;
  function arrange(list){
    const c = opts.center, r = pos(c[0], c[1]), q1 = pos(c[0] + 0.01, c[1] + 0.01), key = [mode, W, H, rev, Math.round((q1[0] - r[0]) * 10), Math.round((q1[1] - r[1]) * 10)].join();
    if (arranged && arranged.key === key) return arranged;
    const by = new Map(), near = new Set(), taken = [], drawn = mode === 'drawn', signs = list.filter(m => m.along);
    const size = m => { const e = mkEls.get(m.id), f = e.firstChild; if (!e._size || !e._size.w) e._size = f ? {w: f.offsetWidth, h: f.offsetHeight} : {w: 0, h: 0}; return e._size; };
    const over = (x, y, s, t, gap) => Math.max(0, (t.w + s.w) / 2 + gap - Math.abs(t.x - x)) * Math.max(0, (t.h + s.h) / 2 + gap - Math.abs(t.y - y));   // the area where two pins meet
    const free = (x, y, s) => !taken.some(t => over(x, y, s, t, -1));
    const put = (m, p, x, y, s, more) => {
      by.set(m.id, Object.assign({dx: x - p[0], dy: y - p[1]}, more)); if (!s) return;
      taken.filter(t => over(x, y, s, t, 10)).forEach(t => near.add(t.id).add(m.id));   // close together: no enlarged tap areas
      taken.push({id: m.id, x, y, w: s.w, h: s.h});
    };
    list.filter(m => !m.along && !m.aside).forEach(m => { const p = spotOn(m); put(m, p, p[0], p[1], m.solid ? size(m) : null); });
    signs.forEach(m => {
      const p = spotOn(m), s = size(m), half = s.w / 2 + 4, others = [].concat(...signs.filter(o => o !== m).map(o => o.along.map(spotOn)));
      let best = null;
      m.along.map(spotOn).forEach((q, i) => {
        const x = drawn ? Math.max(half, Math.min(W - half, q[0])) : q[0];   // the drawn map cannot be moved, so its signs stay inside it
        for (let step = 0; step < 5; step++) for (const way of [-1, 1]){
          const y = q[1] + way * (s.h / 2 + 12 + step * 8);
          let cost = step * 6 + i * 2 + (way > 0 ? 3 : 0) + (drawn && (y < s.h / 2 + 2 || y > H - s.h / 2 - 2) ? 500 : 0);
          taken.forEach(t => { cost += 250 * over(x, y, s, t, -1) / Math.min(t.w * t.h, s.w * s.h); });
          others.forEach(o => { if (Math.abs(o[0] - x) < s.w / 2 + 4 && Math.abs(o[1] - y) < s.h / 2 + 4) cost += 15; });
          if (!best || cost < best.cost) best = {cost, x, y, under: way > 0, tail: Math.max(14 - half, Math.min(half - 14, q[0] - x))};
        }
      });
      put(m, p, best.x, best.y, s, {tail: best.tail, under: best.under});
    });
    list.filter(m => m.aside).forEach(m => {
      const p = spotOn(m), s = size(m), far = t => Math.hypot(t.x - p[0], t.y - p[1]); let best = p;
      if (!free(p[0], p[1], s)){
        const t = taken.filter(t => over(p[0], p[1], s, t, -1)).sort((a, b) => far(a) - far(b))[0], to = far(t) < 2 ? -0.9 : Math.atan2(p[1] - t.y, p[0] - t.x);   // away from the pin in its way
        look: for (let d = 4; d <= 80; d += 4) for (let k = 0; k < 12; k++){
          const a = to + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI / 6, x = p[0] + Math.cos(a) * d, y = p[1] + Math.sin(a) * d;
          if (free(x, y, s)){ best = [x, y]; break look; }
        }
      }
      put(m, p, best[0], best[1], s);
    });
    return (arranged = {key, by, near});
  }
  const spotOn = q => pos(q.lat, q.lng, mode === 'drawn' && Array.isArray(q.xy) ? q.xy : null);
  function drawMarkers(){
    if (!canPlace()) return;
    const list = markers.filter(m => okLL([m.lat, m.lng])), keep = new Set(list.map(m => m.id));
    list.forEach(m => {
      let e = mkEls.get(m.id);
      if (!e){
        e = document.createElement(m.onClick ? 'button' : 'div');
        e.className = 'km-mk'; if (m.onClick) e.type = 'button';
        if (g && m.onClick) gmaps.OverlayView.preventMapHitsFrom(e);   // a tap on a marker is not a tap on the map
        mkEls.set(m.id, e); marksL.appendChild(e);
        e._html = null;
      }
      const cls = 'km-mk ' + (m.cls || '') + (m.anim ? ' anim' : '');
      if (e._cls !== cls){ e.className = e._cls = cls; e._size = null; }
      if (e._html !== m.html){ e.innerHTML = m.html || '<span class="km-dot"></span>'; e._html = m.html; e._size = null; }
      if (m.title){ e.title = m.title; e.setAttribute('aria-label', m.title); }
      e.onclick = m.onClick ? (ev => { ev.stopPropagation(); m.onClick(m); }) : null;
      e.style.zIndex = m.z || 1;
    });
    for (const [id, e] of mkEls) if (!keep.has(id)){ e.remove(); mkEls.delete(id); }
    const {by, near} = arrange(list);
    list.forEach(m => {
      const e = mkEls.get(m.id), p = spotOn(m), o = by.get(m.id);
      e.classList.toggle('near', near.has(m.id)); e.classList.toggle('under', !!o.under);
      if (o.tail != null) e.style.setProperty('--tail', o.tail.toFixed(1) + 'px');
      e.style.transform = `translate(${(p[0] + o.dx).toFixed(1)}px,${(p[1] + o.dy).toFixed(1)}px)`;
    });
  }
  // when the view changes, a truck jumps to its place with the map; it only glides when it has really moved (setMarkers)
  function draw(){ if (dead) return; W = el.clientWidth; H = el.clientHeight; marksL.classList.add('km-still'); drawTiles(); drawLines(); drawMarkers(); }
  const drawSoon = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };

  /* ---------- moving the map ---------- */
  function setZoom(z, px, py){
    z = Math.max(MINZ, Math.min(MAXZ, Math.round(z)));
    if (z === zoom || mode !== 'tiles') return;
    if (px == null){ px = W / 2; py = H / 2; }
    const ll = toLL(px, py);                       // keep the point under the finger in place
    zoom = z;
    const p = project(ll[0], ll[1], zoom);
    center = unproject(p[0] - px + W / 2, p[1] - py + H / 2, zoom);
    tilesL.innerHTML = ''; tileEls.clear();
    drawSoon();
  }
  function showView(){   // put the current center and zoom on the screen
    if (g) g.map.moveCamera({center: {lat: center[0], lng: center[1]}, zoom});
    else { tilesL.querySelectorAll('.km-tile').forEach(n => n.remove()); tileEls.clear(); }
    draw();
  }
  function panBy(dx, dy){
    if (mode !== 'tiles') return;
    const c = project(center[0], center[1], zoom);
    center = unproject(c[0] - dx, c[1] - dy, zoom);
    drawSoon();
  }
  const pts = new Map(); let moved = 0, pinch0 = 0, start = null;
  el.addEventListener('pointerdown', e => {
    if (mode === 'google' || e.target.closest('.km-ui') || e.target.closest('button.km-mk')) return;
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 1){ moved = 0; start = [e.clientX, e.clientY]; }
    if (pts.size === 2){ const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); }
    try { el.setPointerCapture(e.pointerId); } catch (x) {}
    el.classList.add('km-moving');
  });
  el.addEventListener('pointermove', e => {
    const last = pts.get(e.pointerId); if (!last) return;
    const now = [e.clientX, e.clientY];
    if (pts.size === 1){ panBy(now[0] - last[0], now[1] - last[1]); moved += Math.abs(now[0] - last[0]) + Math.abs(now[1] - last[1]); }
    pts.set(e.pointerId, now);
    if (pts.size === 2){
      moved = 99;
      const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch0 && (d / pinch0 > 1.6 || pinch0 / d > 1.6)){
        const r = el.getBoundingClientRect();
        setZoom(zoom + (d > pinch0 ? 1 : -1), (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top);
        pinch0 = d;
      }
    }
  });
  function up(e){
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (!pts.size){
      el.classList.remove('km-moving');
      if (moved < 6 && start && opts.onTap && e.type === 'pointerup'){
        const r = el.getBoundingClientRect();
        const ll = toLL(e.clientX - r.left, e.clientY - r.top);
        if (okLL(ll)) opts.onTap({lat: Math.round(ll[0] * 1e6) / 1e6, lng: Math.round(ll[1] * 1e6) / 1e6});
      }
      start = null;
    }
  }
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  let wheelAcc = 0, wheelT = 0;
  el.addEventListener('wheel', e => {
    if (mode !== 'tiles') return;
    e.preventDefault();
    wheelAcc += e.deltaY;
    if (Math.abs(wheelAcc) > 60 || Date.now() - wheelT > 250){
      const r = el.getBoundingClientRect();
      setZoom(zoom + (wheelAcc < 0 ? 1 : -1), e.clientX - r.left, e.clientY - r.top);
      wheelAcc = 0; wheelT = Date.now();
    }
  }, {passive: false});
  el.addEventListener('dblclick', e => { if (mode !== 'tiles') return; const r = el.getBoundingClientRect(); setZoom(zoom + 1, e.clientX - r.left, e.clientY - r.top); });
  ui.addEventListener('click', e => { const b = e.target.closest('[data-z]'); if (!b) return; if (g) g.map.setZoom(zoom + (+b.dataset.z)); else setZoom(zoom + (+b.dataset.z)); });
  el.addEventListener('keydown', e => {
    if (mode !== 'tiles') return;
    const k = {ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60]}[e.key];
    if (k){ e.preventDefault(); panBy(k[0], k[1]); }
    else if (e.key === '+' || e.key === '='){ e.preventDefault(); setZoom(zoom + 1); }
    else if (e.key === '-'){ e.preventDefault(); setZoom(zoom - 1); }
  });
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(drawSoon) : null;
  if (ro) ro.observe(el); else window.addEventListener('resize', drawSoon);
  const refit = () => { rev++; mkEls.forEach(e => { e._size = null; }); drawSoon(); };   // a font arrived: the street names are wider or narrower now
  if (document.fonts) document.fonts.addEventListener('loadingdone', refit);

  setMode(mode);
  if (mode === 'google'){ gUsers.add(user); loadGoogle(); if (gState === 'ready') queueMicrotask(user.start); }   // after the app has set the view and markers
  return {
    el,
    get mode(){ return mode; },
    setMarkers(list){ rev++; markers = (list || []).filter(m => m && okLL([m.lat, m.lng])); marksL.classList.remove('km-still'); drawMarkers(); },
    setLines(list){ lines = list || []; drawLines(); },
    setView(c, z){ if (okLL(c)) center = [+c[0], +c[1]]; if (z != null) zoom = Math.max(MINZ, Math.min(mode === 'google' ? GMAXZ : MAXZ, Math.round(z))); showView(); },
    /** Fit these points on screen (once, unless force). */
    fit(points, force, maxZ){
      if (fitted && !force) return; fitted = true;
      const P = (points || []).filter(okLL); if (!P.length || mode === 'drawn'){ draw(); return; }
      W = el.clientWidth || 360; H = el.clientHeight || 300;
      let z = maxZ || 17;
      for (; z > MINZ; z--){
        const xs = P.map(p => project(p[0], p[1], z)), minx = Math.min(...xs.map(a => a[0])), maxx = Math.max(...xs.map(a => a[0])), miny = Math.min(...xs.map(a => a[1])), maxy = Math.max(...xs.map(a => a[1]));
        if (maxx - minx <= W - 70 && maxy - miny <= H - 70) break;
      }
      const xs = P.map(p => project(p[0], p[1], z));
      const cx = (Math.min(...xs.map(a => a[0])) + Math.max(...xs.map(a => a[0]))) / 2, cy = (Math.min(...xs.map(a => a[1])) + Math.max(...xs.map(a => a[1]))) / 2;
      zoom = z; center = unproject(cx, cy, z);
      showView();
    },
    refit(){ fitted = false; },
    redraw: draw,
    view: () => ({center: center.slice(), zoom}),
    setPicking(on){ picking = !!on; el.classList.toggle('km-picking', picking); if (g) g.map.setOptions({draggableCursor: picking ? 'crosshair' : null}); },
    destroy(){ dead = true; dropGoogle(); if (ro) ro.disconnect(); if (document.fonts) document.fonts.removeEventListener('loadingdone', refit); cancelAnimationFrame(raf); el.innerHTML = ''; el.classList.remove('km', 'km-drawn', 'km-tiled', 'km-google'); }
  };
}

/* ---------- the waste map, drawn the same way on every map ----------
   W: {spots, reports, missed}: places, citizens' reports, and streets where the pickup was missed.
   o.label(kind, x): what a pin is called, kind being 'spot', 'rep' or 'missed'. o.open(kind, x): what a tap on it does, or null: then taps go through to the map.
   o.small: smaller pins, behind what the map is about; a list of kinds makes only those small. o.dim: paler too. o.names: street names on small signs as well.
   o.places: every place, so that a report made at one is shown at it. Returns {lines, markers, points}. */
function waste(W, o){
  const S = window.KTSeed, place = {}, lines = [], markers = [], points = [], small = k => Array.isArray(o.small) ? o.small.includes(k) : !!o.small;
  const add = (kind, x, m) => markers.push(Object.assign({title: o.label(kind, x), cls: (small(kind) ? 'sm' : '') + (o.dim ? ' dim' : ''), onClick: (o.open && o.open(kind, x)) || null}, m));
  (o.places || W.spots || []).forEach(x => { place[x.id] = x; });
  (W.spots || []).forEach(x => {
    points.push([x.lat, x.lng]);
    add('spot', x, {id: 's' + x.id, lat: x.lat, lng: x.lng, xy: x.x != null ? [x.x, x.y] : null, html: ICON.spot(x.k), z: small('spot') ? 1 : 4, solid: true});
  });
  (W.reports || []).forEach(x => {
    const p = x.lat != null && x.lng != null ? [x.lat, x.lng] : x.x != null ? S.toLL(x.x, x.y) : null; if (!p) return;
    const at = x.spotId && place[x.spotId] && place[x.spotId].x != null ? place[x.spotId] : x; points.push(p);
    add('rep', x, {id: 'r' + x.id, lat: p[0], lng: p[1], xy: at.x != null ? [at.x, at.y] : null, html: ICON.report(x.cat), z: small('rep') ? 1 : 3, aside: true});
  });
  (W.missed || []).forEach(x => {
    if (!Array.isArray(x.path) || x.path.length < 2) return;
    const all = S.pathLen(x.path), along = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9].map(f => { const q = S.onRoute({path: x.path, pathXY: x.xy}, all * f); return {lat: q.p[0], lng: q.p[1], xy: q.xy}; });
    points.push(...x.path);
    lines.push({path: x.path, xy: x.xy, color: 'var(--miss-line)', width: small('missed') ? 6 : 8, opacity: x.open ? 0.95 : 0.8, dash: x.open ? '' : '1 11'});
    add('missed', x, Object.assign({}, along[0], {id: 'w' + x.id, along, html: ICON.missed(o.names || !small('missed') ? x.street : '', x.r7[6], x.open), z: small('missed') ? 2 : x.open ? 6 : 5}));
  });
  return {lines, markers, points};
}

/* Marker pictures */
const svg = (s, inner, vb) => `<svg width="${s}" height="${s}" viewBox="${vb || '0 0 24 24'}" aria-hidden="true">${inner}</svg>`;
const TRUCK = '<path d="M2 6h11.5v9.5H2zM14.5 9h3.7l3.3 3.4v3.1h-7z" fill="currentColor"/><circle cx="6.5" cy="17.5" r="2.2" fill="currentColor"/><circle cx="17.5" cy="17.5" r="2.2" fill="currentColor"/>';
const REPORT = {dumping: '<path d="M7.5 9h9l3 10a2.3 2.3 0 0 1-2.2 3H6.7a2.3 2.3 0 0 1-2.2-3z" fill="currentColor"/><path d="m8 2 4 4 4-4" stroke="currentColor" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>', missed: TRUCK,
  person: '<circle cx="12" cy="7.5" r="4.5" fill="currentColor"/><path d="M3.5 22a8.5 8.5 0 0 1 17 0z" fill="currentColor"/>', other: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>'};
REPORT.staff = REPORT.person;
const ICON = {
  truck: (color, status) => `<span class="km-veh${status === 'broken' ? ' broken' : ''}" style="--c:${esc(color || '#0B7A47')}">${svg(22, '<path d="M2.5 6.5h11v9h-11z" fill="#fff"/><path d="M13.5 9.5h4l3 3.2v2.8h-7z" fill="#fff"/><circle cx="6.5" cy="17" r="1.9" fill="#fff"/><circle cx="17" cy="17" r="1.9" fill="#fff"/>')}</span>`,
  home: () => `<span class="km-home">${svg(18, '<path d="M3 11 12 4l9 7v9H3z" fill="#fff"/>')}</span>`,
  spot: k => `<span class="km-spot ${esc(k)}">${k === 'g' ? svg(14, '<path d="M5 12.5 10 17.5 19 7" stroke="#fff" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>') : k === 'r' ? svg(14, '<path d="M6 6l12 12M18 6 6 18" stroke="#fff" stroke-width="3.2" fill="none" stroke-linecap="round"/>') : svg(14, '<path d="M12 4v10M12 19v.5" stroke="#fff" stroke-width="3.4" fill="none" stroke-linecap="round"/>')}</span>`,
  report: cat => `<span class="km-rep ${cat === 'missed' ? 'miss' : ''}">${svg(12, REPORT[cat] || REPORT.other)}</span>`,
  /* a street where the pickup was missed: its name, how many homes said so today, or a pale one when it was earlier this week */
  missed: (street, today, open) => `<span class="km-miss${open ? '' : ' past'}">${svg(16, TRUCK + '<path d="M4 4 20 20" stroke="var(--pill)" stroke-width="6"/><path d="M4 4 20 20" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>')}${street ? `<b>${esc(street)}</b>` : ''}${today ? `<i>${esc(today)}</i>` : ''}</span>`,
  pin: color => `<span class="km-pin" style="--c:${esc(color || '#2563EB')}">${svg(30, '<path d="M12 22s-7-6.2-7-11.5A7 7 0 0 1 19 10.5C19 15.8 12 22 12 22z" fill="var(--c)" stroke="#fff" stroke-width="1.6"/><circle cx="12" cy="10.3" r="2.6" fill="#fff"/>')}</span>`,
  me: () => '<span class="km-me"></span>',
  num: (n, color) => `<span class="km-num" style="--c:${esc(color || '#0B7A47')}">${esc(n)}</span>`
};

/* On the drawn map, a truck on its route is shown on the route's drawn streets (same segment, same share of it). */
function alongXY(R, lat, lng){
  const P = R && R.path, X = R && R.pathXY;
  if (!P || !X || P.length < 2 || X.length !== P.length || !isFinite(lat) || !isFinite(lng)) return null;
  const k = Math.cos(lat * Math.PI / 180);
  let best = null;
  for (let i = 0; i < P.length - 1; i++){
    const ax = P[i][1] * k, ay = P[i][0], dx = P[i + 1][1] * k - ax, dy = P[i + 1][0] - ay, L2 = dx * dx + dy * dy;
    const f = L2 ? Math.max(0, Math.min(1, ((lng * k - ax) * dx + (lat - ay) * dy) / L2)) : 0;
    const d2 = Math.pow(lng * k - ax - f * dx, 2) + Math.pow(lat - ay - f * dy, 2);
    if (!best || d2 < best.d2) best = {i, f, d2};
  }
  if (Math.sqrt(best.d2) * 111000 > 150) return null;
  const a = X[best.i], b = X[best.i + 1];
  return [a[0] + (b[0] - a[0]) * best.f, a[1] + (b[1] - a[1]) * best.f];
}

window.KTMap = {create, waste, ICON, project, unproject, alongXY};
})();
