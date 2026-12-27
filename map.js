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
      const w = l.width || 5;
      return `<polyline points="${pts}" fill="none" stroke="var(--km-halo,#fff)" stroke-width="${w + 3}" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>`
        + `<polyline points="${pts}" fill="none" stroke="${esc(l.color || '#0B7A47')}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${l.dash ? ` stroke-dasharray="${esc(l.dash)}"` : ''} opacity="${l.opacity || 0.9}"/>`
        + (l.dots ? l.path.filter(okLL).map((p, i) => { const q = useXY ? pos(0, 0, l.xy[i]) : pos(+p[0], +p[1]); return `<circle cx="${q[0].toFixed(1)}" cy="${q[1].toFixed(1)}" r="5" fill="#fff" stroke="${esc(l.color || '#0B7A47')}" stroke-width="2.5"/>`; }).join('') : '');
    }).join('');
  }
  const mkEls = new Map();
  function drawMarkers(){
    if (!canPlace()) return;
    const keep = new Set();
    markers.forEach(m => {
      if (!okLL([m.lat, m.lng])) return;
      keep.add(m.id);
      let e = mkEls.get(m.id);
      if (!e){
        e = document.createElement(m.onClick ? 'button' : 'div');
        e.className = 'km-mk'; if (m.onClick) e.type = 'button';
        if (g && m.onClick) gmaps.OverlayView.preventMapHitsFrom(e);   // a tap on a marker is not a tap on the map
        mkEls.set(m.id, e); marksL.appendChild(e);
        e._html = null;
      }
      const cls = 'km-mk ' + (m.cls || '') + (m.anim ? ' anim' : '');
      if (e.className !== cls) e.className = cls;
      if (e._html !== m.html){ e.innerHTML = m.html || '<span class="km-dot"></span>'; e._html = m.html; }
      if (m.title){ e.title = m.title; e.setAttribute('aria-label', m.title); }
      e.onclick = m.onClick ? (ev => { ev.stopPropagation(); m.onClick(m); }) : null;
      e.style.zIndex = m.z || 1;
      const p = pos(m.lat, m.lng, mode === 'drawn' && Array.isArray(m.xy) ? m.xy : null);
      e.style.transform = `translate(${p[0].toFixed(1)}px,${p[1].toFixed(1)}px)`;
    });
    for (const [id, e] of mkEls) if (!keep.has(id)){ e.remove(); mkEls.delete(id); }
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

  setMode(mode);
  if (mode === 'google'){ gUsers.add(user); loadGoogle(); if (gState === 'ready') queueMicrotask(user.start); }   // after the app has set the view and markers
  return {
    el,
    get mode(){ return mode; },
    setMarkers(list){ markers = (list || []).filter(m => m && okLL([m.lat, m.lng])); marksL.classList.remove('km-still'); drawMarkers(); },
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
    destroy(){ dead = true; dropGoogle(); if (ro) ro.disconnect(); cancelAnimationFrame(raf); el.innerHTML = ''; el.classList.remove('km', 'km-drawn', 'km-tiled', 'km-google'); }
  };
}

/* Marker pictures */
const svg = (s, inner, vb) => `<svg width="${s}" height="${s}" viewBox="${vb || '0 0 24 24'}" aria-hidden="true">${inner}</svg>`;
const ICON = {
  truck: (color, status) => `<span class="km-veh${status === 'broken' ? ' broken' : ''}" style="--c:${esc(color || '#0B7A47')}">${svg(22, '<path d="M2.5 6.5h11v9h-11z" fill="#fff"/><path d="M13.5 9.5h4l3 3.2v2.8h-7z" fill="#fff"/><circle cx="6.5" cy="17" r="1.9" fill="#fff"/><circle cx="17" cy="17" r="1.9" fill="#fff"/>')}</span>`,
  home: () => `<span class="km-home">${svg(18, '<path d="M3 11 12 4l9 7v9H3z" fill="#fff"/>')}</span>`,
  spot: k => `<span class="km-spot ${esc(k)}">${k === 'g' ? svg(14, '<path d="M5 12.5 10 17.5 19 7" stroke="#fff" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>') : k === 'r' ? svg(14, '<path d="M6 6l12 12M18 6 6 18" stroke="#fff" stroke-width="3.2" fill="none" stroke-linecap="round"/>') : svg(14, '<path d="M12 4v10M12 19v.5" stroke="#fff" stroke-width="3.4" fill="none" stroke-linecap="round"/>')}</span>`,
  report: () => '<span class="km-rep"></span>',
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

window.KTMap = {create, ICON, project, unproject, alongXY};
})();
