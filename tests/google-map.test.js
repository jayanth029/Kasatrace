/* Google Maps mode: a key in config.js, with a small stand-in for Google's script, so the test needs no key.
   Also what happens when Google cannot be used: the site must carry on with OpenStreetMap.
   Run: node tests/google-map.test.js   (needs Playwright, like the other browser tests) */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
let pw; try { pw = require('playwright'); } catch (e) { pw = require('/opt/npm-tools/node_modules/playwright'); }
const assert = require('node:assert/strict');
const ROOT = path.resolve(__dirname, '..');
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css'};
const srv = http.createServer((req, res) => {   // a plain static host
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const f = path.join(ROOT, p === '/' ? 'index.html' : p);
  if (!f.startsWith(ROOT + path.sep) || /[\\/](server|tests|db|\.git)[\\/]/.test(f) || !fs.existsSync(f) || fs.statSync(f).isDirectory()){ res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, {'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream'}); res.end(fs.readFileSync(f));
});
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const wait = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = m => console.log('  ok  ' + (++n) + '. ' + m);

/* Runs in the page in place of Google's script: only the parts of google.maps that map.js uses. */
function fakeGoogle(){
  const made = window.__googleMaps = [];
  class GMap {
    constructor(div, o){
      made.push(this); this.div = div; this.o = o; this.c = o.center; this.z = o.zoom; this.on = {}; this.ov = null;
      this.pane = document.createElement('div'); this.pane.style.cssText = 'position:absolute;left:0;top:0'; div.appendChild(this.pane);
      div.addEventListener('click', e => { const r = div.getBoundingClientRect(), t = this.origin(), q = window.KTMap.unproject(t[0] + e.clientX - r.left, t[1] + e.clientY - r.top, this.z); this.fire('click', {latLng: {lat: () => q[0], lng: () => q[1]}}); });
    }
    origin(){ const p = window.KTMap.project(this.c.lat, this.c.lng, this.z); return [p[0] - this.div.clientWidth / 2, p[1] - this.div.clientHeight / 2]; }
    getCenter(){ return {lat: () => this.c.lat, lng: () => this.c.lng}; }
    getZoom(){ return this.z; }
    setZoom(z){ this.z = z; this.changed(); }
    moveCamera(v){ this.c = v.center; this.z = v.zoom; this.changed(); }
    setOptions(o){ Object.assign(this.o, o); }
    addListener(k, f){ (this.on[k] = this.on[k] || []).push(f); }
    fire(k, e){ (this.on[k] || []).forEach(f => f(e)); }
    changed(){ this.fire('center_changed'); this.fire('zoom_changed'); setTimeout(() => { if (this.ov) this.ov.draw(); }); }
  }
  class OverlayView {
    static preventMapHitsFrom(e){ e.addEventListener('click', x => x.stopPropagation()); }
    setMap(m){ this.m = m; setTimeout(() => { m.ov = this; this.onAdd(); this.draw(); }); }
    getPanes(){ return {overlayLayer: this.m.pane, overlayMouseTarget: this.m.pane}; }
    getProjection(){ const m = this.m; return {fromLatLngToDivPixel: p => { const o = m.origin(), q = window.KTMap.project(p.lat, p.lng, m.z); return {x: q[0] - o[0], y: q[1] - o[1]}; }}; }
  }
  window.google = {maps: {importLibrary: async () => { Object.assign(window.google.maps, {Map: GMap, OverlayView}); }}};
  window.ktGoogleReady();
}

srv.listen(0, '127.0.0.1', async () => {
  const BASE = 'http://127.0.0.1:' + srv.address().port;
  const browser = await pw.chromium.launch();
  const errors = [];
  /* a new visitor; key: what config.js holds; google: 'works' or 'blocked' */
  async function visitor(name, key, google){
    const ctx = await browser.newContext({viewport: {width: 1100, height: 820}}); ctx.setDefaultTimeout(10000);
    const p = await ctx.newPage(); p.asked = [];
    p.on('pageerror', e => errors.push(name + ': ' + e.message));
    await ctx.route(u => u.origin === BASE && u.pathname === '/config.js', r => r.fulfill({contentType: 'text/javascript', body: `window.KTConfig = {googleMapsKey: '${key}'};`}));
    await ctx.route(/tile\.openstreetmap\.org/, r => r.fulfill({contentType: 'image/png', body: PNG}));
    await ctx.route(/maps\.googleapis\.com/, r => { p.asked.push(new URL(r.request().url())); return google === 'works' ? r.fulfill({contentType: 'text/javascript', body: `(${fakeGoogle})();`}) : r.abort(); });
    return p;
  }
  const click = async (p, sel) => { await p.locator(sel).first().click(); await wait(120); };
  async function login(p, lang){
    await p.goto(BASE + '/');
    await p.waitForFunction(() => document.documentElement.dataset.backend === 'local');
    await click(p, `[data-act="lang"][data-v="${lang}"]`);
    await p.fill('#ph', '9000012345'); await click(p, '[data-act="login-send"]');
    await click(p, '[data-act="login-fill-code"]'); await click(p, '[data-act="login-verify"]');
    await p.fill('#pn', 'Meena'); await click(p, '[data-act="login-save"]');
    await p.waitForSelector('#hero');
  }
  const made = p => p.evaluate(() => window.__googleMaps.length);
  const PINS = '[data-map="map"] .km-mk .km-spot';
  /* the waste map on OpenStreetMap, whole and usable */
  async function onOSM(p){
    await p.waitForSelector('[data-map="map"].km-tiled .km-mk .km-spot');
    const r = await p.evaluate(() => { const m = document.querySelector('[data-map="map"]'); return {pins: m.querySelectorAll('.km-spot').length, spots: window.KTSeed.SPOTS.length, tiles: m.querySelectorAll('.km-tile').length, credit: !!m.querySelector('.km-attr'), google: !!m.querySelector('.km-gbox')}; });
    assert.equal(r.pins, r.spots); assert.ok(r.tiles > 0); assert.ok(r.credit); assert.equal(r.google, false);
  }
  try {
    console.log('Google Maps test on ' + BASE);
    const A = await visitor('no key', '', 'works');
    await login(A, 'en'); await click(A, '.tabbar [data-v="map"]'); await onOSM(A);
    assert.equal(A.asked.length, 0);
    ok('without a key the map is OpenStreetMap, and Google is never contacted');

    const G = await visitor('with a key', 'test-key', 'works');
    await login(G, 'kn'); assert.equal(G.asked.length, 0);
    await click(G, '.tabbar [data-v="map"]'); await G.waitForSelector('[data-map="map"].km-google .km-gbox .km-spot');
    assert.equal(G.asked.length, 1); assert.equal(G.asked[0].searchParams.get('key'), 'test-key'); assert.equal(G.asked[0].searchParams.get('language'), 'kn'); assert.equal(G.asked[0].searchParams.get('region'), 'IN');
    const off = await G.evaluate(() => { const g = window.__googleMaps[0], r = g.div.getBoundingClientRect(), o = g.origin(); return Math.max(...window.KTSeed.SPOTS.map(s => { const q = window.KTMap.project(s.lat, s.lng, g.z), m = [...document.querySelectorAll('[data-map="map"] .km-mk')].find(x => x.title === s.name.kn).getBoundingClientRect(); return Math.hypot(m.left - r.left - (q[0] - o[0]), m.top - r.top - (q[1] - o[1])); })); });
    assert.ok(off < 1, 'pins are ' + off + ' px off');
    ok('with a key the first map screen loads Google once, in the citizen\'s language, with every pin in its place');

    await click(G, PINS); assert.equal(await G.locator('.sheet').count(), 1);
    await click(G, '.sheet [data-act="close"]');
    const z = await G.evaluate(() => window.__googleMaps[0].z); await click(G, '[data-map="map"] [data-z="1"]'); assert.equal(await G.evaluate(() => window.__googleMaps[0].z), z + 1);
    await click(G, '.topbar [data-act="size"]'); assert.equal(await G.evaluate(() => window.__googleMaps[0].z), z + 1);
    ok('a pin opens its details, the zoom buttons work, and the view stays when the screen is drawn again');

    await click(G, '.tabbar [data-v="home"]'); await click(G, '#hero [data-v="verify"]');
    const vm = G.locator('[data-map="verify"]'); await vm.waitFor(); await vm.scrollIntoViewIfNeeded(); const box = await vm.boundingBox();
    await vm.click({position: {x: box.width * 0.4, y: box.height * 0.6}}); await G.waitForSelector('[data-map="verify"] .km-pin');
    const pin = await G.evaluate(() => { const a = document.querySelector('[data-map="verify"]').getBoundingClientRect(), b = document.querySelector('[data-map="verify"] .km-mk:has(.km-pin)').getBoundingClientRect(); return [(b.left - a.left) / a.width, (b.top - a.top) / a.height]; });
    assert.ok(Math.abs(pin[0] - 0.4) < 0.01 && Math.abs(pin[1] - 0.6) < 0.01, 'pin at ' + pin);
    ok('a tap on the Google map places the home pin at that spot');

    await G.evaluate(async () => { const C = (n, a) => window.KTData.call(n, a); await C('saveProfile', {name: 'Meena', street: '3rd Cross', address: ''}); await C('reportMissed'); });
    await click(G, '.tabbar [data-v="map"]'); await click(G, '[data-act="filter"][data-v="missed"]'); await G.waitForSelector('[data-map="map"] .km-gbox .km-miss');
    const far = await G.evaluate(() => {   // its line, against where Google itself puts that part of the route
      const g = window.__googleMaps[0], o = g.origin(), m = window.KTSeed.streetOnRoute('3rd Cross', window.KTSeed.ROUTES), line = [...document.querySelectorAll('[data-map="map"] polyline')].pop().getAttribute('points').split(' ').map(p => p.split(',').map(Number));
      return Math.max(...m.path.map((p, i) => { const q = window.KTMap.project(p[0], p[1], g.z); return Math.hypot(line[i][0] - (q[0] - o[0]), line[i][1] - (q[1] - o[1])); }));
    });
    assert.ok(far < 1, 'the street is ' + far + ' px off');
    await click(G, '[data-map="map"] .km-miss'); assert.match(await G.locator('.sheet').innerText(), /3rd Cross/); await click(G, '.sheet [data-act="close"]');
    ok('a street with a missed pickup is marked at its place on the Google map, and a tap on its sign opens the details');

    for (const f of ['missed', 'g', 'r', 'y', 'rep', 'all']){ await click(G, '.tabbar [data-v="map"]'); await click(G, `[data-act="filter"][data-v="${f}"]`); await click(G, '.tabbar [data-v="home"]'); }
    assert.equal(await made(G), 1);
    await click(G, '.topbar [data-act="open"][data-v="settings"]'); await click(G, '[data-act="mode"][data-v="dark"]'); await click(G, '.tabbar [data-v="map"]'); await G.waitForSelector('.km-gbox .km-spot');
    assert.equal(await made(G), 2); assert.equal(await G.evaluate(() => window.__googleMaps[1].o.colorScheme), 'DARK'); assert.equal(G.asked.length, 1);
    ok('one Google map (one billed load) serves the whole visit; dark mode adds a dark one');

    await G.evaluate(() => window.gm_authFailure()); await onOSM(G);
    await click(G, '.tabbar [data-v="home"]'); await click(G, '.tabbar [data-v="map"]'); await onOSM(G); assert.equal(await made(G), 2);
    ok('when Google refuses the key, the map turns into OpenStreetMap and stays so for the visit');

    const D = await visitor('billing', 'test-key', 'works');
    await login(D, 'en'); await click(D, '.tabbar [data-v="map"]'); await D.waitForSelector('.km-gbox .km-spot');
    await D.evaluate(() => { const e = document.createElement('div'); e.innerHTML = '<a href="https://developers.google.com/maps/documentation/javascript/error-messages">Do you own this website?</a>'; window.__googleMaps[0].div.appendChild(e); }); await onOSM(D);
    ok('when Google only shows its "can\'t load Google Maps" box (billing problems), the same happens');

    const B = await visitor('blocked', 'test-key', 'blocked');
    await login(B, 'en'); await click(B, '.tabbar [data-v="map"]'); await onOSM(B); assert.equal(B.asked.length, 1);
    ok('when Google\'s script cannot load, the same happens');

    if (errors.length) throw new Error(errors.join('\n'));
    console.log(`\n${n} Google Maps checks passed`);
  } catch (e){ console.error('\nFAILED after ' + n + ' checks:', e); if (errors.length) console.error(errors.join('\n')); process.exitCode = 1; }
  finally { await browser.close(); srv.close(); }
});
