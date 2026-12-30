/* Browser-only mode (index.html from any static host, such as GitHub Pages): no server API, data in this browser.
   The citizen version in one tab and the staff version in another tab of the same browser.
   Run: npm run test:local */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
let pw; try { pw = require('playwright'); } catch (e) { pw = require('/opt/npm-tools/node_modules/playwright'); }
const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(__dirname, 'tmp-local'); fs.rmSync(SHOTS, {recursive: true, force: true}); fs.mkdirSync(SHOTS, {recursive: true});
const TYPES = {'.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css'};
const srv = http.createServer((req, res) => {   // a plain static host
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const f = path.join(ROOT, p === '/' ? 'index.html' : p);
  if (!f.startsWith(ROOT + path.sep) || /[\\/](server|tests|db|\.git)[\\/]/.test(f) || !fs.existsSync(f) || fs.statSync(f).isDirectory()){ res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, {'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream'}); res.end(fs.readFileSync(f));
});
const wait = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = m => console.log('  ok  ' + (++n) + '. ' + m);

srv.listen(0, '127.0.0.1', async () => {
  const BASE = 'http://127.0.0.1:' + srv.address().port;
  const browser = await pw.chromium.launch();
  const ctx = await browser.newContext({viewport: {width: 1280, height: 860}, geolocation: {latitude: 12.9233, longitude: 77.5207}, permissions: ['geolocation']});
  await ctx.route('**/config.js', r => r.fulfill({contentType: 'text/javascript', body: 'window.KTConfig = {};'}));   // without your Google Maps key: google-map.test.js covers Google
  const A = await ctx.newPage(), S = await ctx.newPage();
  const errors = [];
  for (const [nm, p] of [['citizen', A], ['staff', S]]){
    p.on('pageerror', e => errors.push(nm + ': ' + e.message));
    p.on('console', m => { if (m.type() === 'error' && !/fonts\.|tile\.openstreetmap|ERR_|Failed to load resource|status of 404/.test(m.text())) errors.push(nm + ' console: ' + m.text()); });
  }
  const click = async (p, sel) => { await p.locator(sel).first().click(); await wait(200); };
  try {
    console.log('Browser-only test on ' + BASE);
    await A.goto(BASE + '/');
    await A.waitForFunction(() => document.documentElement.dataset.backend === 'local');
    await click(A, '[data-act="lang"][data-v="hi"]');
    await A.fill('#ph', '9000012345'); await click(A, '[data-act="login-send"]');
    await click(A, '[data-act="login-fill-code"]'); await click(A, '[data-act="login-verify"]');
    await A.fill('#pn', 'Meena'); await click(A, '[data-act="login-save"]');
    await A.waitForSelector('#hero');
    ok('Hindi citizen logs in; the data stays in this browser');

    await click(A, '#hero [data-v="verify"]');
    const vm = A.locator('[data-map="verify"]'); await vm.waitFor();
    const box = await vm.boundingBox();
    await vm.click({position: {x: box.width * 0.47, y: box.height * 0.55}});
    await A.waitForSelector('#vf-locmsg .ic');
    await click(A, '[data-act="vf-send"]'); await A.waitForSelector('.done-ic.wait');
    ok('she places her home pin on the map by hand (no ID); it waits for the ward office');

    await S.goto(BASE + '/#staff');
    await S.waitForSelector('.sx-hint');
    await S.fill('[data-login="id"]', 'admin'); await S.fill('[data-login="pin"]', '4321');
    await click(S, 'form[data-sxform="login"] button[type="submit"]');
    await S.waitForSelector('.sx-tabs');
    await click(S, '.sx-tabs [data-v="verify"]');
    await click(S, '[data-sx="ver-open"]');
    await S.waitForSelector('[data-smap="verify"]');
    await S.fill('[data-vr="street"]', '3rd Cross');
    await click(S, '[data-sx="ver-ok"]');
    await S.waitForSelector('#sx-flash');
    ok('staff tab: first login admin/4321 (shown only in browser-only mode); the officer confirms her home pin');

    await click(S, '.sx-tabs [data-v="live"]');
    await click(S, '[data-sx="sim"]');
    await S.waitForSelector('#sx-flash');
    await A.bringToFront();
    await A.waitForSelector('.done-card .done-ic:not(.wait)', {timeout: 10000});
    await click(A, '.tabbar [data-v="kasa"]');
    await A.waitForSelector('[data-map="kasa"] .km-veh', {timeout: 10000});
    await A.waitForSelector('#k-card .src');
    await A.screenshot({path: path.join(SHOTS, 'citizen-tracking-hi.png')});
    ok('with simulated trucks on, her area truck moves on the map, marked "Simulated"');

    await click(A, '.tabbar [data-v="map"]'); await A.waitForSelector('[data-map="map"] .km-spot');
    await click(A, '[data-act="filter"][data-v="missed"]');
    if (await A.locator('[data-map="map"] .km-miss, [data-map="map"] .km-spot').count()) throw new Error('nothing was missed yet, so nothing should be marked');
    await click(A, '.screen [data-act="missed"]');
    await A.waitForSelector('[data-map="map"] .km-miss >> text=3rd Cross');
    await click(A, '[data-map="map"] .km-miss'); await A.waitForSelector('.sheet >> text=3rd Cross'); await click(A, '.sheet [data-act="close"]');
    await A.screenshot({path: path.join(SHOTS, 'missed-street-hi.png')});
    for (const [open, map] of [['.tabbar [data-v="kasa"]', 'kasa'], ['.tabbar [data-v="map"]', 'map']]){ await click(A, open); if (map === 'map') await click(A, '[data-act="filter"][data-v="all"]'); await A.waitForSelector(`[data-map="${map}"] .km-miss`); await A.waitForSelector(`[data-map="${map}"] .km-spot`); }
    await S.bringToFront(); await click(S, '.sx-tabs [data-v="live"]'); await S.waitForSelector('[data-smap="live"] .km-miss >> text=3rd Cross');
    await click(S, '[data-layer="missed"]'); if (await S.locator('[data-smap="live"] .km-miss').count()) throw new Error('the officer cannot switch the missed pickups off'); await click(S, '[data-layer="missed"]');
    await A.bringToFront();
    ok('she reports a missed pickup from the Map tab: her street is marked on the citizen maps and on the officer\'s live map');

    await click(A, '.tabbar [data-v="help"]');
    await A.fill('#chat-in', 'How do I report dumping?'); await click(A, '.composer .send');
    await A.waitForFunction(() => document.querySelectorAll('#msgs .msg').length === 3 && !document.querySelector('#msgs .typing'));
    const [hello, mine, answer, col] = await A.evaluate(() => [...document.querySelectorAll('#msgs .msg'), document.querySelector('.msgs-in') || document.querySelector('#msgs')].map(e => { const r = e.getBoundingClientRect(); return {left: r.left, right: r.right, top: r.top, bottom: r.bottom}; }));
    if (mine.top - hello.bottom < 8 || answer.top - mine.bottom < 8 || Math.abs(mine.right - col.right) > 1 || mine.left - col.left < 40) throw new Error('the chat lost its layout after a message: ' + JSON.stringify({hello, mine, answer, col}));
    ok('the chat keeps its layout after a message: space between the bubbles, hers on the right');

    if (errors.length) throw new Error(errors.join('\n'));
    console.log(`\n${n} browser-only checks passed`);
  } catch (e){ console.error('\nFAILED after ' + n + ' checks:', e); if (errors.length) console.error(errors.join('\n')); process.exitCode = 1; }
  finally { await browser.close(); srv.close(); }
});
