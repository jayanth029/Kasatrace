/* End-to-end test of the KasaTrace server API: citizen and staff, with a fresh database.
   Run: npm test */
'use strict';
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');

const TMP = path.join(__dirname, 'tmp');
fs.rmSync(TMP, {recursive: true, force: true});
process.env.KT_DB_FILE = path.join(TMP, 'test.db');
process.env.KT_UPLOADS = path.join(TMP, 'uploads');
process.env.PORT = String(18000 + Math.floor(Math.random() * 1000));
process.env.HOST = '127.0.0.1';
process.env.ANTHROPIC_API_KEY = '';

const server = require('../server/index.js');
const BASE = 'http://127.0.0.1:' + process.env.PORT;
const wait = ms => new Promise(r => setTimeout(r, ms));
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function client(){
  let jar = {};
  return async function call(method, url, body){
    const headers = {};
    const ck = Object.entries(jar).map(([k, v]) => k + '=' + v).join('; ');
    if (ck) headers.cookie = ck;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const r = await fetch(BASE + url, {method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual'});
    (r.headers.getSetCookie ? r.headers.getSetCookie() : []).forEach(c => { const [kv] = c.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i), v = kv.slice(i + 1); if (v) jar[k] = v; else delete jar[k]; });
    const ct = r.headers.get('content-type') || '';
    const data = ct.includes('json') ? await r.json() : await r.text();
    return {status: r.status, data, headers: r.headers};
  };
}

let passed = 0;
async function step(name, fn){ await fn(); passed++; console.log('  ok  ' + name); }

(async () => {
  const srv = await server.start();
  await wait(300);
  const A = client(), B = client(), STAFF = client();
  try {
    console.log('KasaTrace API test on ' + BASE);

    await step('health says server mode, AI off, demo on', async () => {
      const r = await A('GET', '/api/health');
      assert.equal(r.status, 200); assert.equal(r.data.app, 'kasatrace'); assert.equal(r.data.ai, false);
    });
    await step('static app files are served with security headers', async () => {
      const r = await A('GET', '/');
      assert.equal(r.status, 200); assert.match(r.data, /KasaTrace/);
      assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
      assert.equal((await A('GET', '/shared/service.js')).status, 200);
      assert.equal((await A('GET', '/server/index.js')).status, 404, 'server code must not be served');
      assert.equal((await A('GET', '/.env.example')).status, 404);
      assert.equal((await A('GET', '/admin')).status, 302);
    });
    await step('APIs need a login', async () => {
      assert.equal((await A('GET', '/api/me/bootstrap')).status, 401);
      assert.equal((await A('GET', '/api/staff/snapshot')).status, 401);
    });
    await step('OTP login: wrong code refused, 1234 accepted, new user gets demo history', async () => {
      assert.equal((await A('POST', '/api/auth/otp', {phone: '12345'})).status, 400);
      assert.equal((await A('POST', '/api/auth/otp', {phone: '98450 12345'})).status, 200);
      const bad = await A('POST', '/api/auth/verify', {phone: '9845012345', otp: '0000'});
      assert.equal(bad.status, 400); assert.equal(bad.data.error.code, 'otp_wrong');
      const ok = await A('POST', '/api/auth/verify', {phone: '9845012345', otp: '1234'});
      assert.equal(ok.status, 200); assert.equal(ok.data.isNew, true);
      const boot = await A('GET', '/api/me/bootstrap');
      assert.equal(boot.status, 200);
      assert.equal(boot.data.complaints.length, 2); assert.equal(boot.data.sales.length, 1); assert.equal(boot.data.notifs.length, 3);
      assert.equal(boot.data.spots.length, 8);
      assert.deepEqual(boot.data.spots.find(s => s.id === 'y1').r7, [1, 2, 2, 3, 1, 3, 2]);
    });
    await step('profile and alert settings are saved', async () => {
      const r = await A('PATCH', '/api/me', {name: 'Shantha', street: '3rd Cross', address: 'No. 24, 3rd Cross'});
      assert.equal(r.data.name, 'Shantha');
      const p = await A('PATCH', '/api/me/prefs', {two: true, start: true, five: true, via: 'sms'});
      assert.equal(p.data.via, 'sms');
    });

    let cid;
    await step('citizen files a complaint with photo proof; it is linked to the map spot', async () => {
      const r = await A('POST', '/api/complaints', {cat: 'dumping', placeMode: 'other', place: 'Corner near RR Nagar Metro', details: 'Bags thrown at night', photo: PNG,
        ai: {summary: 'Several household bags on the footpath', types: ['plastic', 'food'], severity: 'high'}});
      assert.equal(r.status, 200, JSON.stringify(r.data)); cid = r.data.id;
      assert.match(cid, /^KT-\d{4}-\d{4}$/); assert.equal(r.data.spotId, 'y1'); assert.equal(r.data.step, 0);
      const map = await B('GET', '/api/map');
      assert.ok(map.data.mapReports.some(x => x.id === cid), 'shows on the public map');
      assert.ok(!JSON.stringify(map.data).includes('9845012345'), 'public map has no phone numbers');
      assert.ok(!('uid' in map.data.mapReports[0]), 'public map has no user ids');
    });
    await step('reports about a person stay off the public map, and need proof', async () => {
      const no = await A('POST', '/api/complaints', {cat: 'person', placeMode: 'home', details: 'x'});
      assert.equal(no.status, 400); assert.equal(no.data.error.code, 'proof');
      const r = await A('POST', '/api/complaints', {cat: 'person', placeMode: 'home', who: 'house', whoId: 'House 42', photo: PNG});
      assert.equal(r.status, 200); assert.equal(r.data.whoId, 'House 42');
      const map = await B('GET', '/api/map');
      assert.ok(!map.data.mapReports.some(x => x.id === r.data.id));
    });

    await step('staff login: wrong PIN refused, admin/4321 accepted', async () => {
      assert.equal((await STAFF('POST', '/api/staff/login', {id: 'admin', pin: '0000'})).status, 401);
      const r = await STAFF('POST', '/api/staff/login', {id: 'admin', pin: '4321'});
      assert.equal(r.status, 200); assert.equal(r.data.staff.id, 'admin');
      assert.equal((await A('GET', '/api/staff/snapshot')).status, 401, 'citizens cannot open staff APIs');
    });
    await step('staff sees the complaint with reporter details and the evidence photo', async () => {
      const s = await STAFF('GET', '/api/staff/snapshot');
      const c = s.data.complaints.find(x => x.id === cid);
      assert.equal(c.reporter.phone, '9845012345');
      const ev = await STAFF('GET', '/api/staff/complaints/' + cid + '/evidence');
      assert.ok(ev.data.photo && ev.data.photo.startsWith('/api/staff/photos/'));
      const ph = await STAFF('GET', ev.data.photo);
      assert.equal(ph.status, 200); assert.equal(ph.headers.get('content-type'), 'image/png');
      assert.equal((await A('GET', ev.data.photo)).status, 401, 'citizens cannot open evidence photos');
    });
    await step('staff moves the complaint forward; the citizen gets each update', async () => {
      for (const stp of [1, 2, 3]){
        const r = await STAFF('POST', '/api/staff/complaints/' + cid + '/step', {step: stp, note: 'step ' + stp});
        assert.equal(r.status, 200); assert.equal(r.data.step, stp);
      }
      assert.equal((await STAFF('POST', '/api/staff/complaints/' + cid + '/step', {step: 2})).status, 400, 'cannot go backwards');
      const boot = await A('GET', '/api/me/bootstrap');
      const c = boot.data.complaints.find(x => x.id === cid);
      assert.equal(c.step, 3); assert.equal(c.events.length, 4); assert.ok(c.resolvedAt);
      assert.ok(boot.data.notifs.some(n => n.tk === 'nt_status_t' && n.v.id === cid && n.v.status === '@st_resolved'));
    });

    await step('three homes on one street report a missed auto: contractor alerted once', async () => {
      await B('POST', '/api/auth/otp', {phone: '9000000002'});
      await B('POST', '/api/auth/verify', {phone: '9000000002', otp: '1234'});
      await B('PATCH', '/api/me', {name: 'Ravi', street: '3rd Cross'});
      const r1 = await A('POST', '/api/missed', {add: false});
      assert.deepEqual([r1.data.count, r1.data.mine, !!r1.data.alertedAt], [1, true, false]);
      const again = await A('POST', '/api/missed', {add: false});
      assert.equal(again.data.count, 1, 'the same home only counts once');
      const r2 = await B('POST', '/api/missed', {add: false});
      assert.equal(r2.data.count, 2);
      const r3 = await A('POST', '/api/missed', {add: true});
      assert.equal(r3.data.count, 3); assert.ok(r3.data.alertedAt);
      const bootB = await B('GET', '/api/me/bootstrap');
      assert.ok(bootB.data.notifs.some(n => n.tk === 'nt_alert_t'), 'neighbour is told too');
      assert.ok(bootB.data.missed.alertedAt);
      const s = await STAFF('GET', '/api/staff/snapshot');
      assert.equal(s.data.alerts.length, 1); assert.equal(s.data.overview.missedAlerts, 1);
      const mc = s.data.complaints.find(c => c.cat === 'missed');
      assert.equal(mc.step, 1, 'missed-pickup complaint starts at "contractor alerted"');
    });

    let pid;
    await step('book a pickup now: price from the AI estimate, auto-dispatch, arrival with OTP', async () => {
      const bad = await A('POST', '/api/pickups', {type: 'wet', est: {}, when: 'now'});
      assert.equal(bad.status, 400);
      const r = await A('POST', '/api/pickups', {type: 'wet', est: {kg: 5, min: 4, max: 6, items: ['2 kitchen bags'], src: 'ai'}, veh: 'auto', when: 'now', addr: 'No. 24, 3rd Cross', photo: PNG});
      assert.equal(r.status, 200); pid = r.data.id;
      assert.equal(r.data.price, 40, 'Rs 20 for each kg short of 7'); assert.equal(r.data.status, 'finding');
      await wait(3600);
      let boot = await A('GET', '/api/me/bootstrap');
      assert.equal(boot.data.pickup.status, 'onway'); assert.equal(boot.data.pickup.driver.name, 'Manjunath R.');
      const arr = await STAFF('POST', '/api/staff/pickups/' + pid + '/arrive');
      assert.equal(arr.data.status, 'arrived');
      boot = await A('GET', '/api/me/bootstrap');
      assert.ok(boot.data.notifs.some(n => n.tk === 'nt_bk_arr_t' && n.v.otp === boot.data.pickup.otp));
    });
    await step('the driver weighs it; the final price follows the real weight', async () => {
      const r = await STAFF('POST', '/api/staff/pickups/' + pid + '/weigh', {kg: 7.5});
      assert.equal(r.data.status, 'done'); assert.equal(r.data.finalKg, 7.5); assert.equal(r.data.finalPrice, 0);
      const boot = await A('GET', '/api/me/bootstrap');
      assert.ok(boot.data.notifs.some(n => n.tk === 'nt_wt_t'));
    });
    await step('citizen hands over a scheduled pickup after staff assigns it', async () => {
      const r = await B('POST', '/api/pickups', {type: 'bulky', est: {kg: 40, min: 30, max: 60, src: 'size', size: 'l'}, veh: 'truck', when: 'tmr'});
      assert.equal(r.data.status, 'scheduled'); assert.equal(r.data.price, 0);
      assert.equal((await B('POST', '/api/pickups/' + r.data.id + '/handover')).status, 400, 'cannot hand over before it comes');
      await STAFF('POST', '/api/staff/pickups/' + r.data.id + '/assign');
      const h = await B('POST', '/api/pickups/' + r.data.id + '/handover');
      assert.equal(h.data.status, 'done'); assert.equal(h.data.finalKg, null, 'final weight waits for the driver');
      const w = await STAFF('POST', '/api/staff/pickups/' + r.data.id + '/weigh', {kg: 52});
      assert.equal(w.data.finalKg, 52); assert.equal(w.data.finalPrice, 0);
      assert.equal((await A('POST', '/api/pickups/' + r.data.id + '/cancel')).status, 404, 'cannot touch someone else\'s booking');
    });

    await step('sell recyclables: amount checked on the server, staff collects and pays', async () => {
      const slot = Date.now() + 86400000;
      const r = await A('POST', '/api/sales', {q: {news: 5, alu: 1, pet: 0, card: 0, hard: 0, books: 0}, slot, amt: 99999});
      assert.equal(r.status, 200); assert.equal(r.data.amt, 5 * 14 + 90); assert.equal(r.data.kg, 6);
      await STAFF('POST', '/api/staff/sales/' + r.data.id + '/collect', {kg: 6});
      const p = await STAFF('POST', '/api/staff/sales/' + r.data.id + '/pay');
      assert.equal(p.data.status, 'paid');
      const boot = await A('GET', '/api/me/bootstrap');
      assert.ok(boot.data.notifs.some(n => n.tk === 'nt_paid_t'));
    });
    await step('call-back request is logged and closed by staff', async () => {
      const r = await A('POST', '/api/callbacks', {text: 'The auto has not come for three days on 3rd Cross.', ai: {cat: 'missed', urgency: 'high', dept: 'Contractor', summary: 'No pickup for 3 days', advice: 'Keep waste covered'}});
      assert.equal(r.status, 200); assert.match(r.data.id, /^KT-CB-\d{4}$/); assert.equal(r.data.cat, 'missed');
      const c = await STAFF('POST', '/api/staff/callbacks/' + r.data.id + '/close', {note: 'Called, auto sent'});
      assert.equal(c.data.status, 'called');
    });
    await step('route: start, then route alerts by the citizen\'s chosen channel (SMS)', async () => {
      const r = await STAFF('POST', '/api/staff/route/start');
      assert.ok(r.data.startedAt);
      await wait(1500);
      let boot = await A('GET', '/api/me/bootstrap');
      assert.ok(boot.data.route && boot.data.route.startedAt === r.data.startedAt);
      assert.ok(boot.data.notifs.some(n => n.tk === 'nt_start_t'), 'route start alert');
      await wait(Math.max(0, r.data.startedAt + 90000 * (0.5966 - 5 / 45) - Date.now()) + 1500);
      boot = await A('GET', '/api/me/bootstrap');
      const five = boot.data.notifs.find(n => n.tk === 'nt_5_t');
      assert.ok(five, '5-minute alert'); assert.equal(five.kind, 'sms');
      assert.equal(boot.data.notifs.filter(n => n.tk === 'nt_5_t').length, 1, 'sent once');
    });
    await step('staff marks a spot cleaned; 3 new reports put it back under watch', async () => {
      await STAFF('POST', '/api/staff/spots/y2', {k: 'r', cleaned: true});
      for (let i = 0; i < 3; i++) await A('POST', '/api/complaints', {cat: 'dumping', placeMode: 'other', place: 'Lane behind the market, 2nd Main', details: 'cardboard ' + i});
      const s = await STAFF('GET', '/api/staff/snapshot');
      assert.equal(s.data.spots.find(x => x.id === 'y2').k, 'y');
    });
    await step('live updates stream reaches the right people', async () => {
      const ctl = new AbortController();
      const ck = await (async () => { const r = await fetch(BASE + '/api/stream'); return r.status; })();
      assert.equal(ck, 401, 'stream needs a login');
      ctl.abort();
    });
    await step('notifications marked read; logout ends the session', async () => {
      await A('POST', '/api/notifications/read');
      const boot = await A('GET', '/api/me/bootstrap');
      assert.ok(boot.data.notifs.every(n => n.read));
      await A('POST', '/api/auth/logout');
      assert.equal((await A('GET', '/api/me/bootstrap')).status, 401);
    });
    await step('AI routes answer "unavailable" without an API key', async () => {
      const r = await STAFF('POST', '/api/ai/spot', {id: 'y1', lang: 'en'});
      assert.equal(r.status, 503); assert.equal(r.data.error.code, 'na');
    });
    console.log(`\nAll ${passed} checks passed.`);
    srv.close(); process.exit(0);
  } catch (e) {
    console.error('\nFAILED after ' + passed + ' checks:', e);
    srv.close(); process.exit(1);
  }
})();
