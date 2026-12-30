/* End-to-end test of the KasaTrace server: citizens, the four staff roles, homes confirmed by location (no ID),
   live truck tracking, breakdowns and replacement trucks, with a fresh database.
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

// faster clocks for the test: dispatch and travel in under a second
const SEED = require('../shared/seed.js');
SEED.PICKUP_DISPATCH_MS = 300;
SEED.PICKUP_TRAVEL_MS = 900;

const server = require('../server/index.js');
const BASE = 'http://127.0.0.1:' + process.env.PORT;
const wait = ms => new Promise(r => setTimeout(r, ms));
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const HOME = [12.9233, 77.5207];          // a home on Block A (route rt1)
const FAR = [12.9262, 77.5180];           // the start of route rt1: about 10 minutes away
const NEAR = [12.9238, 77.5195];          // on the route, about a minute before the home
const BLOCK_B = [12.9300, 77.5220];       // a home on Block B (route rt2)
const OFF_ROUTE = [12.9195, 77.5240];     // inside the ward, but more than 150 m from every route
const MOVED = [12.9255, 77.5230];         // a new home on Block A

function client(){
  const jar = {};
  return async function call(method, url, body){
    const headers = {};
    const ck = Object.entries(jar).map(([k, v]) => k + '=' + v).join('; ');
    if (ck) headers.cookie = ck;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const r = await fetch(BASE + url, {method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual'});
    (r.headers.getSetCookie ? r.headers.getSetCookie() : []).forEach(c => { const [kv] = c.split(';'); const i = kv.indexOf('='); const k = kv.slice(0, i), v = kv.slice(i + 1); if (v) jar[k] = v; else delete jar[k]; });
    const ct = r.headers.get('content-type') || '';
    const data = ct.includes('json') ? await r.json() : ct.startsWith('image/') ? Buffer.from(await r.arrayBuffer()) : await r.text();
    return {status: r.status, data, headers: r.headers};
  };
}
async function until(what, fn, ms){
  const end = Date.now() + (ms || 6000);
  for (;;){ const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out waiting for: ' + what); await wait(150); }
}
const ok = (r, what) => { assert.equal(r.status, 200, (what || '') + ' ' + JSON.stringify(r.data).slice(0, 300)); return r.data; };

let passed = 0;
async function step(name, fn){ await fn(); passed++; console.log('  ok  ' + name); }

(async () => {
  const srv = await server.start();
  await wait(300);
  const A = client(), B = client(), C = client(), OFF = client(), DRV = client(), DRV2 = client(), AGT = client(), MAR = client();
  async function login(cl, phone){ ok(await cl('POST', '/api/auth/otp', {phone})); return ok(await cl('POST', '/api/auth/verify', {phone, otp: '1234'})); }
  const notifs = async cl => ok(await cl('GET', '/api/me/bootstrap')).notifs;
  const hasNotif = async (cl, tk) => (await notifs(cl)).find(n => n.tk === tk);
  try {
    console.log('KasaTrace API test on ' + BASE);

    await step('health, website files, security headers (map tiles allowed), server code not served', async () => {
      const h = ok(await A('GET', '/api/health'));
      assert.equal(h.app, 'kasatrace'); assert.equal(h.ai, false); assert.equal(h.mode, 'server');
      const r = await A('GET', '/');
      assert.equal(r.status, 200); assert.match(r.data, /KasaTrace/);
      const csp = r.headers.get('content-security-policy');
      assert.match(csp, /default-src 'self'/); assert.match(csp, /tile\.openstreetmap\.org/);
      assert.match(r.headers.get('permissions-policy'), /geolocation=\(self\)/);
      assert.equal((await A('GET', '/shared/service.js')).status, 200);
      assert.equal((await A('GET', '/server/index.js')).status, 404);
      assert.equal((await A('GET', '/.env.example')).status, 404);
      const st = await A('GET', '/staff'); assert.equal(st.status, 302); assert.equal(st.headers.get('location'), '/#staff');
    });

    await step('APIs need a login', async () => {
      assert.equal((await A('GET', '/api/me/bootstrap')).status, 401);
      assert.equal((await A('GET', '/api/me/track')).status, 401);
      assert.equal((await A('GET', '/api/staff/snapshot')).status, 401);
      assert.equal((await A('POST', '/api/staff/gps', {lat: 1, lng: 1})).status, 401);
    });

    await step('the map starts with the 8 real places only: no sample reports', async () => {
      const m = ok(await A('GET', '/api/map'));
      assert.equal(m.spots.length, 8);
      assert.ok(m.spots.every(s => typeof s.lat === 'number' && typeof s.lng === 'number'));
      assert.equal(m.mapReports.length, 0); assert.deepEqual(m.missedStreets, []);
      assert.ok(m.spots.every(s => s.r7.every(n => n === 0)));
      assert.deepEqual(m.ward.center, SEED.WARD.center);
    });

    await step('OTP login: wrong code refused, 1234 accepted; a new citizen starts empty and unverified', async () => {
      ok(await A('POST', '/api/auth/otp', {phone: '9876543210'}));
      assert.equal((await A('POST', '/api/auth/verify', {phone: '9876543210', otp: '0000'})).status, 400);
      const r = ok(await A('POST', '/api/auth/verify', {phone: '9876543210', otp: '1234'}));
      assert.equal(r.isNew, true); assert.equal(r.user.verified, false); assert.equal(r.user.verify.status, 'none');
      const b = ok(await A('GET', '/api/me/bootstrap'));
      assert.equal(b.complaints.length, 0); assert.equal(b.notifs.length, 0); assert.equal(b.route, null);
      ok(await A('PATCH', '/api/me', {name: 'Lakshmi', address: '14, 2nd Cross, Ideal Homes'}));
      await login(B, '9000000002'); await login(C, '9000000003');
    });

    await step('an unverified citizen sees no truck tracking', async () => {
      const t = ok(await A('GET', '/api/me/track'));
      assert.equal(t.verified, false); assert.equal(t.vehicle, null); assert.equal(t.route, null);
    });

    await step('citizen confirms their home with the phone\'s location (no ID): accurate and near a route = confirmed at once', async () => {
      assert.equal((await A('POST', '/api/me/verify', {})).status, 400, 'a location is needed');
      const out = await A('POST', '/api/me/verify', {method: 'gps', lat: 12.9716, lng: 77.5946, acc: 10});
      assert.equal(out.status, 400); assert.equal(out.data.error.code, 'outside', 'outside the ward');
      const weak = ok(await A('POST', '/api/me/verify', {method: 'gps', lat: HOME[0], lng: HOME[1], acc: 180}));
      assert.equal(weak.verified, false); assert.equal(weak.verify.status, 'pending'); assert.equal(weak.verify.method, 'map', 'a weak fix counts as a hand pin');
      const u = ok(await A('POST', '/api/me/verify', {method: 'gps', lat: HOME[0], lng: HOME[1], acc: 25, street: '2nd Cross'}));
      assert.equal(u.verified, true); assert.equal(u.verify.status, 'verified'); assert.equal(u.verify.by, 'gps'); assert.equal(u.verify.method, 'gps');
      assert.equal(u.routeId, 'rt1'); assert.equal(u.routeName, 'Ideal Homes, Block A'); assert.deepEqual(u.home, HOME);
      const b = ok(await A('GET', '/api/me/bootstrap'));
      assert.equal(b.user.verified, true); assert.equal(b.route.id, 'rt1'); assert.ok(b.route.path.length > 2);
      assert.ok(b.streets.includes('2nd Cross') && b.streets.includes('1st Main'), 'the street list for suggestions');
      assert.equal(ok(await A('PATCH', '/api/me', {street: '3rd Cross'})).street, '3rd Cross', 'citizens keep their street up to date');
      ok(await A('PATCH', '/api/me', {street: '2nd Cross'}));
    });

    await step('a pin placed by hand, or a location far from every route, waits for the ward office', async () => {
      const b = ok(await B('POST', '/api/me/verify', {method: 'map', lat: BLOCK_B[0], lng: BLOCK_B[1], street: '1st Main'}));
      assert.equal(b.verified, false); assert.equal(b.verify.status, 'pending'); assert.equal(b.verify.method, 'map');
      const c = ok(await C('POST', '/api/me/verify', {method: 'gps', lat: OFF_ROUTE[0], lng: OFF_ROUTE[1], acc: 15}));
      assert.equal(c.verified, false); assert.equal(c.verify.status, 'pending'); assert.equal(c.verify.method, 'gps');
      assert.equal(ok(await B('GET', '/api/me/track')).vehicle, null, 'no tracking until the office checks it');
    });

    await step('staff login: wrong PIN refused, admin/4321 accepted', async () => {
      assert.equal((await OFF('POST', '/api/staff/login', {id: 'admin', pin: '0000'})).status, 401);
      const r = ok(await OFF('POST', '/api/staff/login', {id: 'admin', pin: '4321'}));
      assert.equal(r.staff.role, 'officer');
      const s = ok(await OFF('GET', '/api/staff/snapshot'));
      assert.equal(s.overview.pendingVerify, 2);
      assert.equal(s.pending.length, 2);
      assert.ok(s.pending.every(p => !('idType' in p.verify) && !('idPhotoId' in p.verify) && !('hasPhoto' in p.verify)), 'no ID anywhere');
      const pb = s.pending.find(p => p.phone === '9000000002');
      assert.equal(pb.verify.method, 'map'); assert.equal(pb.verify.near.routeId, 'rt2'); assert.deepEqual(pb.verify.proposed, BLOCK_B);
      assert.equal(s.routes.length, 2); assert.equal(s.vehicles.length, 4);
    });

    await step('officer adds a driver, a call-centre agent and a marshal (PIN rules checked)', async () => {
      assert.equal((await OFF('POST', '/api/staff/staff', {id: 'ravi', name: 'Ravi', role: 'driver', pin: '12'})).status, 400);
      assert.equal((await OFF('POST', '/api/staff/staff', {id: 'ravi', name: 'Ravi', role: 'pilot', pin: '1111'})).status, 400);
      ok(await OFF('POST', '/api/staff/staff', {id: 'ravi', name: 'Ravi K', role: 'driver', pin: '1111', phone: '9800000001', vehicleNo: 'KA 02 HF 2290'}));
      ok(await OFF('POST', '/api/staff/staff', {id: 'asha', name: 'Asha', role: 'agent', pin: '2222'}));
      ok(await OFF('POST', '/api/staff/staff', {id: 'manju', name: 'Manju', role: 'marshal', pin: '3333'}));
      ok(await DRV('POST', '/api/staff/login', {id: 'ravi', pin: '1111'}));
      ok(await AGT('POST', '/api/staff/login', {id: 'Asha', pin: '2222'}));
      ok(await MAR('POST', '/api/staff/login', {id: 'manju', pin: '3333'}));
      const v = ok(await OFF('GET', '/api/staff/snapshot')).vehicles.find(x => x.vehicleNo === 'KA 02 HF 2290');
      assert.equal(v.driverName, 'Ravi K'); assert.equal(v.driverPhone, '9800000001');
    });

    await step('each role only gets its own tools', async () => {
      assert.equal((await DRV('GET', '/api/staff/citizens')).status, 403);
      assert.equal((await MAR('POST', '/api/staff/citizens/U00001/verify', {approve: true})).status, 403);
      assert.equal((await AGT('POST', '/api/staff/vehicles', {vehicleNo: 'KA 01 AA 1111'})).status, 403);
      assert.equal((await AGT('POST', '/api/staff/settings', {sim: true})).status, 403);
      assert.equal((await MAR('POST', '/api/staff/notices', {message: 'hello'})).status, 403);
      assert.equal((await DRV('POST', '/api/staff/complaints/KT-0000-0001/step', {step: 1})).status, 403);
      assert.equal((await AGT('POST', '/api/staff/gps', {lat: 12.9, lng: 77.5})).status, 403);
      const d = ok(await DRV('GET', '/api/staff/snapshot'));
      assert.equal(d.role, 'driver'); assert.equal(d.myVehicle.vehicleNo, 'KA 02 HF 2290'); assert.equal(d.myRoute.id, 'rt1');
      assert.equal(d.complaints, undefined, 'drivers do not get complaints'); assert.equal(d.pending, undefined);
      const m = ok(await MAR('GET', '/api/staff/snapshot'));
      assert.ok(Array.isArray(m.complaints)); assert.equal(m.pending, undefined); assert.equal(m.callbacks, undefined);
    });

    await step('no ID proofs: the old ID photo route is gone, and ID photos left from before are deleted', async () => {
      assert.equal((await AGT('GET', '/api/staff/citizens/U00002/id-photo')).status, 404);
      // a citizen record from the ID-proof version, with its photo on file
      const pid = await server.store.putPhoto(PNG, {kind: 'proof', uid: 'U00003', ref: 'U00003'});
      const file = server.store.photoFile(pid).file;
      const old = await server.store.getUser('U00003');
      old.verify = Object.assign({}, old.verify, {idType: 'voter', idPhotoId: pid, hasPhoto: true});
      await server.store.saveUser(old);
      assert.equal(await server.svc.purgeIdProofs(), 1);
      assert.equal(server.store.photoFile(pid), null); assert.equal(fs.existsSync(file), false);
      const now = await server.store.getUser('U00003');
      assert.equal(now.verify.idType, undefined); assert.equal(now.verify.idPhotoId, undefined);
      assert.equal(now.verify.status, 'pending'); assert.deepEqual(now.verify.proposed, OFF_ROUTE, 'the home pin stays');
    });

    await step('agent checks the hand-placed pin: confirms it with the route; the citizen is told', async () => {
      const list = ok(await AGT('GET', '/api/staff/citizens?status=pending'));
      assert.equal(list.length, 2);
      assert.equal((await AGT('POST', '/api/staff/citizens/U00002/verify', {action: 'approve', routeId: 'nope'})).status, 400);
      const v = ok(await AGT('POST', '/api/staff/citizens/U00002/verify', {action: 'approve', routeId: 'rt2', lat: BLOCK_B[0], lng: BLOCK_B[1]}));
      assert.equal(v.verify.status, 'verified'); assert.equal(v.verify.by, 'office'); assert.deepEqual(v.home, BLOCK_B); assert.equal(v.street, '1st Main');
      const b = ok(await B('GET', '/api/me/bootstrap'));
      assert.equal(b.user.verified, true); assert.equal(b.user.routeId, 'rt2'); assert.ok(b.notifs.find(n => n.tk === 'nt_ver_ok_t'));
    });

    await step('agent says why a pin is not accepted; the citizen can share their location again', async () => {
      assert.equal((await AGT('POST', '/api/staff/citizens/U00003/verify', {action: 'reject'})).status, 400, 'a reason is needed');
      const v = ok(await AGT('POST', '/api/staff/citizens/U00003/verify', {action: 'reject', reason: 'That is the depot, not a home'}));
      assert.equal(v.verify.status, 'rejected');
      const c = ok(await C('GET', '/api/me/bootstrap'));
      assert.equal(c.user.verify.reason, 'That is the depot, not a home'); assert.ok(c.notifs.find(n => n.tk === 'nt_ver_no_t'));
      assert.equal(ok(await C('GET', '/api/me/track')).vehicle, null);
      assert.equal(ok(await C('POST', '/api/me/verify', {method: 'map', lat: HOME[0], lng: HOME[1]})).verify.status, 'pending');
    });

    await step('moving house: a new hand pin waits while the current home keeps its truck; the office moves it or says why not', async () => {
      const u = ok(await B('POST', '/api/me/verify', {method: 'map', lat: MOVED[0], lng: MOVED[1]}));
      assert.equal(u.verified, true, 'still confirmed'); assert.equal(u.routeId, 'rt2'); assert.equal(u.verify.next.method, 'map');
      assert.equal(ok(await B('GET', '/api/me/track')).route.id, 'rt2', 'still tracking the current home');
      const s = ok(await OFF('GET', '/api/staff/snapshot'));
      assert.ok(s.pending.find(p => p.id === 'U00002' && p.verify.next), 'the change waits for the office');
      ok(await OFF('POST', '/api/staff/citizens/U00002/verify', {action: 'reject', reason: 'Please place it on your gate'}));
      let b = ok(await B('GET', '/api/me/bootstrap'));
      assert.equal(b.user.verified, true); assert.equal(b.user.verify.next, null); assert.equal(b.user.verify.nextReason, 'Please place it on your gate');
      assert.ok(b.notifs.find(n => n.tk === 'nt_ver_chg_no_t'));
      ok(await B('POST', '/api/me/verify', {method: 'map', lat: MOVED[0], lng: MOVED[1]}));
      const v = ok(await OFF('POST', '/api/staff/citizens/U00002/verify', {action: 'approve', routeId: 'rt1', lat: MOVED[0], lng: MOVED[1]}));
      assert.deepEqual(v.home, MOVED); assert.equal(v.routeId, 'rt1'); assert.equal(v.verify.next, null);
      // moving by the phone's location needs nobody: back to Block B at once
      const g = ok(await B('POST', '/api/me/verify', {method: 'gps', lat: BLOCK_B[0], lng: BLOCK_B[1], acc: 30}));
      assert.equal(g.routeId, 'rt2'); assert.deepEqual(g.home, BLOCK_B); assert.equal(g.verify.by, 'gps');
    });

    await step('the office can take back a confirmation, with a reason; tracking stops', async () => {
      assert.equal((await OFF('POST', '/api/staff/citizens/U00002/verify', {action: 'remove'})).status, 400);
      ok(await OFF('POST', '/api/staff/citizens/U00002/verify', {action: 'remove', reason: 'Not a resident of this ward'}));
      const b = ok(await B('GET', '/api/me/bootstrap'));
      assert.equal(b.user.verified, false); assert.equal(b.user.verify.status, 'rejected');
      assert.equal(ok(await B('GET', '/api/me/track')).vehicle, null);
      ok(await B('POST', '/api/me/verify', {method: 'gps', lat: BLOCK_B[0], lng: BLOCK_B[1], acc: 30}));
      assert.equal(ok(await B('GET', '/api/me/bootstrap')).user.verified, true);
    });

    await step('verified citizen sees their area truck: not started until the driver starts', async () => {
      const t = ok(await A('GET', '/api/me/track'));
      assert.equal(t.verified, true); assert.equal(t.route.id, 'rt1'); assert.equal(t.vehicle.vehicleNo, 'KA 02 HF 2290');
      assert.equal(t.state, 'not_started'); assert.equal(t.vehicle.pos, null);
    });

    await step('driver starts the run and shares GPS: the citizen gets "started", live position and ETA', async () => {
      const run = ok(await DRV('POST', '/api/staff/run/start'));
      assert.equal(run.source, 'gps'); assert.equal(run.routeId, 'rt1');
      ok(await DRV('POST', '/api/staff/gps', {lat: FAR[0], lng: FAR[1], speed: 9, heading: 90, acc: 12}));
      await until('the start alert', () => hasNotif(A, 'nt_start_t'));
      const t = ok(await A('GET', '/api/me/track'));
      assert.equal(t.state, 'running'); assert.equal(t.vehicle.pos.source, 'gps');
      assert.ok(t.eta.min > 5 && t.eta.min < 20, 'about 10 minutes away: ' + t.eta.min);
      assert.equal(await hasNotif(A, 'nt_5_t'), undefined, 'no 5-minute alert yet');
      assert.equal(ok(await C('GET', '/api/me/track')).vehicle, null, 'citizens whose home is not confirmed still see no truck');
    });

    await step('the truck comes near: the 5-minute alert arrives once', async () => {
      await wait(2600);   // positions are kept at most every 2.5 s per vehicle
      ok(await DRV('POST', '/api/staff/gps', {lat: NEAR[0], lng: NEAR[1]}));
      await until('the 5-minute alert', () => hasNotif(A, 'nt_5_t'));
      const t = ok(await A('GET', '/api/me/track'));
      assert.ok(t.eta.min <= 5); assert.equal(t.eta.near, true);
      await wait(1700);
      assert.equal((await notifs(A)).filter(n => n.tk === 'nt_5_t').length, 1);
      const f = ok(await OFF('GET', '/api/staff/fleet'));
      assert.equal(f.vehicles.find(v => v.vehicleNo === 'KA 02 HF 2290').pos.source, 'gps');
      assert.equal(ok(await DRV('GET', '/api/staff/fleet')).vehicles.length, 1, 'a driver sees only their own vehicle');
    });

    await step('breakdown: only "broken" for drivers; the route\'s citizens are told at once', async () => {
      assert.equal((await DRV('POST', '/api/staff/vehicles/KA 02 HF 3311/status', {status: 'broken'})).status, 403, 'not their vehicle');
      assert.equal((await DRV('POST', '/api/staff/vehicles/KA 02 HF 2290/status', {status: 'ok'})).status, 403);
      ok(await DRV('POST', '/api/staff/vehicles/KA 02 HF 2290/status', {status: 'broken', note: 'Clutch'}));
      assert.ok(await hasNotif(A, 'nt_broken_t'));
      const t = ok(await A('GET', '/api/me/track'));
      assert.equal(t.state, 'broken'); assert.equal(t.eta, null);
    });

    await step('officer sends the spare: citizens switch to the new truck\'s tracker in real time', async () => {
      assert.equal((await AGT('POST', '/api/staff/routes/rt1/vehicle', {vehicleNo: 'KA 02 HF 4120'})).status, 403);
      assert.equal((await OFF('POST', '/api/staff/routes/rt1/vehicle', {vehicleNo: 'KA 02 HF 2290'})).status, 400, 'a broken vehicle cannot be sent');
      ok(await OFF('POST', '/api/staff/routes/rt1/vehicle', {vehicleNo: 'KA 02 HF 4120'}));
      assert.ok(await hasNotif(A, 'nt_newtruck_t'));
      let t = ok(await A('GET', '/api/me/track'));
      assert.equal(t.vehicle.vehicleNo, 'KA 02 HF 4120'); assert.equal(t.vehicle.replacedFrom, 'KA 02 HF 2290'); assert.equal(t.state, 'running');
      ok(await OFF('POST', '/api/staff/staff', {id: 'kiran', name: 'Kiran', role: 'driver', pin: '4444', vehicleNo: 'KA 02 HF 4120'}));
      ok(await DRV2('POST', '/api/staff/login', {id: 'kiran', pin: '4444'}));
      ok(await DRV2('POST', '/api/staff/gps', {lat: NEAR[0], lng: NEAR[1] - 0.0004}));
      t = ok(await A('GET', '/api/me/track'));
      assert.equal(t.vehicle.pos.source, 'gps'); assert.ok(Math.abs(t.vehicle.pos.lng - (NEAR[1] - 0.0004)) < 1e-6);
      assert.equal(ok(await DRV('GET', '/api/staff/snapshot')).myRoute, null, 'the broken truck is off the route');
      ok(await OFF('POST', '/api/staff/vehicles/KA 02 HF 2290/status', {status: 'ok', note: 'Repaired'}));
    });

    await step('presentation mode: simulated trucks move on every route, then stop', async () => {
      ok(await OFF('POST', '/api/staff/settings', {sim: true}));
      const f = ok(await OFF('GET', '/api/staff/fleet'));
      assert.equal(f.sim, true);
      const v2 = f.vehicles.find(v => v.vehicleNo === 'KA 02 HF 3311');
      assert.equal(v2.pos.source, 'sim'); assert.equal(v2.route, 'rt2');
      const run2 = f.runs.find(r => r.routeId === 'rt2'); assert.equal(run2.source, 'sim');
      await wait(400);
      const v2b = ok(await OFF('GET', '/api/staff/fleet')).vehicles.find(v => v.vehicleNo === 'KA 02 HF 3311');
      assert.ok(v2b.pos.lat !== v2.pos.lat || v2b.pos.lng !== v2.pos.lng, 'the simulated truck moves');
      ok(await OFF('POST', '/api/staff/settings', {sim: false}));
      const f2 = ok(await OFF('GET', '/api/staff/fleet'));
      assert.ok(f2.runs.find(r => r.routeId === 'rt2').endedAt);
    });

    await step('citizen reports dumping from GPS with a photo; officer assigns it; marshal resolves with a photo', async () => {
      const c = ok(await A('POST', '/api/complaints', {cat: 'dumping', placeMode: 'gps', lat: 12.9251, lng: 77.5247, details: 'Bags by the transformer', photo: PNG}));
      assert.equal(c.lat, 12.9251); assert.equal(c.filedBy, 'citizen');
      const snap = ok(await OFF('GET', '/api/staff/snapshot'));
      const sc = snap.complaints.find(x => x.id === c.id);
      assert.equal(sc.reporter.name, 'Lakshmi');
      const ev = ok(await MAR('GET', '/api/staff/complaints/' + c.id + '/evidence'));
      assert.match(ev.photo, /^\/api\/staff\/photos\//);
      assert.equal((await DRV('GET', '/api/staff/complaints/' + c.id + '/evidence')).status, 403);
      assert.equal((await AGT('POST', '/api/staff/complaints/' + c.id + '/assign', {staffId: 'manju'})).status, 403);
      const a = ok(await OFF('POST', '/api/staff/complaints/' + c.id + '/assign', {staffId: 'manju'}));
      assert.equal(a.assignee, 'manju'); assert.equal(a.step, 1);
      ok(await MAR('POST', '/api/staff/complaints/' + c.id + '/step', {step: 2, note: 'On site'}));
      const done = ok(await MAR('POST', '/api/staff/complaints/' + c.id + '/step', {step: 3, note: 'Cleared', photo: PNG}));
      assert.equal(done.step, 3); assert.ok(done.resolvedAt);
      assert.equal(done.events[done.events.length - 1].staffName, 'Manju'); assert.ok(done.events[done.events.length - 1].photoId);
      assert.ok((await notifs(A)).filter(n => n.tk === 'nt_status_t').length >= 3);
    });

    await step('the public map shows reports without names; reports about a person stay off it', async () => {
      assert.equal((await A('POST', '/api/complaints', {cat: 'person', placeMode: 'home'})).status, 400, 'proof needed');
      ok(await A('POST', '/api/complaints', {cat: 'person', placeMode: 'home', who: 'resident', photo: PNG}));
      const m = ok(await C('GET', '/api/map'));
      assert.equal(m.mapReports.length, 1);
      const raw = JSON.stringify(m.mapReports);
      assert.ok(!raw.includes('Lakshmi') && !raw.includes('9876543210') && !raw.includes('U00001'));
    });

    await step('agent files a complaint for a phone caller', async () => {
      const c = ok(await AGT('POST', '/api/staff/complaints', {phone: '9111111111', name: 'Caller', street: '5th Cross', cat: 'dumping', place: 'Near the metro pillar 112', details: 'Heap of bags'}));
      assert.equal(c.filedBy, 'agent'); assert.equal(c.events[0].by, 'staff');
    });

    await step('places: officer adds, moves and deletes; marshal needs a photo to mark cleaned', async () => {
      assert.equal((await MAR('POST', '/api/staff/spots', {name: {en: 'X'}, lat: 12.92, lng: 77.52})).status, 403);
      assert.equal((await OFF('POST', '/api/staff/spots', {name: {en: 'Bin point'}})).status, 400, 'needs a pin');
      const s = ok(await OFF('POST', '/api/staff/spots', {k: 'g', name: {en: 'New bin point'}, note: {en: 'Give dry waste here'}, lat: 12.9271, lng: 77.5222}));
      assert.equal(s.name.kn, 'New bin point');
      const moved = ok(await OFF('PUT', '/api/staff/spots/' + s.id, {k: 'g', name: {en: 'New bin point'}, lat: 12.9275, lng: 77.5222}));
      assert.equal(moved.lat, 12.9275);
      assert.equal((await MAR('POST', '/api/staff/spots/r1', {k: 'r', cleaned: true})).status, 400);
      const r1 = ok(await MAR('POST', '/api/staff/spots/r1', {k: 'r', cleaned: true, photo: PNG}));
      assert.ok(r1.cleanedAt && r1.cleanPhotoId);
      assert.equal((await MAR('POST', '/api/staff/spots/r1', {k: 'g'})).status, 403);
      ok(await OFF('DELETE', '/api/staff/spots/' + s.id));
      assert.equal(ok(await A('GET', '/api/map')).spots.length, 8);
    });

    await step('three homes on a street report a missed auto: one alert to the team', async () => {
      ok(await B('PATCH', '/api/me', {street: '2nd Cross'})); ok(await C('PATCH', '/api/me', {street: '2nd Cross'}));
      ok(await A('POST', '/api/missed'));
      ok(await A('POST', '/api/missed'));
      ok(await B('POST', '/api/missed'));
      const m = ok(await C('POST', '/api/missed'));
      assert.equal(m.count, 3); assert.ok(m.alertedAt);
      const s = ok(await OFF('GET', '/api/staff/snapshot'));
      assert.equal(s.alerts.length, 1);
      assert.equal(s.complaints.filter(c => c.cat === 'missed').length, 1);
    });

    await step('the public map marks the street where the pickup was missed: how many reports, never who sent them', async () => {
      const m = ok(await client()('GET', '/api/map')), s = m.missedStreets[0], route = SEED.ROUTES.find(r => r.streets.includes('2nd Cross'));
      assert.equal(m.missedStreets.length, 1); assert.equal(s.street, '2nd Cross'); assert.deepEqual(s.r7, [0, 0, 0, 0, 0, 0, 3]);
      assert.equal(s.step, 1); assert.equal(s.open, true); assert.ok(s.alertedAt);
      assert.ok(s.path.length > 1 && s.path.every(p => SEED.project(route.path, p).d < 1), 'marked along its route');
      assert.deepEqual(Object.keys(s).sort(), ['alertedAt', 'id', 'open', 'path', 'r7', 'step', 'street', 'xy']);
      assert.equal(m.mapReports.filter(r => r.cat === 'missed').length, 0, 'the alert is the marked street, not a pin at the home of whoever reported last');
      const me = ok(await A('GET', '/api/me/bootstrap')); assert.equal(me.missed.street, s.id, 'her own street is known as hers');
    });

    await step('a report sent from home is near the home on the public map, never at it; the ward office sees the exact place', async () => {
      const c = ok(await A('POST', '/api/complaints', {cat: 'other', placeMode: 'home', details: 'Smell'})), home = ok(await A('GET', '/api/me/bootstrap')).user.home;
      assert.deepEqual([c.lat, c.lng], home);
      const m = ok(await client()('GET', '/api/map')), r = m.mapReports.find(x => x.id === c.id);
      const off = SEED.dist([r.lat, r.lng], home); assert.ok(off > 5 && off < 250, 'it is ' + off + ' m away');
      const raw = JSON.stringify(m); for (const secret of [String(home[0]), String(home[1]), 'Lakshmi', '9876543210', 'U00001', '14, 2nd Cross']) assert.ok(!raw.includes(secret), 'the public map gives away ' + secret);
      const o = ok(await OFF('GET', '/api/staff/snapshot')).complaints.find(x => x.id === c.id); assert.deepEqual([o.lat, o.lng], home);
    });

    await step('a street that no route lists may be an address someone typed: only the office and the call centre see it', async () => {
      const N = client(); await login(N, '9000000077'); ok(await N('PATCH', '/api/me', {street: 'Behind the temple, house 12'})); ok(await N('POST', '/api/missed'));
      const sees = async cl => JSON.stringify(ok(await cl('GET', '/api/staff/snapshot'))).includes('house 12');
      assert.ok(!JSON.stringify(ok(await client()('GET', '/api/map'))).includes('house 12'));
      assert.ok(!JSON.stringify(ok(await B('GET', '/api/me/bootstrap'))).includes('house 12'));
      assert.deepEqual([await sees(OFF), await sees(AGT), await sees(MAR), await sees(DRV)], [true, true, false, false]);
      const d = ok(await DRV('GET', '/api/staff/snapshot')).missedStreets.find(x => x.street === '2nd Cross');
      assert.equal(d.routeId, 'rt1'); assert.equal(d.complaintId, undefined);
      // with a confirmed home near a route, that part of the route is marked, without the name and without a trace of it
      const typed = 'Behind the temple, house 12', at = [12.9241, 77.5226]; ok(await N('POST', '/api/me/verify', {method: 'gps', lat: at[0], lng: at[1], acc: 10, street: typed}));
      const raw = ok(await client()('GET', '/api/map')), s = raw.missedStreets.find(x => !x.street), me = ok(await N('GET', '/api/me/bootstrap'));
      assert.ok(SEED.pathLen(s.path) >= 150, 'a stretch, not a point'); assert.ok(!JSON.stringify(raw).includes('house 12')); assert.notEqual(s.id, 'm' + SEED.hash(SEED.norm(typed)).toString(36));
      assert.equal(me.missed.street, s.id, 'their own street is known as theirs');
      ok(await OFF('POST', '/api/staff/citizens/' + me.user.id + '/verify', {action: 'remove', reason: 'End of this check'}));
    });

    await step('street names: "3rd Cross Road" is 3rd Cross, "13rd Cross" is not; each street gets its own part of the route', async () => {
      const on = s => (SEED.listedStreet(s, SEED.ROUTES) || {}).name;
      assert.deepEqual(['3rd Cross Road', ' 3RD  cross, Block A', '1st Main'].map(on), ['3rd Cross', '3rd Cross', '1st Main']);
      assert.deepEqual(['13rd Cross', '21st Cross', '', 'Somewhere'].map(on), [undefined, undefined, undefined, undefined]);
      for (const r of SEED.ROUTES){
        const at = r.streets.map(s => { const m = SEED.streetOnRoute(s, SEED.ROUTES); assert.equal(m.routeId, r.id); assert.equal(m.xy.length, m.path.length); return SEED.project(r.path, SEED.pointAt(m.path, SEED.pathLen(m.path) / 2)).s; });
        assert.deepEqual(at, at.slice().sort((a, b) => a - b), 'in the order the truck drives');
      }
    });

    await step('home pickup: auto-dispatch to a free vehicle (not the one on a route), arrival, weighing', async () => {
      const p = ok(await A('POST', '/api/pickups', {type: 'dry', est: {kg: 12, src: 'size', size: 'm'}, veh: 'auto', when: 'now', lat: HOME[0], lng: HOME[1]}));
      assert.equal(p.status, 'finding'); assert.deepEqual(p.home, HOME);
      const on = await until('dispatch', async () => { const b = ok(await A('GET', '/api/me/bootstrap')); return b.pickup && b.pickup.status === 'onway' && b.pickup; });
      assert.equal(on.vehicleNo, 'KA 02 MT 7710');
      const t = ok(await A('GET', '/api/me/track'));
      assert.equal(t.pickup.vehicleNo, 'KA 02 MT 7710'); assert.ok(t.pickup.pos);
      await until('arrival', async () => (ok(await A('GET', '/api/me/bootstrap')).pickup || {}).status === 'arrived');
      assert.ok(await hasNotif(A, 'nt_bk_arr_t'));
      assert.equal((await DRV('POST', '/api/staff/pickups/' + p.id + '/weigh', {kg: 14})).status, 403, 'not on the driver\'s vehicle');
      const w = ok(await OFF('POST', '/api/staff/pickups/' + p.id + '/weigh', {kg: 14}));
      assert.equal(w.status, 'done'); assert.equal(w.finalKg, 14); assert.equal(w.finalPrice, SEED.priceFor(14));
    });

    await step('a pickup on a driver\'s vehicle waits for the driver to tap "arrived"', async () => {
      ok(await OFF('POST', '/api/staff/staff', {id: 'mohan', name: 'Mohan', role: 'driver', pin: '5555', vehicleNo: 'KA 02 MT 7710'}));
      const D3 = client(); ok(await D3('POST', '/api/staff/login', {id: 'mohan', pin: '5555'}));
      const p = ok(await B('POST', '/api/pickups', {type: 'bulky', est: {kg: 40, src: 'size', size: 'l'}, veh: 'truck', when: 'eve', addr: '3, 2nd Cross'}));
      assert.equal(p.status, 'scheduled');
      const a = ok(await AGT('POST', '/api/staff/pickups/' + p.id + '/assign', {vehicleNo: 'KA 02 MT 7710'}));
      assert.equal(a.status, 'onway'); assert.equal(a.driverId, 'mohan');
      await wait(1300);
      assert.equal(ok(await B('GET', '/api/me/bootstrap')).pickup.status, 'onway', 'no auto-arrival when a driver is linked');
      const mine = ok(await D3('GET', '/api/staff/snapshot')).pickups;
      assert.ok(mine.find(x => x.id === p.id && x.status === 'onway'));
      assert.ok(mine.every(x => x.vehicleNo === 'KA 02 MT 7710'));
      ok(await D3('POST', '/api/staff/pickups/' + p.id + '/arrive'));
      const w = ok(await D3('POST', '/api/staff/pickups/' + p.id + '/weigh', {kg: 38.5}));
      assert.equal(w.status, 'done'); assert.equal(w.finalKg, 38.5);
    });

    await step('recyclables: driver collects, officer pays, citizen is told', async () => {
      const s = ok(await A('POST', '/api/sales', {q: {pet: 3, news: 5}, slot: Date.now() + 3600000}));
      assert.equal(s.kg, 8);
      const col = ok(await DRV('POST', '/api/staff/sales/' + s.id + '/collect', {kg: 7.5}));
      assert.equal(col.status, 'collected'); assert.equal(col.collectedBy, 'ravi');
      assert.equal((await DRV('POST', '/api/staff/sales/' + s.id + '/pay')).status, 403);
      ok(await OFF('POST', '/api/staff/sales/' + s.id + '/pay'));
      assert.ok(await hasNotif(A, 'nt_paid_t'));
    });

    await step('call-back requests are logged and closed by an agent', async () => {
      const c = ok(await A('POST', '/api/callbacks', {text: 'The auto skipped our lane twice this week'}));
      assert.equal(c.summary, '');
      const cl = ok(await AGT('POST', '/api/staff/callbacks/' + c.id + '/close', {note: 'Spoke to her'}));
      assert.equal(cl.status, 'called'); assert.equal(cl.handledBy, 'asha');
    });

    await step('notices reach the verified citizens of a route', async () => {
      const n = ok(await AGT('POST', '/api/staff/notices', {routeId: 'rt1', message: 'No collection on Friday (festival).'}));
      assert.equal(n.count, 1);
      const got = await hasNotif(A, 'nt_notice_t');
      assert.equal(got.v.msg, 'No collection on Friday (festival).');
      assert.equal(await hasNotif(C, 'nt_notice_t'), undefined);
    });

    await step('fleet and routes: add, edit, delete; GPS trail becomes a route path', async () => {
      assert.equal((await OFF('POST', '/api/staff/vehicles', {vehicleNo: 'x'})).status, 400);
      const v = ok(await OFF('POST', '/api/staff/vehicles', {vehicleNo: 'ka 05 ab 1234', kind: 'truck', pickups: true}));
      assert.equal(v.vehicleNo, 'KA 05 AB 1234');
      const r = ok(await OFF('POST', '/api/staff/routes', {name: 'Block C', streets: ['7th Cross'], vehicleNo: 'KA 05 AB 1234', path: [[12.928, 77.52], [12.928, 77.523]]}));
      assert.equal(r.pathXY.length, 2);
      await wait(2600);
      ok(await DRV2('POST', '/api/staff/gps', {lat: 12.9240, lng: 77.5200}));
      const t2 = ok(await OFF('POST', '/api/staff/routes/rt1/trail'));
      assert.equal(t2.path.length, 2);
      assert.equal((await OFF('DELETE', '/api/staff/routes/rt1')).status, 400, 'citizens are on it');
      ok(await OFF('DELETE', '/api/staff/routes/' + r.id));
      ok(await OFF('DELETE', '/api/staff/vehicles/KA 05 AB 1234'));
      assert.equal(ok(await OFF('GET', '/api/staff/fleet')).vehicles.length, 4);
    });

    await step('staff PIN change; the last ward officer cannot be removed', async () => {
      assert.equal((await AGT('POST', '/api/staff/me/pin', {current: '0000', next: '9999'})).status, 400);
      ok(await AGT('POST', '/api/staff/me/pin', {current: '2222', next: '9999'}));
      const A2 = client(); assert.equal((await A2('POST', '/api/staff/login', {id: 'asha', pin: '2222'})).status, 401);
      ok(await A2('POST', '/api/staff/login', {id: 'asha', pin: '9999'}));
      assert.equal((await OFF('POST', '/api/staff/staff', {id: 'admin', name: 'Ward officer', role: 'officer', active: false})).status, 400);
      ok(await OFF('POST', '/api/staff/staff', {id: 'manju', name: 'Manju', role: 'marshal', active: false}));
      assert.equal((await MAR('GET', '/api/staff/snapshot')).status, 401, 'a removed staff member is logged out');
    });

    await step('live updates: stream says hello; the change feed lists new topics', async () => {
      const ctrl = new AbortController();
      const r = await fetch(BASE + '/api/stream', {headers: {cookie: ''}, signal: ctrl.signal});
      assert.equal(r.status, 401); ctrl.abort();
      const before = ok(await A('GET', '/api/changes?since=0'));
      ok(await A('POST', '/api/notifications/read'));
      const after = ok(await A('GET', '/api/changes?since=' + before.seq));
      assert.ok(after.topics.includes('notif'));
      const other = ok(await C('GET', '/api/changes?since=' + before.seq));
      assert.ok(!other.topics.includes('notif'), 'another citizen does not hear about my inbox');
    });

    await step('AI routes answer "unavailable" without an API key; logout ends sessions', async () => {
      assert.equal((await A('POST', '/api/ai/photo', {})).status, 503);
      ok(await A('POST', '/api/auth/logout'));
      assert.equal((await A('GET', '/api/me/bootstrap')).status, 401);
      ok(await OFF('POST', '/api/staff/logout'));
      assert.equal((await OFF('GET', '/api/staff/snapshot')).status, 401);
    });

    await step('a database from the old demo build is kept aside and replaced', async () => {
      const {DatabaseSync} = require('node:sqlite');
      const {openStore} = require('../server/store-sqlite.js');
      const dir = path.join(TMP, 'old'); fs.mkdirSync(dir, {recursive: true});
      const f = path.join(dir, 'kasatrace.db');
      const old = new DatabaseSync(f); old.exec('CREATE TABLE users (id TEXT PRIMARY KEY); INSERT INTO users VALUES (\'U1\');'); old.close();
      const st = openStore({file: f, uploads: path.join(dir, 'up')});
      assert.equal(st.db.prepare('PRAGMA user_version').get().user_version, 2);
      assert.equal(st.db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 0);
      assert.ok(fs.readdirSync(dir).some(n => /^kasatrace\.v0-backup-\d+\.db$/.test(n)));
      st.close();
    });

    console.log(`\n${passed} checks passed`);
  } catch (e) {
    console.error('\nFAILED after ' + passed + ' checks:', e);
    process.exitCode = 1;
  } finally {
    srv.close(); server.store.close();
    setTimeout(() => process.exit(process.exitCode || 0), 100);
  }
})();
