/* Browser test of the whole website against a fresh server: a citizen on a phone, and the ward officer,
   a driver (sharing GPS), a call-centre agent and a marshal in the staff version, each in their own browser.
   Needs Playwright (npm i -D playwright && npx playwright install chromium).
   Run: npm run test:browser */
'use strict';
const path = require('node:path');
const fs = require('node:fs');
let pw; try { pw = require('playwright'); } catch (e) { pw = require('/opt/npm-tools/node_modules/playwright'); }

const TMP = path.join(__dirname, 'tmp-browser');
fs.rmSync(TMP, {recursive: true, force: true}); fs.mkdirSync(TMP, {recursive: true});
process.env.KT_DB_FILE = path.join(TMP, 'b.db');
process.env.KT_UPLOADS = path.join(TMP, 'up');
process.env.PORT = String(18500 + Math.floor(Math.random() * 400));
process.env.HOST = '127.0.0.1';
process.env.ANTHROPIC_API_KEY = '';
const SEED = require('../shared/seed.js');
SEED.PICKUP_DISPATCH_MS = 800;     // quicker clocks for the test
SEED.PICKUP_TRAVEL_MS = 5000;
const server = require('../server/index.js');
const BASE = 'http://127.0.0.1:' + process.env.PORT;
const SHOTS = path.join(TMP, 'shots'); fs.mkdirSync(SHOTS, {recursive: true});
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const HOME = {latitude: 12.9233, longitude: 77.5207, accuracy: 20};   // a home on Block A, as a phone reports it
const wait = ms => new Promise(r => setTimeout(r, ms));
let n = 0; const ok = m => console.log('  ok  ' + (++n) + '. ' + m);

(async () => {
  const srv = await server.start();
  await wait(300);
  const browser = await pw.chromium.launch();
  const errors = [];
  async function page(name, opts){
    const ctx = await browser.newContext(Object.assign({viewport: {width: 1280, height: 860}}, opts || {}));
    await ctx.route('**/config.js', r => r.fulfill({contentType: 'text/javascript', body: 'window.KTConfig = {};'}));   // without your Google Maps key: google-map.test.js covers Google
    const p = await ctx.newPage();
    p.on('pageerror', e => errors.push(name + ' pageerror: ' + e.message));
    p.on('console', m => { const t = m.text(); if (m.type() === 'error' && !/fonts\.(googleapis|gstatic)|tile\.openstreetmap|ERR_(NAME|CONNECTION|TUNNEL|INTERNET|PROXY|FAILED)|Failed to load resource|status of 40[01]/.test(t)) errors.push(name + ' console: ' + t); });
    return p;
  }
  const shot = (p, name) => p.screenshot({path: path.join(SHOTS, name + '.png')});
  const click = async (p, sel) => { await p.locator(sel).first().click(); await wait(200); };
  async function staffLogin(p, id, pin){
    await p.goto(BASE + '/#staff');
    await p.fill('[data-login="id"]', id); await p.fill('[data-login="pin"]', pin);
    await click(p, 'form[data-sxform="login"] button[type="submit"]');
    await p.waitForSelector('.sx-tabs');
  }
  async function addStaff(o, f){
    await click(o, '.sx-tabs [data-v="team"]');
    await o.fill('[data-sf="id"]', f.id); await o.fill('[data-sf="name"]', f.name);
    await o.selectOption('[data-sf="role"]', f.role); await wait(150);
    if (f.vehicleNo) await o.selectOption('[data-sf="vehicleNo"]', f.vehicleNo);
    await o.fill('[data-sf="pin"]', f.pin);
    await click(o, 'form[data-sxform="staff"] button[type="submit"]');
    await o.waitForSelector('.sx-table >> text=' + f.name);
  }
  try {
    console.log('Browser test on ' + BASE);
    /* the citizen */
    const C = await page('citizen', {viewport: {width: 390, height: 844}, geolocation: HOME, permissions: ['geolocation']});
    await C.goto(BASE + '/');
    await C.waitForSelector('.lang');
    await C.waitForFunction(() => document.documentElement.dataset.backend === 'server');
    if (!(await C.isVisible('#sw-staff'))) throw new Error('the Citizen/Staff switch is missing');
    ok('website opens on the KasaTrace server, full screen, with the Citizen / Staff switch');

    await click(C, '[data-act="lang"][data-v="en"]');
    await C.fill('#ph', '9845012345'); await click(C, '[data-act="login-send"]');
    await C.fill('#otp', '0000'); await click(C, '[data-act="login-verify"]');
    await C.waitForSelector('.err');
    await click(C, '[data-act="login-fill-code"]'); await click(C, '[data-act="login-verify"]');
    await C.fill('#pn', 'Shantha'); await C.fill('#pa', '14, 3rd Cross, Ideal Homes');
    await click(C, '[data-act="login-save"]');
    await C.waitForSelector('#hero [data-v="verify"]');
    if (await C.locator('.crow').count()) throw new Error('a new citizen should have no complaints');
    await shot(C, '01-citizen-home-unverified');
    ok('OTP login (wrong code refused, 1234 accepted); a new citizen starts empty and is asked to verify');

    await click(C, '.tabbar [data-v="report"]');
    await click(C, '[data-act="rf-cat"][data-v="dumping"]');
    await C.setInputFiles('input[data-change="rf-file"]', {name: 'heap.png', mimeType: 'image/png', buffer: PNG});
    await click(C, '[data-act="rf-place"][data-v="gps"]');
    await C.waitForSelector('#rf-locmsg .ic');
    await C.fill('#rf-details', 'Bags dumped next to the transformer');
    await C.check('input[data-change="rf-confirm"]');
    await click(C, '[data-act="rf-submit"]');
    await C.waitForSelector('.done-card');
    const cid = (await C.textContent('.done-card p')).match(/KT-\d{4}-\d{4}/)[0];
    ok('report from "My location now" with a photo: ' + cid);

    await click(C, '.tabbar [data-v="home"]');
    await click(C, '#hero [data-v="verify"]');
    if (await C.locator('input[type="file"]').count()) throw new Error('confirming a home must not ask for any ID or photo');
    await click(C, '[data-act="vf-send"]');
    await C.waitForSelector('#vf-pin-err');
    await click(C, '[data-act="vf-loc"]');
    await C.waitForFunction(() => /accurate to about 20 m/.test((document.getElementById('vf-locmsg') || {}).textContent || ''));
    await shot(C, '02-citizen-confirm-home');
    await click(C, '[data-act="vf-send"]');
    await C.waitForSelector('.done-card h2 >> text=Your home is confirmed', {timeout: 10000});
    await C.waitForFunction(() => /Ideal Homes, Block A/.test((document.querySelector('.done-card') || {}).textContent || ''), null, {timeout: 8000});   // the route, matched from the location
    ok('home confirmed by the phone\'s location, no ID: accurate and near Block A, so it is confirmed at once with its route');

    /* a second citizen places the pin by hand: it waits for the ward office */
    const C2 = await page('citizen2', {viewport: {width: 390, height: 844}});
    await C2.goto(BASE + '/');
    await click(C2, '[data-act="lang"][data-v="en"]');
    await C2.fill('#ph', '9845000002'); await click(C2, '[data-act="login-send"]');
    await click(C2, '[data-act="login-fill-code"]'); await click(C2, '[data-act="login-verify"]');
    await C2.fill('#pn', 'Ramesh'); await C2.fill('#pa', '7, 1st Main, Ideal Homes');
    await click(C2, '[data-act="login-save"]');
    await click(C2, '#hero [data-v="verify"]');
    const vm = C2.locator('[data-map="verify"]'); await vm.waitFor();
    const box = await vm.boundingBox();
    await vm.click({position: {x: box.width * 0.62, y: box.height * 0.3}});
    await C2.waitForFunction(() => /checked by the ward office/.test((document.getElementById('vf-locmsg') || {}).textContent || ''));
    await click(C2, '[data-act="vf-send"]');
    await C2.waitForSelector('.done-ic.wait');
    ok('a pin placed by hand is sent to the ward office and waits there');

    /* the ward officer */
    const O = await page('officer', {viewport: {width: 1366, height: 900}});
    await O.goto(BASE + '/#staff');
    await O.fill('[data-login="id"]', 'admin'); await O.fill('[data-login="pin"]', '0000');
    await click(O, 'form[data-sxform="login"] button[type="submit"]');
    await O.waitForSelector('.sx-err');
    await O.fill('[data-login="pin"]', '4321');
    await click(O, 'form[data-sxform="login"] button[type="submit"]');
    await O.waitForSelector('[data-smap="live"]');
    await shot(O, '03-officer-live');
    ok('staff login: wrong PIN refused; the officer starts on the live fleet map');

    await addStaff(O, {id: 'ravi', name: 'Ravi Kumar', role: 'driver', vehicleNo: 'KA 02 HF 2290', pin: '1111'});
    await addStaff(O, {id: 'kiran', name: 'Kiran', role: 'driver', vehicleNo: 'KA 02 HF 4120', pin: '4444'});
    await addStaff(O, {id: 'asha', name: 'Asha', role: 'agent', pin: '2222'});
    await addStaff(O, {id: 'manju', name: 'Manju', role: 'marshal', pin: '3333'});
    await shot(O, '04-officer-staff');
    ok('officer adds two drivers (linked to vehicles), a call-centre agent and a marshal');

    await click(O, '.sx-tabs [data-v="verify"]');
    await click(O, '[data-sx="ver-open"]');
    await O.waitForSelector('.sx-rvinfo >> text=Pin placed by hand');
    await O.waitForSelector('[data-smap="verify"]');
    await O.fill('[data-vr="street"]', '1st Main');
    await shot(O, '05-officer-home-check');
    await click(O, '[data-sx="ver-ok"]');
    await O.waitForSelector('#sx-flash');
    await C2.waitForSelector('.done-card h2 >> text=Your home is confirmed', {timeout: 10000});
    ok('officer checks the hand-placed pin on the map, picks the route and street; the citizen is confirmed live');

    /* the driver */
    const D = await page('driver', {viewport: {width: 412, height: 900}, geolocation: {latitude: 12.9262, longitude: 77.5180}, permissions: ['geolocation']});
    await staffLogin(D, 'ravi', '1111');
    await click(D, '[data-sx="run-start"]');
    await D.waitForFunction(() => /sent/.test((document.querySelector('#sx-gps') || {}).textContent || ''), null, {timeout: 10000});
    await shot(D, '06-driver');
    await click(C, '.tabbar [data-v="kasa"]');
    await C.waitForFunction(() => /min/.test((document.querySelector('#k-card .kstat') || {}).textContent || ''), null, {timeout: 12000});
    await C.waitForSelector('[data-map="kasa"] .km-veh');
    await shot(C, '07-citizen-tracking');
    ok('driver starts collection and shares GPS; the citizen sees the truck on the map with an ETA');

    await click(D, '[data-sx="ask"][data-v="breakdown:KA 02 HF 2290"]');
    await click(D, '[data-sx="breakdown"][data-ok="1"]');
    await D.waitForSelector('.sx-dcard.bad');
    await C.waitForSelector('#k-card .kstat.bad', {timeout: 10000});
    await click(O, '.sx-tabs [data-v="live"]');
    await O.waitForSelector('.sx-rrow.bad select', {timeout: 10000});
    await O.selectOption('.sx-rrow.bad select', 'KA 02 HF 4120');
    await click(O, '.sx-rrow.bad [data-sx="replace"]');
    await O.waitForSelector('#sx-flash');
    await C.waitForFunction(() => /KA 02 HF 4120/.test((document.querySelector('#k-card') || {}).textContent || ''), null, {timeout: 10000});
    const K = await page('driver2', {viewport: {width: 412, height: 900}, geolocation: {latitude: 12.9238, longitude: 77.5190}, permissions: ['geolocation']});
    await staffLogin(K, 'kiran', '4444');
    await click(K, '[data-sx="gps"]');
    await K.waitForFunction(() => /sent/.test((document.querySelector('#sx-gps') || {}).textContent || ''), null, {timeout: 10000});
    await C.waitForFunction(() => /min|near/i.test((document.querySelector('#k-card .kstat') || {}).textContent || ''), null, {timeout: 12000});
    await shot(C, '08-citizen-replacement');
    await shot(O, '09-officer-live-gps');
    ok('breakdown reported from the driver\'s phone; the officer sends the spare; the citizen follows the new truck\'s GPS');

    /* call-centre agent and marshal */
    const A = await page('agent');
    await staffLogin(A, 'asha', '2222');
    await click(A, '.sx-tabs [data-v="caller"]');
    await A.fill('[data-cf="phone"]', '9111111111'); await A.fill('[data-cf="name"]', 'Caller');
    await A.fill('[data-cf="place"]', 'Near the metro pillar 112'); await A.fill('[data-cf="details"]', 'Heap of bags');
    await click(A, 'form[data-sxform="caller"] button[type="submit"]');
    await A.waitForSelector('#sx-flash >> text=filed');
    ok('call-centre agent files a complaint for a phone caller');

    await click(O, '.sx-tabs [data-v="complaints"]');
    await O.selectOption(`[data-in="as:${cid}"]`, 'manju');
    await click(O, `[data-sx="assign"][data-id="${cid}"]`);
    await O.waitForSelector('#sx-flash');
    const M = await page('marshal', {viewport: {width: 412, height: 900}});
    await staffLogin(M, 'manju', '3333');
    await click(M, '[data-sx="cf"][data-v="mine"]');
    await click(M, `[data-sx="step"][data-id="${cid}"][data-v="2"]`);
    await M.waitForSelector(`[data-sx="step"][data-id="${cid}"][data-v="3"]`);
    await M.setInputFiles(`input[data-file="cph:${cid}"]`, {name: 'clean.png', mimeType: 'image/png', buffer: PNG});
    await click(M, `[data-sx="step"][data-id="${cid}"][data-v="3"]`);
    await M.waitForSelector('#sx-flash');
    await shot(M, '10-marshal');
    ok('officer assigns the report to the marshal, who resolves it with a photo');

    /* presentation mode and a pickup */
    await click(O, '.sx-tabs [data-v="live"]');
    await click(O, '[data-sx="sim"]');
    await O.waitForSelector('#sx-flash >> text=Simulated trucks are on');
    await O.waitForFunction(() => /Simulated/.test((document.querySelector('.sx-side') || {}).textContent || ''), null, {timeout: 8000});
    ok('officer turns on simulated trucks for a presentation');

    await click(C, '.tabbar [data-v="home"]');
    await click(C, '.tile[data-v="book"]');
    await click(C, '[data-act="bk-type"][data-v="dry"]');
    await click(C, '[data-act="bk-manual"]');
    await click(C, '[data-act="bk-size"][data-v="m"]');
    await click(C, '[data-act="bk-confirm"]');
    await C.waitForSelector('[data-map="book"] .km-veh', {timeout: 15000});
    await shot(C, '11-citizen-pickup');
    ok('citizen books a pickup; a vehicle is sent and shows on the map');

    await click(C, '[data-act="open"][data-v="settings"]');
    await C.waitForSelector('#s-street');
    await shot(C, '12-citizen-settings');
    await click(C, 'a.place[href="#staff"]');
    await C.waitForSelector('form[data-sxform="login"]');
    await click(C, '#sw-cit');
    await C.waitForSelector('.tabbar');
    ok('settings let the citizen keep their street up to date; the switch moves between citizen and staff versions');

    await C.waitForSelector('#s-street'); await C.fill('#s-street', '3rd Cross'); await C.locator('#s-street').blur(); await wait(1000);
    await click(C, '.tabbar [data-v="home"]'); await click(C, '#screen [data-act="missed"]');
    await click(C, '[data-act="see-missed"]'); await C.waitForSelector('[data-map="map"] .km-miss >> text=3rd Cross');
    await shot(C, '14-citizen-missed');
    await click(C2, '.tabbar [data-v="map"]'); await C2.waitForSelector('[data-map="map"] .km-miss >> text=3rd Cross', {timeout: 10000});
    if (/Shantha|9845012345/.test(await C2.content())) throw new Error('a neighbour can see who reported');
    await D.waitForSelector('[data-smap="drive"] .km-miss >> text=3rd Cross', {timeout: 10000});
    await click(O, '.sx-tabs [data-v="live"]'); await O.waitForSelector('[data-smap="live"] .km-miss >> text=3rd Cross', {timeout: 10000});
    ok('a missed pickup marks the street on the maps of a neighbour, the driver and the officer, without a name');

    // while a pin is being placed, the waste map must not catch the tap
    await click(C2, '[data-act="open"][data-v="settings"]'); await click(C2, '.place[data-v="verify"]'); await click(C2, '[data-act="vf-edit"]');
    await C2.waitForSelector('[data-map="verify"] .km-miss'); const pm = C2.locator('[data-map="verify"]'); await pm.scrollIntoViewIfNeeded(); await wait(300);
    const on = await C2.evaluate(() => { const m = document.querySelector('[data-map="verify"]').getBoundingClientRect(); return [...document.querySelectorAll('[data-map="verify"] .km-spot, [data-map="verify"] .km-miss')].map(e => { const r = e.getBoundingClientRect(); return {x: r.left + r.width / 2 - m.left, y: r.top + r.height / 2 - m.top}; }).find(p => p.x > 20 && p.x < m.width - 60 && p.y > 20 && p.y < m.height - 30); });
    if (!on) throw new Error('no sign in view to tap on');
    await pm.click({position: on}); await C2.waitForSelector('[data-map="verify"] .km-pin');
    const at = await C2.evaluate(() => { const m = document.querySelector('[data-map="verify"]').getBoundingClientRect(), r = document.querySelector('[data-map="verify"] .km-mk:has(.km-pin)').getBoundingClientRect(); return {x: r.left - m.left, y: r.top - m.top}; });
    if (Math.hypot(at.x - on.x, at.y - on.y) > 3 || await C2.locator('.sheet').count()) throw new Error('the pin went to ' + JSON.stringify(at) + ' instead of ' + JSON.stringify(on));
    ok('a tap on a sign of the waste map still places the home pin, right there');

    // a stand-in for the badge that Netlify lays over the bottom right corner of free sites
    await click(C, '.tabbar [data-v="help"]');
    await C.evaluate(() => { const f = document.createElement('iframe'); f.id = 'nl-badge-frame'; f.style.cssText = 'position:fixed;right:0;bottom:0;border:0;width:202px;height:64px;z-index:2147483645;clip-path:path("M 3 3 H 189 V 51 H 3 Z")'; document.body.append(f); });
    for (const [width, height] of [[390, 844], [844, 390], [1280, 800]]){
      await C.setViewportSize({width, height}); await wait(200);
      const under = await C.evaluate(() => [...document.querySelectorAll('.tabbar .tab, .composer button')].filter(e => { const r = e.getBoundingClientRect(), at = [.1, .5, .9]; return at.some(x => at.some(y => (document.elementFromPoint(r.left + x * r.width, r.top + y * r.height) || {}).id === 'nl-badge-frame')); }).map(e => e.getAttribute('aria-label') || e.innerText.trim()));
      if (under.length) throw new Error(`Netlify's badge covers ${under.join(', ')} at ${width}x${height}`);
    }
    await C.evaluate(() => document.querySelector('#nl-badge-frame').remove()); await C.setViewportSize({width: 390, height: 844});
    ok('the bottom buttons and the chat\'s Send button stay clear of Netlify\'s badge, on a phone, a phone on its side and a computer');

    for (const t of ['places', 'fleet', 'notices', 'settings']){ await click(O, `.sx-tabs [data-v="${t}"]`); await wait(400); await shot(O, '13-officer-' + t); }
    ok('officer screens for places, fleet and routes, notices and settings open');

    if (errors.length) throw new Error('Browser errors:\n' + errors.join('\n'));
    console.log(`\n${n} browser checks passed. Screenshots: ${path.relative(process.cwd(), SHOTS)}`);
  } catch (e){
    console.error('\nFAILED after ' + n + ' checks:', e);
    if (errors.length) console.error(errors.join('\n'));
    process.exitCode = 1;
  } finally {
    await browser.close(); srv.close(); server.store.close();
    setTimeout(() => process.exit(process.exitCode || 0), 100);
  }
})();
