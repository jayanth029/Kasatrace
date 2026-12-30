/* KasaTrace service layer: every business rule in one place.
   The same code runs on the Node server (over SQLite), in the Claude-hosted page
   (over Claude's database) and in a plain browser (over localStorage).
   It talks to storage only through the `store` interface documented in docs/BACKEND.md. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./seed.js'));
  else root.KTService = factory(root.KTSeed);
})(typeof self !== 'undefined' ? self : this, function (SEED) {
'use strict';

const {DAY, HOUR, MIN} = SEED;

class KTError extends Error {
  constructor(code, message, status){ super(message || code); this.code = code; this.status = status || 400; }
}
const fail = (code, message, status) => { throw new KTError(code, message, status); };

const pad = (n, w) => String(n).padStart(w || 4, '0');
const norm = SEED.norm;
const str = (v, max) => String(v == null ? '' : v).slice(0, max || 500).trim();
const oneOf = (v, list, d) => list.includes(v) ? v : d;
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const strList = (a, n, max) => Array.isArray(a) ? a.slice(0, n).map(x => str(x, max)).filter(Boolean) : [];
const rid = t => (t || Date.now()).toString(36) + Math.random().toString(36).slice(2, 8);
const fPhone = p => (p && p.length === 10) ? p.slice(0, 5) + ' ' + p.slice(5) : (p || '');
const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
const okLatLng = (lat, lng) => Number.isFinite(+lat) && Number.isFinite(+lng) && Math.abs(+lat) <= 90 && Math.abs(+lng) <= 180 && !(+lat === 0 && +lng === 0);
const ll = (lat, lng) => okLatLng(lat, lng) ? [Math.round(+lat * 1e6) / 1e6, Math.round(+lng * 1e6) / 1e6] : null;
function timeEN(t){
  try { return new Intl.DateTimeFormat('en-IN', {timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit'}).format(new Date(t)).toUpperCase(); }
  catch (e) { return new Date(t).toISOString().slice(11, 16); }
}

const ACTIVE_PICKUP = ['finding', 'scheduled', 'onway', 'arrived'];
const CB_CATS = ['missed', 'dumping', 'staff', 'billing', 'app', 'other'];
const CLIENT_NOTIFS = ['nt_5_t'];
const GPS_PLACE = 'GPS location';                    // the place of a report sent with "my location now"
const total = a => a.reduce((x, y) => x + y, 0);
const PUBLIC_CATS = ['dumping', 'missed', 'other'];   // reports about a person or staff member never go on the public map
const VEH_STATUS = ['ok', 'broken', 'spare', 'off'];

function createService(store, opts){
  opts = opts || {};
  const now = opts.now || (() => Date.now());
  const emit = opts.emit || (() => {});
  const pins = opts.pins || {hash: async p => 'plain:' + p, check: async (p, h) => h === 'plain:' + p};
  const sent = new Set();

  /* ---------- helpers ---------- */
  async function me(ctx){
    if (!ctx || !ctx.uid) fail('auth', 'Please log in.', 401);
    const u = await store.getUser(ctx.uid);
    if (!u) fail('auth', 'Please log in again.', 401);
    u.prefs = Object.assign({}, SEED.DEFAULT_PREFS, u.prefs || {});
    return u;
  }
  function needStaff(ctx, roles){
    if (!ctx || !ctx.staff) fail('staff_only', 'Staff login needed.', 401);
    if (roles && ctx.role !== 'officer' && !roles.includes(ctx.role)) fail('role', 'Your role cannot do this.', 403);
  }
  const claim = async key => (typeof store.claim === 'function') ? store.claim(key, 8000) : true;
  async function notify(uid, n){
    const doc = {id: 'n' + rid(now()), tk: n.tk, bk: n.bk, v: n.v || {}, at: n.at || now(), kind: n.kind || 'app',
      icon: n.icon || 'bell', read: !!n.read, key: n.key || null};
    await store.addNotif(uid, doc);
    emit('notif', {uid});
    return doc;
  }
  async function notifyMany(users, n){ for (const u of users){ try { await notify(u.id, typeof n === 'function' ? n(u) : n); } catch (e) { /* one inbox out of reach does not stop the rest */ } } }
  const isVerified = u => !!(u && u.verify && u.verify.status === 'verified');
  const homeOf = u => (u && u.home && okLatLng(u.home[0], u.home[1])) ? u.home : null;
  function publicUser(u){
    const v = u.verify || {status: 'none'};
    return {id: u.id, phone: u.phone, name: u.name, address: u.address, street: u.street, ward: u.ward,
      prefs: Object.assign({}, SEED.DEFAULT_PREFS, u.prefs || {}), createdAt: u.createdAt,
      verified: isVerified(u), routeId: isVerified(u) ? (u.routeId || null) : null, home: homeOf(u),
      verify: {status: v.status || 'none', method: v.method || null, by: v.by || null, submittedAt: v.submittedAt || null, reviewedAt: v.reviewedAt || null, reason: v.reason || '',
        next: v.next ? {method: v.next.method || 'map', submittedAt: v.next.submittedAt || null} : null, nextReason: v.nextReason || ''}};
  }
  /** The collection route whose path passes closest to a point: {route, d (metres)} */
  function nearestRoute(routes, p){
    let best = null;
    for (const r of routes || []){
      if (r.active === false || !Array.isArray(r.path) || r.path.length < 2) continue;
      const q = SEED.project(r.path, p); if (!q) continue;
      if (!best || q.d < best.d) best = {route: r, d: q.d};
    }
    return best;
  }
  const waitingCheck = u => !!(u && u.verify && (u.verify.status === 'pending' || (u.verify.status === 'verified' && u.verify.next)));
  async function settings(){ return Object.assign({sim: false, simSince: 0, dryDays: SEED.WARD.dryDays, slot: SEED.WARD.slot}, (await store.getMeta('settings')) || {}); }
  async function rates(){ const r = await store.getMeta('rates'); return Array.isArray(r) && r.length ? r : SEED.RATES; }

  function spotsView(spots, reps, t){
    const d0 = SEED.startOfDay(t);
    return spots.slice().sort((a, b) => a.id.localeCompare(b.id)).map(s => {
      const r = reps.filter(x => x.spotId === s.id).sort((a, b) => a.at - b.at);
      const r7 = [0, 1, 2, 3, 4, 5, 6].map(i => r.filter(x => x.at >= d0 - (6 - i) * DAY && x.at < d0 - (5 - i) * DAY).length);
      return Object.assign({}, s, {r7, rep: r.slice(-10).map(x => x.text)});
    });
  }
  /** Where a report goes on the public map, and what its place is called there; null: not on the map. One sent from "my home" goes on the
      collection route near it, rounded to 100 m, under the street name the route lists: never at the home, and never an address someone typed. */
  function publicPlace(c, routes){
    const fromHome = !c.spotId && c.place !== GPS_PLACE && (c.lat != null || c.place === 'Home' || norm(c.place) === norm(c.street));
    const as = (lat, lng, x, y) => ({place: c.place || '', lat, lng, x, y});
    if (!fromHome && c.lat != null) return as(c.lat, c.lng, c.x, c.y);
    const on = SEED.listedStreet(fromHome ? c.street : c.place, routes); let q = null;
    if (c.lat != null){
      const home = [c.lat, c.lng], near = nearestRoute(routes, home);
      if (near) q = SEED.onRoute(near.route, (Math.floor(SEED.project(near.route.path, home).s / 100) + 0.5) * 100);
    } else if (on){   // only the street is known: somewhere along it
      const m = SEED.streetOnRoute(on.name, routes);
      q = SEED.onRoute({path: m.path, pathXY: m.xy}, (0.15 + 0.7 * (SEED.hash(c.id) % 100) / 100) * SEED.pathLen(m.path));
    } else if (!fromHome) return as(null, null, c.x, c.y);   // a landmark: the drawn map knows roughly where it is
    if (!q) return null;
    return Object.assign(as(q.p[0], q.p[1], q.xy ? q.xy[0] : null, q.xy ? q.xy[1] : null), fromHome ? {place: on ? on.name : ''} : {});
  }
  function mapReportsView(list, routes, ms){
    const marked = c => c.filedBy === 'system' && ms.streets.some(m => m.path && m.id === ms.idOf.get(norm(c.street)));   // the team's alert for a street that is marked itself needs no pin
    return list.filter(c => !c.demo && PUBLIC_CATS.includes(c.cat) && !marked(c)).map(c => {
      const at = publicPlace(c, routes);
      return at && (at.x != null || at.lat != null) ? Object.assign({id: c.id, cat: c.cat, placeKey: c.placeKey || '', step: c.step, at: c.filedAt, spotId: c.spotId || null, summary: (c.ai && c.ai.summary) || ''}, at) : null;
    }).filter(Boolean);
  }
  /** The streets where the pickup was missed in the last 7 days, for every map: {streets: [{id, street, r7 (reports a day), step, open, alertedAt, path, xy}],
      idOf: Map(streetKey -> id)}. open: missed today, or the team has not finished yet. It never says who reported. role: the staff member asking, if any.
      A street name that no route lists was typed by a citizen and may hold their address, so only officers and call-centre agents see it, and its id does not come from it. */
  async function missedStreets(t, routes, complaints, role){
    const typedToo = role === 'officer' || role === 'agent', idOf = new Map();
    const d0 = SEED.startOfDay(t), days = [6, 5, 4, 3, 2, 1, 0].map(i => SEED.dayKey(d0 - i * DAY + DAY / 2)), today = days[6], by = new Map();
    let list, alerts;
    try { [list, alerts] = await Promise.all([store.listMissed({since: days[0]}), store.listAlerts({since: days[0]})]); }
    catch (e) { return {streets: [], idOf}; }   // the maps still work without this layer
    const keys = [...new Set(list.map(m => m.streetKey))];
    const homes = await Promise.all(keys.map(k => store.listUsers({streetKey: k}).then(us => us.filter(isVerified).map(homeOf).filter(Boolean)).catch(() => [])));   // without them, the street's share of its route will do
    keys.forEach((key, n) => {
      const reps = list.filter(m => m.streetKey === key), typed = reps[0].street, on = SEED.listedStreet(typed, routes), id = 'm' + SEED.hash(on ? norm(on.name) : reps[0].id).toString(36);
      let g = by.get(id);
      if (!g){
        const at = SEED.streetOnRoute(typed, routes, homes[n]);
        if (!at && !typedToo) return;
        g = {id, street: (at && at.name) || (typedToo ? typed : ''), r7: days.map(() => 0), step: 0, open: false, alertedAt: 0, path: at ? at.path : null, xy: at ? at.xy : null, last: null};
        if (role) g.routeId = at ? at.routeId : null;
        by.set(id, g);
      }
      idOf.set(key, id);
      reps.forEach(m => { const i = days.indexOf(m.day); if (i >= 0) g.r7[i]++; });
      alerts.filter(a => a.streetKey === key).forEach(a => { if (!g.last || a.at > g.last.at) g.last = a; });
    });
    const streets = [...by.values()].map(g => {
      const a = g.last, c = a && complaints.find(x => x.id === a.complaintId);
      let step = a ? (c ? c.step : a.day === today ? 1 : 3) : 0;
      if (step === 3 && g.r7[6] && a.day !== today) step = 0;   // missed again since
      delete g.last;
      if (role && role !== 'driver') g.complaintId = a ? a.complaintId : null;
      return Object.assign(g, {step, alertedAt: step ? a.at : 0, open: step === 1 || step === 2 || (!step && g.r7[6] > 0)});
    }).sort((a, b) => b.open - a.open || b.r7[6] - a.r7[6] || total(b.r7) - total(a.r7) || a.street.localeCompare(b.street));
    return {streets, idOf};
  }
  const missedView = (list, alert, uid) => ({count: list.length, mine: list.some(e => e.uid === uid && !e.sim), alertedAt: alert ? alert.at : 0});
  function currentPickup(list, t){
    const p = list.filter(x => x.status !== 'cancelled').sort((a, b) => b.createdAt - a.createdAt)[0];
    if (!p) return null;
    if (p.status === 'done' && (p.doneAt || 0) < t - 2 * HOUR) return null;
    return p;
  }
  function drawnXY(lat, lng){ const [x, y] = SEED.toXY(lat, lng); return {x: Math.round(Math.max(4, Math.min(356, x)) * 10) / 10, y: Math.round(Math.max(4, Math.min(456, y)) * 10) / 10}; }

  /* ---------- where the trucks are ---------- */
  function simPos(r, s, t, phaseShift){
    if (!r || !Array.isArray(r.path) || r.path.length < 2) return null;
    const len = SEED.pathLen(r.path); if (!len) return null;
    const lap = r.simLapMs || SEED.SIM_LAP_MS;
    const off = (SEED.hash(r.id) % lap) + (phaseShift || 0);
    const at = ((t - (s.simSince || t) + off) % lap + lap) % lap;
    const d = at / lap * len;
    const p = SEED.pointAt(r.path, d), q = SEED.pointAt(r.path, d + 6);
    return {lat: p[0], lng: p[1], heading: SEED.heading(p, q), speed: len / (lap / 1000) * 3.6, at: t, source: 'sim', along: d};
  }
  function pickupSimPos(pk, t){
    const home = pk.home; if (!home) return null;
    const f = pk.status === 'arrived' || pk.status === 'done' ? 1 : Math.max(0, Math.min(1, (t - (pk.onwayAt || t)) / SEED.PICKUP_TRAVEL_MS));
    const a = SEED.DEPOT;
    return {lat: a[0] + (home[0] - a[0]) * f, lng: a[1] + (home[1] - a[1]) * f, heading: SEED.heading(a, home), speed: 18, at: t, source: 'sim'};
  }
  /** The live position of one vehicle: its driver's GPS, else the presentation simulation, else where it was last seen. */
  function livePos(v, routes, s, pickups, t){
    const g = v.pos;
    if (g && t - g.at < SEED.GPS_FRESH_MS) return Object.assign({}, g, {source: 'gps'});
    if (s.sim){
      if (v.status === 'broken') return v.brokenPos ? Object.assign({}, v.brokenPos, {source: 'sim', at: t}) : null;
      const pk = pickups.find(p => p.vehicleNo === v.vehicleNo && ['onway', 'arrived'].includes(p.status));
      if (pk){ const p = pickupSimPos(pk, t); if (p) return p; }
      const r = routes.find(x => x.vehicleNo === v.vehicleNo);
      if (r){ const p = simPos(r, s, t, v.phaseShift || 0); if (p) return p; }
    }
    if (g) return Object.assign({}, g, {source: 'last'});
    return null;
  }
  function etaFor(r, pos, home){
    if (!pos || !home) return null;
    const p = [pos.lat, pos.lng], away = SEED.dist(p, home);
    const mPerMin = SEED.AVG_KMH * 1000 / 60;
    if (r && Array.isArray(r.path) && r.path.length >= 2){
      const a = SEED.project(r.path, p), b = SEED.project(r.path, home);
      if (a && b){
        const ahead = a.s <= b.s + 20;
        return {min: ahead ? Math.max(0, (b.s - a.s) / mPerMin) : null, ahead, near: away < 150, metres: Math.round(away)};
      }
    }
    return {min: away / mPerMin, ahead: true, near: away < 150, metres: Math.round(away)};
  }
  async function fleetState(t){
    const [vehicles, routes, s, pickups, runs] = await Promise.all([store.listVehicles(), store.listRoutes(), settings(), store.listPickups({active: true}), store.listRuns(SEED.dayKey(t))]);
    return {vehicles, routes, s, pickups, runs, t};
  }
  function runState(run, s){
    if (run && !run.endedAt) return 'running';
    if (s.sim) return 'running';
    if (run && run.endedAt) return 'done';
    return 'not_started';
  }

  /* ---------- seeding: places, routes, fleet, the first officer ---------- */
  async function seedShared(scope){
    const t = now();
    await store.clearShared(scope || 'map');
    for (const s of SEED.SPOTS) await store.saveSpot(SEED.spotDoc(s, t));
    await store.setMeta('seeded', {at: t, v: 2});
    emit('spots', {}); emit('map', {});
  }
  async function ensureSeeded(){
    const seeded = await store.getMeta('seeded');
    if (!seeded || (seeded.v || 1) < 2) await seedShared('map');   // a store from the old demo build gets the real places again, without its sample reports
    try {
      if (!(await store.listVehicles()).length) for (const v of SEED.VEHICLES) await store.saveVehicle(Object.assign({updatedAt: now()}, v));
      if (!(await store.listRoutes()).length) for (const r of SEED.ROUTES) await store.saveRouteDef(Object.assign({active: true, updatedAt: now()}, r));
    } catch (e) { console.warn('KasaTrace: the fleet could not be set up from here', e && e.message); }
    try {
      if (!(await store.listStaff()).length) for (const s of SEED.STAFF){
        await store.saveStaff({id: s.id, name: s.name, role: s.role, phone: s.phone || '', vehicleNo: null, active: true, pinHash: await pins.hash(s.pin), createdAt: now()});
      }
    } catch (e) { /* only the page owner may write staff accounts on the Claude-hosted page */ }
  }

  /* ---------- citizen: account ---------- */
  async function signIn(input){
    const phone = String((input && input.phone) || '').replace(/\D/g, '').slice(-10);
    if (phone.length !== 10) fail('phone', 'Enter a 10-digit mobile number.');
    let u = input.uid ? await store.getUser(input.uid) : await store.findUserByPhone(phone);
    let isNew = false;
    if (!u){
      const id = input.uid || ('U' + pad(await store.nextId('user'), 5));
      u = {id, phone, name: '', address: '', street: '', streetKey: '', ward: SEED.WARD.id, prefs: Object.assign({}, SEED.DEFAULT_PREFS),
        createdAt: now(), verify: {status: 'none'}, routeId: null, home: null};
      await store.saveUser(u);
      isNew = true;
    } else if (u.phone !== phone){ u.phone = phone; await store.saveUser(u); }
    return {user: publicUser(u), isNew};
  }
  async function saveProfile(ctx, p){
    const u = await me(ctx);
    if (p.name != null) u.name = str(p.name, 60);
    if (p.address != null) u.address = str(p.address, 300);
    // the street groups "auto didn't come" reports; citizens keep it up to date themselves
    if (p.street != null){ u.street = str(p.street, 60); u.streetKey = norm(u.street); }
    await store.saveUser(u);
    return publicUser(u);
  }
  async function savePrefs(ctx, p){
    const u = await me(ctx);
    u.prefs = {two: !!p.two, start: !!p.start, five: !!p.five, via: oneOf(p.via, ['app', 'sms', 'call'], 'app')};
    await store.saveUser(u);
    return u.prefs;
  }
  /** A citizen confirms their home by its location: no ID. The phone's current location, accurate to
      GPS_VERIFY_ACC_M and close to a collection route, confirms the home at once and picks its route.
      A pin placed by hand (or a fix far from every route) waits for the ward office. A citizen whose home is
      already confirmed keeps it, and their truck, until the office has checked a new hand-placed pin. */
  async function submitVerification(ctx, input){
    const u = await me(ctx), t = now();
    input = input || {};
    const p = ll(input.lat, input.lng);
    if (!p) fail('home_pin', 'Share your location, or tap your home on the map.');
    if (SEED.dist(SEED.WARD.center, p) > SEED.WARD.radiusM) fail('outside', 'This place is outside Ideal Homes Township. KasaTrace covers only this ward for now.');
    const acc = input.acc == null || input.acc === '' ? null : num(input.acc, 0, 100000, null);
    const gps = input.method === 'gps' && acc != null && acc <= SEED.GPS_VERIFY_ACC_M;
    const method = gps ? 'gps' : 'map';
    if (input.address != null && str(input.address, 300)) u.address = str(input.address, 300);
    if (input.street != null && str(input.street, 60)){ u.street = str(input.street, 60); u.streetKey = norm(u.street); }
    const match = nearestRoute(await store.listRoutes(), p);
    if (gps && match && match.d <= SEED.ROUTE_MATCH_M){
      u.home = p; u.routeId = match.route.id;
      u.verify = {status: 'verified', method, acc: Math.round(acc), by: 'gps', submittedAt: t, proposed: p, reviewedAt: t, reviewedBy: null, reason: ''};
      await store.saveUser(u);
      emit('verify', {uid: u.id}); emit('me', {uid: u.id});
      return Object.assign(publicUser(u), {routeName: match.route.name});
    }
    const ask = {method, acc: acc == null ? null : Math.round(acc), proposed: p, submittedAt: t, near: match ? {routeId: match.route.id, m: Math.round(match.d)} : null};
    if (isVerified(u)) u.verify = Object.assign({}, u.verify, {next: ask, nextReason: ''});
    else u.verify = Object.assign({status: 'pending', by: null, reviewedAt: null, reviewedBy: null, reason: ''}, ask);
    await store.saveUser(u);
    emit('verify', {uid: u.id});
    return publicUser(u);
  }
  async function bootstrap(ctx){
    const u = await me(ctx), t = now(), day = SEED.dayKey(t), sk = norm(u.street);
    const [mine, ev, notifs, sales, pickups, spots, reps, missed, alert, recent, s, routes, rc] = await Promise.all([
      store.listComplaints({uid: u.id}), store.listEvidence(u.id), store.listNotifs(u.id, 30), store.listSales({uid: u.id}),
      store.listPickups({uid: u.id}), store.listSpots(), store.listSpotReports({since: SEED.startOfDay(t) - 6 * DAY}),
      store.listMissed({day, streetKey: sk}), store.getAlert(day, sk), store.listComplaints({since: t - 7 * DAY}), settings(), store.listRoutes(), rates()]);
    const who = {}; ev.forEach(e => { who[e.cid] = e.whoId || ''; });
    const r = isVerified(u) && u.routeId ? routes.find(x => x.id === u.routeId) : null;
    const ms = await missedStreets(t, routes, recent);
    return {
      user: publicUser(u),
      complaints: mine.map(c => Object.assign({}, c, {whoId: who[c.id] || ''})),
      notifs, sales, pickup: currentPickup(pickups, t),
      spots: spotsView(spots, reps, t), mapReports: mapReportsView(recent, routes, ms), missedStreets: ms.streets,
      missed: Object.assign(missedView(missed, alert, u.id), {street: ms.idOf.get(sk) || ''}),
      route: r ? {id: r.id, name: r.name, streets: r.streets || [], color: r.color || '', path: r.path || [], pathXY: r.pathXY || []} : null,
      streets: Array.from(new Set([].concat(...routes.map(x => x.streets || [])))).sort(),
      sched: {dryDays: s.dryDays, slot: s.slot}, rates: rc, ward: {center: SEED.WARD.center, zoom: SEED.WARD.zoom},
      serverNow: t
    };
  }
  /** Where this citizen's area truck (and pickup vehicle) is right now. Verified citizens only see their own area's truck. */
  async function myTracking(ctx){
    const u = await me(ctx), t = now();
    const F = await fleetState(t);
    const out = {at: t, verified: isVerified(u), status: (u.verify && u.verify.status) || 'none', home: homeOf(u), route: null, vehicle: null, state: 'none', eta: null, pickup: null};
    if (out.verified && u.routeId){
      const r = F.routes.find(x => x.id === u.routeId);
      if (r){
        const v = F.vehicles.find(x => x.vehicleNo === r.vehicleNo);
        const run = F.runs.find(x => x.routeId === r.id);
        const pos = v ? livePos(v, F.routes, F.s, F.pickups, t) : null;
        out.route = {id: r.id, name: r.name, color: r.color || '', path: r.path || [], pathXY: r.pathXY || []};
        out.vehicle = v ? {vehicleNo: v.vehicleNo, kind: v.kind, driverName: v.driverName || '', status: v.status, pos,
          replacedFrom: run && run.replacedFrom ? run.replacedFrom : null} : null;
        out.state = v && v.status === 'broken' ? 'broken' : runState(run, F.s);
        out.eta = out.state === 'running' && pos && pos.source !== 'last' ? etaFor(r, pos, out.home) : null;
      }
    }
    const pk = (await store.listPickups({uid: u.id, active: true}))[0];
    if (pk && ['onway', 'arrived'].includes(pk.status)){
      const v = F.vehicles.find(x => x.vehicleNo === pk.vehicleNo);
      let pos = v && v.pos && t - v.pos.at < SEED.GPS_FRESH_MS ? Object.assign({}, v.pos, {source: 'gps'}) : null;
      if (!pos) pos = pickupSimPos(pk, t);
      out.pickup = {id: pk.id, status: pk.status, home: pk.home || null, pos, vehicleNo: pk.vehicleNo || null};
    }
    return out;
  }
  /** The public map, for anyone: places, report counts, anonymous reports and streets where the pickup was missed. */
  async function publicMap(){
    const t = now();
    const [spots, reps, recent, routes] = await Promise.all([store.listSpots(), store.listSpotReports({since: SEED.startOfDay(t) - 6 * DAY}), store.listComplaints({since: t - 7 * DAY}), store.listRoutes()]);
    const ms = await missedStreets(t, routes, recent);
    return {spots: spotsView(spots, reps, t), mapReports: mapReportsView(recent, routes, ms), missedStreets: ms.streets, ward: {center: SEED.WARD.center, zoom: SEED.WARD.zoom}};
  }

  /* ---------- citizen: complaints ---------- */
  async function addSpotReport(spotId, at, text, complaintId, source){
    await store.addSpotReport({id: 'sr' + rid(at), spotId, at, text: str(text, 200), source: source || (complaintId ? 'citizen' : 'staff'), complaintId: complaintId || null});
    const s = await store.getSpot(spotId);
    if (s && s.k === 'r' && source !== 'staff'){
      const since = Math.max(now() - 7 * DAY, s.cleanedAt || 0);
      const n = (await store.listSpotReports({since, spotId})).filter(x => x.source !== 'staff').length;
      if (n >= SEED.RED_TO_YELLOW_AT){ s.k = 'y'; s.updatedAt = now(); try { await store.saveSpot(s); } catch (e) { /* staff can still change it */ } }
    }
    emit('spots', {});
  }
  async function fileFor(u, input, by){
    const t = now();
    const cat = oneOf(input.cat, SEED.CATS, null);
    if (!cat) fail('cat', 'Choose what the problem is.');
    const photo = input.photo || null;
    const proof = input.proof === 'video' ? 'video' : (photo || input.proof === 'photo') ? 'photo' : null;
    if (cat === 'person' && !proof && !by) fail('proof', 'A photo or video is needed for this report.');
    const mode = oneOf(input.placeMode, ['home', 'gps', 'other'], 'home');
    let place = mode === 'other' ? str(input.place, 160) : mode === 'gps' ? str(input.place, 160) || GPS_PLACE : (u.street || str(input.place, 160) || 'Home');
    if (!place) fail('place', 'Tell us where it is.');
    const who = SEED.WHO[cat] ? oneOf(input.who, SEED.WHO[cat], SEED.WHO[cat][0]) : '';
    const whoId = who && who !== 'unknown' ? str(input.whoId, 80) : '';
    const ai = input.ai && typeof input.ai === 'object' && input.ai.summary ? {summary: str(input.ai.summary, 300),
      types: strList(input.ai.types, 3, 40), severity: oneOf(input.ai.severity, ['low', 'medium', 'high'], 'medium')} : null;
    const spots = await store.listSpots();
    let spot = input.spotId ? spots.find(s => s.id === str(input.spotId, 20)) : null;
    if (!spot && mode === 'other') spot = spots.find(s => s.id === SEED.matchSpot(place, spots)) || null;
    let pos = spot && okLatLng(spot.lat, spot.lng) ? [spot.lat, spot.lng] : ll(input.lat, input.lng);
    if (!pos && mode === 'home') pos = homeOf(u);
    const id = SEED.complaintId(t, await store.nextId('complaint'));
    const xy = pos ? drawnXY(pos[0], pos[1]) : SEED.mapPos(id, spot, mode === 'other' ? place : '', u.street);
    const c = {id, uid: u.id, cat, placeKey: '', place, street: u.street, spotId: spot ? spot.id : null, details: str(input.details, 1000), who, proof, ai,
      step: 0, events: [{step: 0, at: t, by: by ? 'staff' : 'citizen', note: by ? 'Filed by phone (' + by + ')' : ''}], filedAt: t, updatedAt: t, resolvedAt: null, demo: false,
      lat: pos ? pos[0] : null, lng: pos ? pos[1] : null, x: xy ? Math.round(xy.x * 10) / 10 : null, y: xy ? Math.round(xy.y * 10) / 10 : null,
      assignee: null, assigneeName: '', filedBy: by ? 'agent' : 'citizen'};
    await store.saveComplaint(c);
    if (whoId || proof){
      const photoId = photo ? await store.putPhoto(photo, {kind: 'proof', uid: u.id, ref: id}) : null;
      await store.saveEvidence({cid: id, uid: u.id, who, whoId, photoId, video: proof === 'video', at: t});
    }
    if (spot) await addSpotReport(spot.id, t, timeEN(t) + ': ' + SEED.CAT_EN[cat] + (c.details ? ' - ' + c.details.slice(0, 90) : ai ? ' - ' + ai.summary.slice(0, 90) : ''), id);
    emit('complaint', {uid: u.id}); emit('map', {});
    return Object.assign({}, c, {whoId});
  }
  async function fileComplaint(ctx, input){ return fileFor(await me(ctx), input, null); }
  async function reportMissed(ctx){
    const u = await me(ctx), t = now(), day = SEED.dayKey(t), sk = norm(u.street);
    if (!sk) fail('street', 'Add your street in Settings first.');
    let list = await store.listMissed({day, streetKey: sk});
    if (!list.some(e => e.uid === u.id && !e.sim)){
      await store.addMissed({id: 'm' + rid(t), day, street: u.street, streetKey: sk, uid: u.id, at: t, sim: false});
      list = await store.listMissed({day, streetKey: sk});
    }
    let alert = await store.getAlert(day, sk);
    if (list.length >= SEED.MISSED_ALERT_AT && !alert && await claim('alert:' + day + ':' + sk)){
      alert = await store.getAlert(day, sk);
      if (!alert){
        const id = SEED.complaintId(t, await store.nextId('complaint'));
        const pos = homeOf(u), xy = pos ? drawnXY(pos[0], pos[1]) : SEED.mapPos(id, null, '', u.street);
        await store.saveComplaint({id, uid: u.id, cat: 'missed', placeKey: '', place: u.street, street: u.street, spotId: null,
          details: list.length + ' homes reported that the garbage auto did not come.', detailsKey: 'missed_auto_detail', detailsV: {n: SEED.MISSED_ALERT_AT},
          who: '', proof: null, ai: null, step: 1,
          events: [{step: 0, at: t, by: 'citizen'}, {step: 1, at: t, by: 'system', note: 'Collection team alerted automatically'}],
          filedAt: t, updatedAt: t, resolvedAt: null, demo: false, lat: pos ? pos[0] : null, lng: pos ? pos[1] : null,
          x: xy ? xy.x : null, y: xy ? xy.y : null, assignee: null, assigneeName: '', filedBy: 'system'});
        alert = {id: day + '|' + sk, day, street: u.street, streetKey: sk, at: t, complaintId: id};
        await store.saveAlert(alert);
        const homes = await store.listUsers({streetKey: sk});
        if (!homes.some(x => x.id === u.id)) homes.push(u);
        const onMap = SEED.streetOnRoute(u.street, await store.listRoutes(), homes.filter(isVerified).map(homeOf).filter(Boolean));
        await notifyMany(homes, x => ({tk: 'nt_alert_t', bk: onMap ? 'nt_alert_b' : 'nt_alert_b2', v: {street: x.street}, icon: 'alert'}));
        emit('complaint', {uid: u.id}); emit('map', {}); emit('staff', {});
      }
    }
    emit('missed', {streetKey: sk});
    return missedView(list, alert, u.id);
  }

  /* ---------- notifications ---------- */
  async function addNotif(ctx, n){
    const u = await me(ctx);
    if (!CLIENT_NOTIFS.includes(n.tk)) fail('notif', 'Unknown notification.');
    return notify(u.id, {tk: n.tk, bk: n.tk.replace(/_t$/, '_b'), v: {street: u.street || '-'}, icon: 'truck', kind: oneOf(n.kind, ['app', 'sms', 'call'], 'app')});
  }
  async function markNotifsRead(ctx){ const u = await me(ctx); await store.markNotifsRead(u.id); emit('notif', {uid: u.id}); return true; }

  /* ---------- pickups ---------- */
  async function pickVehicle(kind, exceptBusy){
    const [vs, active, routes] = await Promise.all([store.listVehicles(), store.listPickups({active: true}), store.listRoutes()]);
    const busy = new Set(active.filter(p => p.vehicleNo && ['onway', 'arrived'].includes(p.status)).map(p => p.vehicleNo));
    const onRoute = new Set(routes.map(r => r.vehicleNo).filter(Boolean));
    const ok = v => v.pickups && v.status !== 'broken' && v.status !== 'off' && (!exceptBusy || !busy.has(v.vehicleNo));
    // a vehicle that is covering a collection route is the last choice for a home pickup
    return vs.find(v => ok(v) && !onRoute.has(v.vehicleNo) && v.kind === kind) || vs.find(v => ok(v) && !onRoute.has(v.vehicleNo))
      || vs.find(v => ok(v) && v.kind === kind) || vs.find(v => ok(v)) || null;
  }
  async function driverFor(vehicleNo){
    if (!vehicleNo) return null;
    return (await store.listStaff()).find(s => s.active && s.role === 'driver' && s.vehicleNo === vehicleNo) || null;
  }
  async function dispatch(p, by, vehicleNo){
    const v = vehicleNo ? await store.getVehicle(vehicleNo) : await pickVehicle(p.veh, true);
    if (!v) return false;
    const d = await driverFor(v.vehicleNo);
    p.status = 'onway'; p.onwayAt = now(); p.assignedBy = by; p.vehicleNo = v.vehicleNo; p.driverId = d ? d.id : null;
    p.driver = {name: d ? d.name : (v.driverName || ''), phone: d ? (d.phone || '') : (v.driverPhone || ''), vehicleNo: v.vehicleNo, kind: v.kind};
    await store.savePickup(p);
    await notify(p.uid, {tk: 'nt_bk_t', bk: p.driver.name ? 'nt_bk_b2x' : 'nt_bk_b2v', v: {name: p.driver.name, veh: v.vehicleNo}, icon: 'truck'});
    emit('pickup', {uid: p.uid}); emit('fleet', {});
    return true;
  }
  async function arrive(p){
    p.status = 'arrived'; p.arrivedAt = now();
    await store.savePickup(p);
    await notify(p.uid, {tk: 'nt_bk_arr_t', bk: 'nt_bk_arr_b', v: {otp: p.otp}, icon: 'truck'});
    emit('pickup', {uid: p.uid});
  }
  async function tickPickups(scope){
    const t = now(); let ch = false;
    const s = await settings();
    const list = await store.listPickups(scope && scope.uid ? {uid: scope.uid, active: true} : {active: true});
    for (const x of list){
      let due = false;
      if (x.status === 'finding' && t - x.createdAt >= SEED.PICKUP_DISPATCH_MS) due = true;
      if (x.status === 'onway' && x.onwayAt){
        const v = x.vehicleNo ? await store.getVehicle(x.vehicleNo) : null;
        const gps = v && v.pos && t - v.pos.at < SEED.GPS_FRESH_MS;
        if (gps && x.home && SEED.dist([v.pos.lat, v.pos.lng], x.home) < 60) due = true;                           // the driver is at the door
        else if (!gps && (s.sim || !x.driverId) && t - x.onwayAt >= SEED.PICKUP_TRAVEL_MS) due = true;             // simulated, or no driver to tap "arrived"
      }
      if (!due || !(await claim('pickup:' + x.id + ':' + x.status))) continue;
      const p = await store.getPickup(x.id);
      if (!p || p.status !== x.status) continue;
      if (p.status === 'finding'){ if (await dispatch(p, 'system')) ch = true; }
      else { await arrive(p); ch = true; }
    }
    return ch;
  }
  async function bookPickup(ctx, input){
    const u = await me(ctx), t = now();
    const type = oneOf(input.type, SEED.WASTE_TYPES, null);
    if (!type) fail('type', 'Choose wet or dry waste first.');
    const e = input.est || {};
    const kg = Math.round(num(e.kg, 0, 2000, 0));
    if (!kg) fail('est', 'Add a photo or choose a size first.');
    const est = {kg, min: Math.round(num(e.min, 1, kg, kg)), max: Math.round(num(e.max, kg, 4000, kg)), items: strList(e.items, 5, 60),
      note: str(e.note, 240), src: oneOf(e.src, ['ai', 'size'], 'size'), size: oneOf(e.size, ['s', 'm', 'l'], null)};
    const when = oneOf(input.when, SEED.WHEN, 'now');
    const id = 'PU-' + pad(await store.nextId('pickup'));
    const photoId = input.photo ? await store.putPhoto(input.photo, {kind: 'pickup', uid: u.id, ref: id}) : null;
    const home = ll(input.lat, input.lng) || homeOf(u);
    const p = {id, uid: u.id, name: u.name, phone: u.phone, type, aiType: oneOf(input.aiType, SEED.WASTE_TYPES, null), est,
      veh: oneOf(input.veh, ['auto', 'truck'], 'auto'), aiVeh: oneOf(input.aiVeh, ['auto', 'truck'], null), when,
      addr: str(input.addr, 300) || u.address, price: SEED.priceFor(kg), otp: String(1000 + Math.floor(Math.random() * 9000)),
      status: when === 'now' ? 'finding' : 'scheduled', createdAt: t, onwayAt: null, arrivedAt: null, doneAt: null, driver: null,
      vehicleNo: null, driverId: null, home, finalKg: null, finalPrice: null, photoId};
    await store.savePickup(p);
    if (when !== 'now') await notify(u.id, {tk: 'nt_bk_t2', bk: 'nt_bk_b2', v: {slot: '@when_' + when}, icon: 'truck'});
    emit('pickup', {uid: u.id}); emit('staff', {});
    return p;
  }
  async function myPickup(ctx, id){
    const u = await me(ctx), p = await store.getPickup(str(id, 20));
    if (!p || p.uid !== u.id) fail('not_found', 'Booking not found.', 404);
    return p;
  }
  async function cancelPickup(ctx, input){
    const p = await myPickup(ctx, input.id);
    if (!ACTIVE_PICKUP.includes(p.status)) fail('state', 'This booking can no longer be cancelled.');
    p.status = 'cancelled'; p.cancelledAt = now();
    await store.savePickup(p); emit('pickup', {uid: p.uid}); emit('staff', {});
    return p;
  }
  async function handoverPickup(ctx, input){
    const p = await myPickup(ctx, input.id);
    if (p.status !== 'arrived' && p.status !== 'onway') fail('state', 'The vehicle has not arrived yet.');
    p.status = 'done'; p.doneAt = now();   // the driver's weighed kg sets the final price
    await store.savePickup(p);
    await notify(p.uid, {tk: 'nt_bk_done_t', bk: 'nt_bk_done_b', v: {kg: p.finalKg != null ? p.finalKg : p.est.kg}, icon: 'check'});
    emit('pickup', {uid: p.uid}); emit('staff', {});
    return p;
  }

  /* ---------- recyclables ---------- */
  async function bookSale(ctx, input){
    const u = await me(ctx), t = now();
    const q = {}; let kg = 0, amt = 0;
    (await rates()).forEach(r => { const v = Math.round(num(input.q && input.q[r.k], 0, 200, 0)); q[r.k] = v; kg += v; amt += v * r.rate; });
    if (!kg) fail('empty', 'Add at least 1 kg.');
    const slot = num(input.slot, t, t + 8 * DAY, 0);
    if (!slot) fail('slot', 'Choose a pickup day.');
    const s = {id: 'SL-' + pad(await store.nextId('sale')), uid: u.id, name: u.name, phone: u.phone, addr: u.address, q, kg, amt, slot,
      status: 'booked', createdAt: t, collectedAt: null, paidAt: null, finalKg: null, finalAmt: null};
    await store.saveSale(s);
    await notify(u.id, {tk: 'nt_sell_t', bk: 'nt_sell_b', v: {date: '@d:' + slot}, icon: 'recycle'});
    emit('sale', {uid: u.id}); emit('staff', {});
    return s;
  }

  /* ---------- call-backs ---------- */
  async function requestCallback(ctx, input){
    const u = await me(ctx), t = now();
    const text = str(input.text, 1500);
    if (text.length < 5) fail('short', 'Please write a little more.');
    const a = input.ai && typeof input.ai === 'object' ? input.ai : null;
    const id = 'KT-CB-' + pad(await store.nextId('callback'));
    const c = {id, uid: u.id, name: u.name, phone: u.phone, street: u.street, text,
      cat: a ? oneOf(a.cat, CB_CATS, 'other') : 'other', urgency: a ? oneOf(a.urgency, ['low', 'medium', 'high'], 'medium') : 'medium',
      dept: a ? str(a.dept, 120) : '', summary: a ? str(a.summary, 400) : '', advice: a ? str(a.advice, 300) : '', ai: !!a,
      status: 'open', createdAt: t, closedAt: null};
    await store.saveCallback(c);
    await notify(u.id, {tk: 'nt_cb_t', bk: 'nt_cb_b', v: {id, phone: fPhone(u.phone)}, icon: 'phone'});
    emit('callback', {uid: u.id}); emit('staff', {});
    return c;
  }

  /* ---------- collection runs and route alerts ---------- */
  async function routeCitizens(routeId){ return (await store.listUsers({routeId})).filter(isVerified); }
  async function startRun(routeId, vehicleNo, driverId, source){
    const t = now(), day = SEED.dayKey(t);
    const run = {day, routeId, vehicleNo, driverId: driverId || null, startedAt: t, endedAt: null, source, replacedFrom: null};
    await store.saveRun(run);
    emit('fleet', {}); emit('route', {});
    return run;
  }
  async function tickRoutes(scope){
    const t = now(), F = await fleetState(t);
    let ch = false;
    const active = F.routes.filter(r => { const run = F.runs.find(x => x.routeId === r.id); return runState(run, F.s) === 'running'; });
    for (const r of active){
      const v = F.vehicles.find(x => x.vehicleNo === r.vehicleNo);
      if (!v || v.status === 'broken') continue;
      const pos = livePos(v, F.routes, F.s, F.pickups, t);
      const users = scope && scope.uid ? [await store.getUser(scope.uid)].filter(u => u && isVerified(u) && u.routeId === r.id) : await routeCitizens(r.id);
      for (const u of users){
        const prefs = Object.assign({}, SEED.DEFAULT_PREFS, u.prefs || {});
        const day = SEED.dayKey(t);
        const k1 = 'run:' + day + ':' + r.id + ':start:' + u.id, k5 = 'run:' + day + ':' + r.id + ':five:' + u.id;
        if (prefs.start && !sent.has(k1)){
          sent.add(k1);
          if (!(await store.hasNotifKey(u.id, k1))){ await notify(u.id, {tk: 'nt_start_t', bk: 'nt_start_b2', v: {street: u.street, veh: r.vehicleNo}, icon: 'truck', key: k1}); ch = true; }
        }
        const eta = pos && pos.source !== 'last' ? etaFor(r, pos, homeOf(u)) : null;
        if (prefs.five && eta && eta.ahead && eta.min != null && eta.min <= 5 && !sent.has(k5)){
          sent.add(k5);
          if (!(await store.hasNotifKey(u.id, k5))){ await notify(u.id, {tk: 'nt_5_t', bk: 'nt_5_b', v: {street: u.street}, icon: 'truck', kind: prefs.via, key: k5}); ch = true; }
        }
      }
    }
    return ch;
  }
  async function tick(scope){
    const a = await tickPickups(scope || {});
    const b = await tickRoutes(scope || {});
    return a || b;
  }

  /* ---------- staff: sign-in ---------- */
  async function staffSignIn(input){
    const s = await store.getStaff(str(input.id, 40).toLowerCase());
    if (!s || !s.active || !(await pins.check(String(input.pin || ''), s.pinHash))) fail('login', 'Wrong staff ID or PIN.', 401);
    s.lastLoginAt = now(); await store.saveStaff(s);
    return staffPublic(s);
  }
  const staffPublic = s => ({id: s.id, name: s.name, role: s.role, phone: s.phone || '', vehicleNo: s.vehicleNo || null, active: !!s.active, lastLoginAt: s.lastLoginAt || null});
  async function staffMe(ctx){ needStaff(ctx); const s = await store.getStaff(ctx.staffId); if (!s || !s.active) fail('staff_only', 'Staff login needed.', 401); return staffPublic(s); }
  async function staffChangePin(ctx, input){
    needStaff(ctx);
    const s = await store.getStaff(ctx.staffId);
    if (!s || !(await pins.check(String(input.current || ''), s.pinHash))) fail('pin', 'Your current PIN is not right.');
    const p = String(input.next || '');
    if (!/^\d{4,6}$/.test(p)) fail('pin', 'The new PIN must be 4 to 6 digits.');
    s.pinHash = await pins.hash(p); await store.saveStaff(s);
    return true;
  }

  /* ---------- staff: the snapshot each role works from ---------- */
  async function staffSnapshot(ctx){
    needStaff(ctx);
    const t = now(), day = SEED.dayKey(t), role = ctx.role;
    const [meS, users, complaints, spots, reps, pickups, sales, callbacks, alerts, F, staff, notices, rc] = await Promise.all([
      store.getStaff(ctx.staffId), store.listUsers({}), store.listComplaints({limit: 400}), store.listSpots(),
      store.listSpotReports({since: SEED.startOfDay(t) - 6 * DAY}), store.listPickups({limit: 200}), store.listSales({limit: 200}),
      store.listCallbacks({limit: 200}), store.listAlerts({day}), fleetState(t), store.listStaff(), store.listNotices(30), rates()]);
    const byId = {}; users.forEach(u => { byId[u.id] = u; });
    const real = complaints.filter(c => !c.demo);
    const sv = spotsView(spots, reps, t);
    const C = real.map(c => { const u = byId[c.uid] || {}; return Object.assign({}, c, {reporter: {name: u.name || '', phone: u.phone || '', street: u.street || ''}}); });
    const realSales = sales.filter(s => !s.demo);
    const veh = F.vehicles.map(v => Object.assign({}, v, {pos: livePos(v, F.routes, F.s, F.pickups, t), route: F.routes.find(r => r.vehicleNo === v.vehicleNo) ? F.routes.find(r => r.vehicleNo === v.vehicleNo).id : null}));
    const runs = F.runs;
    if (role === 'officer' || role === 'agent'){ try { if (await purgeIdProofs(users)) emit('staff', {}); } catch (e) { /* tried again next time */ } }
    const pending = users.filter(waitingCheck).map(u => citizenView(u));
    const ms = await missedStreets(t, F.routes, real, role);
    const out = {now: t, me: staffPublic(meS || {id: ctx.staffId, name: '', role}), role, settings: F.s, routes: F.routes, vehicles: veh, runs,
      missedStreets: ms.streets, mapReports: mapReportsView(real.filter(c => c.filedAt >= t - 7 * DAY), F.routes, ms),   // the public map's data: drivers see no more than citizens do
      ward: {center: SEED.WARD.center, zoom: SEED.WARD.zoom}};
    const done30 = pickups.filter(p => p.status === 'done' && p.doneAt > t - 30 * DAY);
    const overview = {
      citizens: users.length, verified: users.filter(isVerified).length, pendingVerify: pending.length,
      open: real.filter(c => c.step < 3).length, newToday: real.filter(c => c.filedAt >= SEED.startOfDay(t)).length,
      inCheck: real.filter(c => c.step === 3 && c.resolvedAt > t - 7 * DAY).length,
      red: sv.filter(s => s.k === 'r').length, yellow: sv.filter(s => s.k === 'y').length,
      pickupsActive: pickups.filter(p => ACTIVE_PICKUP.includes(p.status)).length,
      kgCollected: done30.reduce((a, p) => a + (p.finalKg || 0), 0),
      salesBooked: realSales.filter(s => s.status !== 'paid').length,
      kgRecycled: realSales.filter(s => s.status === 'paid').reduce((a, s) => a + (s.finalKg || s.kg), 0),
      callbacksOpen: callbacks.filter(c => c.status === 'open').length, missedAlerts: alerts.length,
      trucksLive: veh.filter(v => v.pos && v.pos.source !== 'last').length, trucksBroken: veh.filter(v => v.status === 'broken').length
    };
    if (role === 'officer'){
      Object.assign(out, {overview, complaints: C, spots: sv, pickups, sales: realSales, callbacks, alerts, pending,
        staff: staff.map(staffPublic), notices, rates: rc});
    } else if (role === 'agent'){
      Object.assign(out, {overview, complaints: C, spots: sv, pickups: pickups.filter(p => ACTIVE_PICKUP.includes(p.status)), callbacks, pending, notices, alerts});
    } else if (role === 'marshal'){
      Object.assign(out, {overview, complaints: C.filter(c => c.cat !== 'missed'), spots: sv, alerts});
    } else if (role === 'driver'){
      const mine = meS && meS.vehicleNo;
      const r = F.routes.find(x => x.vehicleNo === mine) || null;
      Object.assign(out, {myVehicle: veh.find(v => v.vehicleNo === mine) || null, myRoute: r, myRun: r ? (runs.find(x => x.routeId === r.id) || null) : null,
        pickups: pickups.filter(p => p.vehicleNo && p.vehicleNo === mine && p.status !== 'cancelled' && (ACTIVE_PICKUP.includes(p.status) || p.doneAt > t - 12 * HOUR)),
        sales: realSales.filter(s => s.status === 'booked' && s.slot < t + 2 * DAY), spots: sv});
    }
    return out;
  }
  function citizenView(u){
    const v = u.verify || {};
    return {id: u.id, name: u.name, phone: u.phone, address: u.address, street: u.street, verify: {status: v.status || 'none', method: v.method || null, acc: v.acc == null ? null : v.acc,
      by: v.by || null, submittedAt: v.submittedAt || null, proposed: v.proposed || null, near: v.near || null, reviewedAt: v.reviewedAt || null, reviewedBy: v.reviewedBy || null,
      reason: v.reason || '', next: v.next || null, nextReason: v.nextReason || ''},
      routeId: u.routeId || null, home: homeOf(u), createdAt: u.createdAt};
  }
  async function staffFleet(ctx){
    needStaff(ctx);
    const t = now(), F = await fleetState(t);
    let vs = F.vehicles;
    if (ctx.role === 'driver'){ const s = await store.getStaff(ctx.staffId); vs = vs.filter(v => s && v.vehicleNo === s.vehicleNo); }
    return {at: t, sim: !!F.s.sim, vehicles: vs.map(v => ({vehicleNo: v.vehicleNo, kind: v.kind, driverName: v.driverName || '', status: v.status, pickups: !!v.pickups,
      route: (F.routes.find(r => r.vehicleNo === v.vehicleNo) || {}).id || null, pos: livePos(v, F.routes, F.s, F.pickups, t)})), runs: F.runs};
  }

  /* ---------- staff: citizens and verification ---------- */
  async function staffCitizens(ctx, input){
    needStaff(ctx, ['agent']);
    const q = norm(input && input.q), status = input && input.status;
    let list = await store.listUsers({});
    if (status === 'pending') list = list.filter(waitingCheck);
    else if (status) list = list.filter(u => ((u.verify && u.verify.status) || 'none') === status);
    if (q) list = list.filter(u => (u.phone || '').includes(q.replace(/\D/g, '') || '~') || norm(u.name).includes(q) || norm(u.street).includes(q));
    return list.slice(0, 100).map(citizenView);
  }
  /** ID proofs are no longer used. Deletes any ID photo still on file and keeps only the home pin.
      Returns how many citizens were cleaned up. */
  async function purgeIdProofs(users){
    let n = 0;
    for (const u of users || await store.listUsers({})){
      const v = u.verify;
      if (!v || (!v.idPhotoId && !v.idType)) continue;
      if (v.idPhotoId && typeof store.deletePhoto === 'function' && !(await store.deletePhoto(v.idPhotoId))) continue;   // not allowed from here: someone else will
      const w = Object.assign({}, v); delete w.idPhotoId; delete w.idType; delete w.hasPhoto;
      if (!w.method) w.method = 'map';
      if (w.status === 'verified' && !w.by) w.by = 'office';
      if (w.status === 'pending' && !w.proposed) w.status = 'none';
      u.verify = w; await store.saveUser(u); n++;
    }
    return n;
  }
  /** The ward office checks a home pin: approve it (with the route), say why not, or take back a confirmed home. */
  async function staffVerify(ctx, input){
    needStaff(ctx, ['agent']);
    const u = await store.getUser(str(input.uid, 40));
    if (!u) fail('not_found', 'Citizen not found.', 404);
    const t = now(), v = u.verify || {status: 'none'};
    const action = oneOf(input.action, ['approve', 'reject', 'remove'], input.approve ? 'approve' : 'reject');
    const change = !!(v.next && isVerified(u));
    if (action === 'approve'){
      const r = (await store.listRoutes()).find(x => x.id === input.routeId);
      if (!r) fail('route', 'Choose the citizen\'s collection route.');
      const from = change ? v.next : v;
      const pin = ll(input.lat, input.lng) || from.proposed || homeOf(u);
      if (!pin) fail('pin', 'Place the citizen\'s home on the map.');
      const street = str(input.street, 60);
      if (street){ u.street = street; u.streetKey = norm(street); }
      u.routeId = r.id; u.home = pin;
      u.verify = {status: 'verified', method: from.method || 'map', acc: from.acc == null ? null : from.acc, by: 'office', submittedAt: from.submittedAt || null,
        proposed: from.proposed || pin, reviewedAt: t, reviewedBy: ctx.staffId, reason: ''};
      await store.saveUser(u);
      await notify(u.id, {tk: 'nt_ver_ok_t', bk: 'nt_ver_ok_b', v: {route: r.name, street: u.street || ''}, icon: 'check'});
    } else {
      const reason = str(input.reason, 200);
      if (!reason) fail('reason', 'Say why, so the citizen can fix it.');
      if (action === 'reject' && change){
        u.verify = Object.assign({}, v, {nextReason: reason}); delete u.verify.next;
        await store.saveUser(u);
        await notify(u.id, {tk: 'nt_ver_chg_no_t', bk: 'nt_ver_chg_no_b', v: {reason}, icon: 'alert'});
      } else {
        if (action === 'reject' && v.status !== 'pending') fail('state', 'No home pin is waiting for this citizen.');
        if (action === 'remove' && !isVerified(u)) fail('state', 'This citizen\'s home is not confirmed.');
        u.verify = Object.assign({}, v, {status: 'rejected', reviewedAt: t, reviewedBy: ctx.staffId, reason}); delete u.verify.next; delete u.verify.nextReason;
        await store.saveUser(u);
        await notify(u.id, {tk: 'nt_ver_no_t', bk: 'nt_ver_no_b', v: {reason}, icon: 'alert'});
      }
    }
    emit('me', {uid: u.id}); emit('staff', {});
    return citizenView(u);
  }

  /* ---------- staff: complaints ---------- */
  async function staffEvidence(ctx, input){
    needStaff(ctx, ['agent', 'marshal']);
    const c = await store.getComplaint(str(input.id, 20));
    if (!c) fail('not_found', 'Complaint not found.', 404);
    const e = await store.getEvidence(c.id, c.uid);
    if (!e) return {who: c.who || '', whoId: '', photo: null, video: false};
    return {who: e.who || c.who || '', whoId: e.whoId || '', photo: e.photoId ? await store.photoUrl(e.photoId) : null, video: !!e.video};
  }
  async function staffSetStep(ctx, input){
    needStaff(ctx, ['marshal']);
    const c = await store.getComplaint(str(input.id, 20));
    if (!c) fail('not_found', 'Complaint not found.', 404);
    const step = Math.round(num(input.step, 0, 3, -1));
    if (step <= c.step) fail('state', 'That step is already done.');
    const t = now(), who = await store.getStaff(ctx.staffId);
    let photoId = null;
    if (input.photo) photoId = await store.putPhoto(input.photo, {kind: 'proof', uid: c.uid, ref: c.id});
    c.step = step; c.updatedAt = t;
    c.events = (c.events || []).concat([{step, at: t, by: 'staff', note: str(input.note, 300), staffId: ctx.staffId, staffName: who ? who.name : '', photoId}]);
    if (step >= 1 && !c.assignee){ c.assignee = ctx.staffId; c.assigneeName = who ? who.name : ''; }
    if (step === 3) c.resolvedAt = t;
    await store.saveComplaint(c);
    await notify(c.uid, {tk: 'nt_status_t', bk: 'nt_status_b', v: {id: c.id, status: '@' + SEED.stepKeys(c.cat)[step]}, icon: step === 3 ? 'check' : 'flag'});
    emit('complaint', {uid: c.uid}); emit('map', {}); emit('staff', {});
    return c;
  }
  async function staffAssign(ctx, input){
    needStaff(ctx);
    if (ctx.role !== 'officer') fail('role', 'Only the ward officer assigns work.', 403);
    const c = await store.getComplaint(str(input.id, 20));
    if (!c) fail('not_found', 'Complaint not found.', 404);
    const s = await store.getStaff(str(input.staffId, 40));
    if (!s || !s.active) fail('staff', 'Choose a staff member.');
    const t = now();
    c.assignee = s.id; c.assigneeName = s.name; c.updatedAt = t;
    if (c.step < 1){
      c.step = 1;
      c.events = (c.events || []).concat([{step: 1, at: t, by: 'staff', note: 'Assigned to ' + s.name, staffId: ctx.staffId}]);
      await notify(c.uid, {tk: 'nt_status_t', bk: 'nt_status_b', v: {id: c.id, status: '@' + SEED.stepKeys(c.cat)[1]}, icon: 'flag'});
    }
    await store.saveComplaint(c);
    emit('complaint', {uid: c.uid}); emit('staff', {});
    return c;
  }
  async function staffFileForCaller(ctx, input){
    needStaff(ctx, ['agent']);
    const phone = String(input.phone || '').replace(/\D/g, '').slice(-10);
    if (phone.length !== 10) fail('phone', 'Enter the caller\'s 10-digit number.');
    let u = await store.findUserByPhone(phone);
    if (!u){
      u = {id: 'U' + pad(await store.nextId('user'), 5), phone, name: str(input.name, 60), address: str(input.address, 300), street: str(input.street, 60),
        streetKey: norm(input.street), ward: SEED.WARD.id, prefs: Object.assign({}, SEED.DEFAULT_PREFS), createdAt: now(), verify: {status: 'none'}, routeId: null, home: null};
      await store.saveUser(u);
    }
    return fileFor(u, Object.assign({}, input, {placeMode: 'other'}), ctx.staffId);
  }

  /* ---------- staff: places ---------- */
  async function staffSetSpot(ctx, input){
    needStaff(ctx, ['marshal']);
    const s = await store.getSpot(str(input.id, 20));
    if (!s) fail('not_found', 'Place not found.', 404);
    const k = oneOf(input.k, ['g', 'r', 'y'], null);
    if (!k) fail('kind', 'Choose green, red or yellow.');
    if (ctx.role === 'marshal' && k === 'g') fail('role', 'Only the ward officer makes a place a collection point.', 403);
    const t = now();
    if (k === 'r' && input.cleaned){
      if (ctx.role === 'marshal' && !input.photo) fail('photo', 'Add a photo of the cleaned spot.');
      if (input.photo) s.cleanPhotoId = await store.putPhoto(input.photo, {kind: 'proof', ref: s.id});
      s.cleanedAt = t;
      const who = await store.getStaff(ctx.staffId);
      await addSpotReport(s.id, t, timeEN(t) + ': cleaned by ' + (who ? who.name : 'staff'), null, 'staff');
    }
    s.k = k; s.updatedAt = t;
    await store.saveSpot(s);
    emit('spots', {}); emit('map', {});
    return s;
  }
  async function staffSaveSpot(ctx, input){
    needStaff(ctx);
    if (ctx.role !== 'officer') fail('role', 'Only the ward officer edits places.', 403);
    const t = now();
    const pos = ll(input.lat, input.lng);
    if (!pos) fail('pin', 'Place it on the map.');
    const nameEn = str(input.name && input.name.en, 80);
    if (!nameEn) fail('name', 'Give the place a name.');
    const id = input.id ? str(input.id, 20) : 's' + rid(t).slice(-8);
    const old = input.id ? await store.getSpot(id) : null;
    const tr = (o, max) => ({en: str(o && o.en, max), hi: str(o && o.hi, max), kn: str(o && o.kn, max)});
    const xy = drawnXY(pos[0], pos[1]);
    const s = Object.assign({}, old || {cleanedAt: null}, {id, k: oneOf(input.k, ['g', 'r', 'y'], (old && old.k) || 'g'), lat: pos[0], lng: pos[1],
      x: old && old.lat === pos[0] && old.lng === pos[1] ? old.x : xy.x, y: old && old.lat === pos[0] && old.lng === pos[1] ? old.y : xy.y,
      name: tr(input.name, 80), note: tr(input.note, 200), facts: str(input.facts, 500), updatedAt: t});
    if (input.hours) s.hours = tr(input.hours, 80);
    if (input.accepts) s.accepts = tr(input.accepts, 120);
    ['en', 'hi', 'kn'].forEach(l => { if (!s.name[l]) s.name[l] = s.name.en; if (!s.note[l]) s.note[l] = s.note.en; });
    await store.saveSpot(s);
    emit('spots', {}); emit('map', {});
    return s;
  }
  async function staffDeleteSpot(ctx, input){
    needStaff(ctx);
    if (ctx.role !== 'officer') fail('role', 'Only the ward officer deletes places.', 403);
    await store.deleteSpot(str(input.id, 20));
    emit('spots', {}); emit('map', {});
    return true;
  }

  /* ---------- staff: pickups, recyclables, call-backs ---------- */
  async function staffPickup(ctx, input){
    needStaff(ctx, ['driver', 'agent']);
    const p = await store.getPickup(str(input.id, 20));
    if (!p) fail('not_found', 'Booking not found.', 404);
    const a = input.action;
    if (ctx.role === 'driver'){
      const s = await store.getStaff(ctx.staffId);
      if (!s || p.vehicleNo !== s.vehicleNo) fail('role', 'This booking is not on your vehicle.', 403);
      if (!['arrive', 'weigh'].includes(a)) fail('role', 'Drivers can mark arrival and weigh.', 403);
    }
    if (ctx.role === 'agent' && a !== 'assign' && a !== 'cancel') fail('role', 'Call-centre agents can assign or cancel.', 403);
    if (a === 'assign'){
      if (!['finding', 'scheduled', 'onway'].includes(p.status)) fail('state', 'This booking is already with a vehicle.');
      if (!(await dispatch(p, 'staff', input.vehicleNo ? str(input.vehicleNo, 20) : null))) fail('vehicle', 'No pickup vehicle is free.');
    }
    else if (a === 'arrive'){ if (p.status !== 'onway') fail('state', 'The vehicle is not on the way.'); await arrive(p); }
    else if (a === 'weigh'){
      const kg = Math.round(num(input.kg, 0, 4000, 0) * 10) / 10;
      if (!kg) fail('kg', 'Enter the weight in kg.');
      p.finalKg = kg; p.finalPrice = SEED.priceFor(kg);
      if (ACTIVE_PICKUP.includes(p.status)){ p.status = 'done'; p.doneAt = now(); }
      await store.savePickup(p);
      await notify(p.uid, {tk: 'nt_wt_t', bk: 'nt_wt_b', v: {kg, price: p.finalPrice ? inr(p.finalPrice) : '@free'}, icon: 'check'});
      emit('pickup', {uid: p.uid});
    }
    else if (a === 'cancel'){ if (!ACTIVE_PICKUP.includes(p.status)) fail('state', 'Not active.'); p.status = 'cancelled'; p.cancelledAt = now(); await store.savePickup(p); emit('pickup', {uid: p.uid}); }
    else fail('action', 'Unknown action.');
    emit('staff', {}); emit('fleet', {});
    return p;
  }
  async function staffSale(ctx, input){
    needStaff(ctx, ['driver']);
    const s = await store.getSale(str(input.id, 20));
    if (!s) fail('not_found', 'Booking not found.', 404);
    if (input.action === 'collect'){
      if (s.status !== 'booked') fail('state', 'Already collected.');
      const kg = Math.round(num(input.kg, 0, 4000, s.kg) * 10) / 10 || s.kg;
      s.status = 'collected'; s.collectedAt = now(); s.finalKg = kg; s.finalAmt = Math.round(s.amt * kg / s.kg); s.collectedBy = ctx.staffId;
    } else if (input.action === 'pay'){
      if (ctx.role === 'driver') fail('role', 'Only the ward officer marks payments.', 403);
      if (s.status === 'paid') fail('state', 'Already paid.');
      if (s.finalKg == null){ s.finalKg = s.kg; s.finalAmt = s.amt; }
      s.status = 'paid'; s.paidAt = now();
      await notify(s.uid, {tk: 'nt_paid_t', bk: 'nt_paid_b', v: {amt: inr(s.finalAmt), kg: s.finalKg}, icon: 'recycle'});
    } else fail('action', 'Unknown action.');
    await store.saveSale(s);
    emit('sale', {uid: s.uid}); emit('staff', {});
    return s;
  }
  async function staffCallback(ctx, input){
    needStaff(ctx, ['agent']);
    const c = await store.getCallback(str(input.id, 20));
    if (!c) fail('not_found', 'Request not found.', 404);
    c.status = 'called'; c.closedAt = now(); c.note = str(input.note, 300); c.handledBy = ctx.staffId;
    await store.saveCallback(c);
    emit('callback', {uid: c.uid}); emit('staff', {});
    return c;
  }

  /* ---------- staff: fleet, routes, drivers ---------- */
  async function officer(ctx){ needStaff(ctx); if (ctx.role !== 'officer') fail('role', 'Only the ward officer can do this.', 403); }
  async function staffSaveVehicle(ctx, input){
    await officer(ctx);
    const no = str(input.vehicleNo, 20).toUpperCase().replace(/\s+/g, ' ');
    if (!/^[A-Z0-9 -]{4,20}$/.test(no)) fail('vehicle', 'Enter the registration number, like KA 02 HF 2290.');
    const old = await store.getVehicle(no);
    const v = Object.assign({}, old || {pos: null, routeId: null}, {vehicleNo: no, kind: oneOf(input.kind, ['auto', 'truck'], (old && old.kind) || 'auto'),
      driverName: str(input.driverName, 60), driverPhone: String(input.driverPhone || '').replace(/\D/g, '').slice(-10), pickups: !!input.pickups,
      status: oneOf(input.status, VEH_STATUS, (old && old.status) || 'ok'), updatedAt: now()});
    await store.saveVehicle(v);
    emit('fleet', {}); emit('staff', {});
    return v;
  }
  async function staffDeleteVehicle(ctx, input){
    await officer(ctx);
    const v = await store.getVehicle(str(input.vehicleNo, 20));
    if (!v) fail('not_found', 'Vehicle not found.', 404);
    if ((await store.listPickups({active: true})).some(p => p.vehicleNo === v.vehicleNo)) fail('vehicle', 'This vehicle has bookings in progress. Finish or move them first.');
    await store.deleteVehicle(v.vehicleNo);
    emit('fleet', {}); emit('staff', {}); emit('route', {});
    return true;
  }
  async function staffVehicleStatus(ctx, input){
    needStaff(ctx, ['driver']);
    const v = await store.getVehicle(str(input.vehicleNo, 20));
    if (!v) fail('not_found', 'Vehicle not found.', 404);
    const status = oneOf(input.status, VEH_STATUS, null);
    if (!status) fail('status', 'Unknown status.');
    if (ctx.role === 'driver'){
      const s = await store.getStaff(ctx.staffId);
      if (!s || s.vehicleNo !== v.vehicleNo) fail('role', 'This is not your vehicle.', 403);
      if (status !== 'broken') fail('role', 'Drivers can report a breakdown; the ward officer clears it.', 403);
    }
    const t = now(), F = await fleetState(t);
    if (status === 'broken'){
      v.brokenAt = t; v.note = str(input.note, 200);
      const p = livePos(v, F.routes, F.s, F.pickups, t);
      v.brokenPos = p ? {lat: p.lat, lng: p.lng, heading: p.heading || 0, speed: 0} : null;
      const r = F.routes.find(x => x.vehicleNo === v.vehicleNo);
      if (r) await notifyMany(await routeCitizens(r.id), {tk: 'nt_broken_t', bk: 'nt_broken_b', v: {veh: v.vehicleNo}, icon: 'alert'});
    } else { v.brokenAt = null; v.brokenPos = null; v.note = str(input.note, 200); }
    v.status = status; v.updatedAt = t;
    await store.saveVehicle(v);
    emit('fleet', {}); emit('staff', {});
    return v;
  }
  /** Send another vehicle on a route (after a breakdown). Citizens of the route switch to the new truck's tracker at once. */
  async function staffReplaceVehicle(ctx, input){
    await officer(ctx);
    const r = await store.getRouteDef(str(input.routeId, 20));
    if (!r) fail('not_found', 'Route not found.', 404);
    const nv = await store.getVehicle(str(input.vehicleNo, 20));
    if (!nv) fail('vehicle', 'Choose a vehicle.');
    if (nv.status === 'broken') fail('vehicle', 'That vehicle is broken down.');
    const t = now(), old = r.vehicleNo;
    if (old === nv.vehicleNo) return r;
    for (const other of await store.listRoutes()){ if (other.id !== r.id && other.vehicleNo === nv.vehicleNo){ other.vehicleNo = null; await store.saveRouteDef(other); } }
    r.vehicleNo = nv.vehicleNo; r.updatedAt = t;
    await store.saveRouteDef(r);
    nv.routeId = r.id; if (nv.status === 'spare' || nv.status === 'off') nv.status = 'ok';
    await store.saveVehicle(nv);
    if (old){ const ov = await store.getVehicle(old); if (ov){ ov.routeId = null; await store.saveVehicle(ov); } }
    const run = await store.getRun(SEED.dayKey(t), r.id);
    if (run && !run.endedAt){ run.replacedFrom = old; run.vehicleNo = nv.vehicleNo; await store.saveRun(run); }
    await notifyMany(await routeCitizens(r.id), {tk: 'nt_newtruck_t', bk: 'nt_newtruck_b', v: {veh: nv.vehicleNo}, icon: 'truck'});
    emit('fleet', {}); emit('staff', {}); emit('route', {});
    return r;
  }
  async function staffSaveRoute(ctx, input){
    await officer(ctx);
    const t = now();
    const name = str(input.name, 60);
    if (!name) fail('name', 'Give the route a name.');
    const id = input.id ? str(input.id, 20) : 'rt' + rid(t).slice(-6);
    const old = input.id ? await store.getRouteDef(id) : null;
    const path = Array.isArray(input.path) ? input.path.map(p => ll(p && p[0], p && p[1])).filter(Boolean).slice(0, 400) : (old ? old.path : []);
    const vehicleNo = input.vehicleNo ? str(input.vehicleNo, 20) : null;
    if (vehicleNo && !(await store.getVehicle(vehicleNo))) fail('vehicle', 'Unknown vehicle.');
    const r = Object.assign({}, old || {}, {id, name, streets: strList(input.streets, 30, 60), vehicleNo, color: /^#[0-9a-f]{6}$/i.test(input.color || '') ? input.color : ((old && old.color) || '#0B7A47'),
      path, pathXY: path.map(p => { const q = drawnXY(p[0], p[1]); return [q.x, q.y]; }), active: true, updatedAt: t});
    if (vehicleNo) for (const other of await store.listRoutes()){ if (other.id !== id && other.vehicleNo === vehicleNo){ other.vehicleNo = null; await store.saveRouteDef(other); } }
    await store.saveRouteDef(r);
    if (vehicleNo){ const v = await store.getVehicle(vehicleNo); v.routeId = id; await store.saveVehicle(v); }
    emit('fleet', {}); emit('staff', {}); emit('route', {});
    return r;
  }
  async function staffDeleteRoute(ctx, input){
    await officer(ctx);
    const id = str(input.id, 20);
    if ((await store.listUsers({routeId: id})).some(isVerified)) fail('route', 'Citizens are on this route. Move them to another route first.');
    await store.deleteRouteDef(id);
    emit('fleet', {}); emit('staff', {});
    return true;
  }
  async function staffTrailToPath(ctx, input){
    await officer(ctx);
    const r = await store.getRouteDef(str(input.routeId, 20));
    if (!r || !r.vehicleNo) fail('route', 'This route has no vehicle.');
    const trail = await store.listTrail(r.vehicleNo, SEED.startOfDay(now()));
    const path = [];
    trail.forEach(p => { const q = [p.lat, p.lng]; if (!path.length || SEED.dist(path[path.length - 1], q) >= 15) path.push(q); });
    if (path.length < 2) fail('trail', 'No GPS trail for this vehicle today yet.');
    return staffSaveRoute(ctx, {id: r.id, name: r.name, streets: r.streets, vehicleNo: r.vehicleNo, color: r.color, path});
  }
  async function myVehicle(ctx){
    needStaff(ctx, ['driver']);
    const s = await store.getStaff(ctx.staffId);
    if (!s || !s.vehicleNo) fail('vehicle', 'No vehicle is linked to your account. Ask the ward officer.');
    const v = await store.getVehicle(s.vehicleNo);
    if (!v) fail('vehicle', 'Your vehicle is not in the fleet list.');
    return {s, v};
  }
  async function driverGps(ctx, input){
    const {v} = await myVehicle(ctx);
    const p = ll(input.lat, input.lng);
    if (!p) fail('gps', 'No location.');
    const t = now();
    if (v.pos && t - v.pos.at < 2500) return {ok: true, skipped: true};
    const pos = {lat: p[0], lng: p[1], at: t, speed: num(input.speed, 0, 200, null), heading: num(input.heading, 0, 360, null), acc: num(input.acc, 0, 10000, null)};
    await store.savePosition(v.vehicleNo, pos);
    emit('fleet', {});
    return {ok: true};
  }
  async function driverRun(ctx, input){
    const {s, v} = await myVehicle(ctx);
    const r = (await store.listRoutes()).find(x => x.vehicleNo === v.vehicleNo);
    const t = now();
    if (input.action === 'start'){
      if (!r) fail('route', 'Your vehicle is not on a route today.');
      if (v.status === 'broken') fail('vehicle', 'Your vehicle is marked broken down.');
      return startRun(r.id, v.vehicleNo, s.id, 'gps');
    }
    if (input.action === 'end'){
      if (!r) return true;
      const run = await store.getRun(SEED.dayKey(t), r.id);
      if (run && !run.endedAt){ run.endedAt = t; await store.saveRun(run); }
      emit('fleet', {}); emit('route', {});
      return run || true;
    }
    fail('action', 'Unknown action.');
  }

  /* ---------- staff: people, notices, settings ---------- */
  async function staffSaveStaff(ctx, input){
    await officer(ctx);
    const id = str(input.id, 40).toLowerCase();
    if (!/^[a-z0-9._-]{3,20}$/.test(id)) fail('id', 'Staff ID: 3 to 20 letters or digits, no spaces.');
    const old = await store.getStaff(id);
    const role = oneOf(input.role, SEED.ROLES, null);
    if (!role) fail('role', 'Choose a role.');
    const name = str(input.name, 60);
    if (!name) fail('name', 'Enter the name.');
    const pin = input.pin ? String(input.pin) : '';
    if (!old && !/^\d{4,6}$/.test(pin)) fail('pin', 'Set a 4 to 6 digit PIN.');
    if (pin && !/^\d{4,6}$/.test(pin)) fail('pin', 'The PIN must be 4 to 6 digits.');
    const vehicleNo = role === 'driver' && input.vehicleNo ? str(input.vehicleNo, 20) : null;
    if (vehicleNo && !(await store.getVehicle(vehicleNo))) fail('vehicle', 'Unknown vehicle.');
    const active = input.active !== false;
    if (old && old.role === 'officer' && (role !== 'officer' || !active)){
      const others = (await store.listStaff()).filter(x => x.id !== id && x.role === 'officer' && x.active);
      if (!others.length) fail('last_officer', 'Keep at least one active ward officer.');
    }
    const s = Object.assign({}, old || {createdAt: now()}, {id, name, role, phone: String(input.phone || '').replace(/\D/g, '').slice(-10), vehicleNo, active});
    if (pin) s.pinHash = await pins.hash(pin);
    await store.saveStaff(s);
    if (vehicleNo){ const v = await store.getVehicle(vehicleNo); v.driverName = name; if (s.phone) v.driverPhone = s.phone; v.updatedAt = now(); await store.saveVehicle(v); emit('fleet', {}); }
    emit('staff', {});
    return staffPublic(s);
  }
  async function staffNotice(ctx, input){
    needStaff(ctx, ['agent']);
    const msg = str(input.message, 300);
    if (msg.length < 3) fail('message', 'Write the message.');
    const routes = await store.listRoutes();
    const r = input.routeId ? routes.find(x => x.id === input.routeId) : null;
    if (input.routeId && !r) fail('route', 'Route not found.');
    const users = r ? await routeCitizens(r.id) : (await store.listUsers({})).filter(isVerified);
    await notifyMany(users, {tk: 'nt_notice_t', bk: 'nt_notice_b', v: {msg}, icon: 'bell'});
    const n = {id: 'nt' + rid(now()), routeId: r ? r.id : null, routeName: r ? r.name : 'All routes', message: msg, by: ctx.staffId, at: now(), count: users.length};
    await store.addNotice(n);
    emit('staff', {});
    return n;
  }
  async function staffSettings(ctx, input){
    await officer(ctx);
    const s = await settings(), t = now();
    if (input.sim != null){
      const on = !!input.sim;
      if (on && !s.sim){
        s.sim = true; s.simSince = t;
        for (const r of await store.listRoutes()){ if (r.vehicleNo){ const run = await store.getRun(SEED.dayKey(t), r.id); if (!run || run.endedAt) await startRun(r.id, r.vehicleNo, null, 'sim'); } }
      } else if (!on && s.sim){
        s.sim = false;
        for (const run of await store.listRuns(SEED.dayKey(t))){ if (run.source === 'sim' && !run.endedAt){ run.endedAt = t; await store.saveRun(run); } }
      }
    }
    if (Array.isArray(input.dryDays)) s.dryDays = input.dryDays.map(Number).filter(d => d >= 0 && d <= 6).slice(0, 7);
    if (input.slot != null && str(input.slot, 30)) s.slot = str(input.slot, 30);
    await store.setMeta('settings', s);
    emit('fleet', {}); emit('staff', {}); emit('route', {});
    return s;
  }
  async function staffRates(ctx, input){
    await officer(ctx);
    const cur = await rates();
    const next = cur.map(r => ({k: r.k, rate: Math.round(num(input.rates && input.rates[r.k], 0, 1000, r.rate))}));
    await store.setMeta('rates', next);
    emit('staff', {});
    return next;
  }
  async function staffResetData(ctx, input){
    await officer(ctx);
    await seedShared(input && input.scope === 'all' ? 'all' : 'map');
    return true;
  }
  async function spotContext(ctx, input){
    const s = await store.getSpot(str(input.id, 20));
    if (!s) fail('not_found', 'Place not found.', 404);
    const reps = await store.listSpotReports({since: now() - 7 * DAY, spotId: s.id});
    return {spot: s, rep: reps.sort((a, b) => a.at - b.at).slice(-12).map(x => x.text)};
  }

  return {
    // citizen
    signIn, saveProfile, savePrefs, submitVerification, bootstrap, myTracking, publicMap, fileComplaint, reportMissed, addNotif, markNotifsRead,
    bookPickup, cancelPickup, handoverPickup, bookSale, requestCallback,
    // staff
    staffSignIn, staffMe, staffChangePin, staffSnapshot, staffFleet, staffCitizens, staffVerify, purgeIdProofs,
    staffEvidence, staffSetStep, staffAssign, staffFileForCaller, staffSetSpot, staffSaveSpot, staffDeleteSpot,
    staffPickup, staffSale, staffCallback, staffSaveVehicle, staffDeleteVehicle, staffVehicleStatus, staffReplaceVehicle,
    staffSaveRoute, staffDeleteRoute, staffTrailToPath, driverGps, driverRun, staffSaveStaff, staffNotice, staffSettings, staffRates, staffResetData,
    // shared
    spotContext, tick, ensureSeeded, seedShared, etaFor, livePos
  };
}

return {createService, KTError, ACTIVE_PICKUP, CB_CATS, PUBLIC_CATS, norm};
});
