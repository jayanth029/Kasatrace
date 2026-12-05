/* KasaTrace service layer: every business rule in one place.
   The same code runs on the Node server (over SQLite), in the Claude-hosted page
   (over Claude's database) and in a plain browser (over localStorage).
   It talks to storage only through the `store` interface documented in docs/BACKEND.md. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./seed.js'));
  else root.KTService = factory(root.KTSeed);
})(typeof self !== 'undefined' ? self : this, function (SEED) {
'use strict';

const {DAY, HOUR} = SEED;

class KTError extends Error {
  constructor(code, message, status){ super(message || code); this.code = code; this.status = status || 400; }
}
const fail = (code, message, status) => { throw new KTError(code, message, status); };

const pad = (n, w) => String(n).padStart(w || 4, '0');
const norm = s => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const str = (v, max) => String(v == null ? '' : v).slice(0, max || 500).trim();
const oneOf = (v, list, d) => list.includes(v) ? v : d;
const num = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const strList = (a, n, max) => Array.isArray(a) ? a.slice(0, n).map(x => str(x, max)).filter(Boolean) : [];
const rid = t => (t || Date.now()).toString(36) + Math.random().toString(36).slice(2, 8);
const fPhone = p => (p && p.length === 10) ? p.slice(0, 5) + ' ' + p.slice(5) : (p || '');
const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
function timeEN(t){
  try { return new Intl.DateTimeFormat('en-IN', {timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit'}).format(new Date(t)).toUpperCase(); }
  catch (e) { return new Date(t).toISOString().slice(11, 16); }
}

const ACTIVE_PICKUP = ['finding', 'scheduled', 'onway', 'arrived'];
const CB_CATS = ['missed', 'dumping', 'staff', 'billing', 'app', 'other'];
const CLIENT_NOTIFS = ['nt_5_t', 'nt_start_t', 'nt_2days_t'];
const PUBLIC_CATS = ['dumping', 'missed', 'other'];   // reports about a person or staff member never go on the public map

function createService(store, opts){
  opts = opts || {};
  const now = opts.now || (() => Date.now());
  const emit = opts.emit || (() => {});
  const demo = opts.demo !== false;
  const sent = new Set();

  /* ---------- helpers ---------- */
  async function me(ctx){
    if (!ctx || !ctx.uid) fail('auth', 'Please log in.', 401);
    const u = await store.getUser(ctx.uid);
    if (!u) fail('auth', 'Please log in again.', 401);
    u.prefs = Object.assign({}, SEED.DEFAULT_PREFS, u.prefs || {});
    return u;
  }
  const needStaff = ctx => { if (!ctx || !ctx.staff) fail('staff_only', 'Staff login needed.', 403); };
  const claim = async key => (typeof store.claim === 'function') ? store.claim(key, 8000) : true;
  async function notify(uid, n){
    const doc = {id: 'n' + rid(now()), tk: n.tk, bk: n.bk, v: n.v || {}, at: n.at || now(), kind: n.kind || 'app',
      icon: n.icon || 'bell', read: !!n.read, key: n.key || null};
    await store.addNotif(uid, doc);
    emit('notif', {uid});
    return doc;
  }
  const publicUser = u => ({id: u.id, phone: u.phone, name: u.name, address: u.address, street: u.street, ward: u.ward,
    prefs: Object.assign({}, SEED.DEFAULT_PREFS, u.prefs || {}), createdAt: u.createdAt});

  function spotsView(spots, reps, t){
    const d0 = SEED.startOfDay(t);
    return spots.slice().sort((a, b) => a.id.localeCompare(b.id)).map(s => {
      const r = reps.filter(x => x.spotId === s.id).sort((a, b) => a.at - b.at);
      const r7 = [0, 1, 2, 3, 4, 5, 6].map(i => r.filter(x => x.at >= d0 - (6 - i) * DAY && x.at < d0 - (5 - i) * DAY).length);
      return Object.assign({}, s, {r7, rep: r.slice(-10).map(x => x.text)});
    });
  }
  function mapReportsView(list){
    return list.filter(c => !c.demo && c.x != null && PUBLIC_CATS.includes(c.cat)).map(c => ({
      id: c.id, cat: c.cat, place: c.place || '', placeKey: c.placeKey || '', step: c.step, at: c.filedAt,
      x: c.x, y: c.y, spotId: c.spotId || null, summary: (c.ai && c.ai.summary) || ''}));
  }
  const missedView = (list, alert, uid) => ({count: list.length, mine: list.some(e => e.uid === uid && !e.sim), alertedAt: alert ? alert.at : 0});
  function currentPickup(list, t){
    const p = list.filter(x => x.status !== 'cancelled').sort((a, b) => b.createdAt - a.createdAt)[0];
    if (!p) return null;
    if (p.status === 'done' && (p.doneAt || 0) < t - 2 * HOUR) return null;
    return p;
  }

  async function addSpotReport(spotId, at, text, complaintId){
    await store.addSpotReport({id: 'sr' + rid(at), spotId, at, text: str(text, 200), source: complaintId ? 'citizen' : 'staff', complaintId: complaintId || null});
    const s = await store.getSpot(spotId);
    if (s && s.k === 'r'){
      const since = Math.max(now() - 7 * DAY, s.cleanedAt || 0);
      const n = (await store.listSpotReports({since, spotId})).length;
      if (n >= SEED.RED_TO_YELLOW_AT){ s.k = 'y'; s.updatedAt = now(); try { await store.saveSpot(s); } catch (e) { /* staff can still change it */ } }
    }
    emit('spots', {});
  }

  /* ---------- demo seed ---------- */
  async function seedShared(scope){
    const t = now();
    await store.clearShared(scope || 'map');
    for (const s of SEED.SPOTS) await store.saveSpot(SEED.spotDoc(s, t));
    for (const r of SEED.spotReports(t)) await store.addSpotReport(r);
    await store.setMeta('seeded', {at: t, v: 1});
    emit('spots', {}); emit('route', {}); emit('map', {});
  }
  async function ensureSeeded(){ if (!(await store.getMeta('seeded'))) await seedShared('map'); }

  async function seedHistory(u){
    const h = SEED.demoHistory(now());
    for (const c of h.complaints){
      const id = SEED.complaintId(c.at, await store.nextId('complaint'));
      const events = c.steps.map((dt, i) => ({step: i, at: c.at + dt, by: i ? 'staff' : 'citizen'}));
      const last = events[events.length - 1].at;
      await store.saveComplaint({id, uid: u.id, cat: c.cat, placeKey: c.placeKey, place: '', street: u.street, spotId: null,
        details: '', who: '', proof: c.proof || null, ai: null, step: c.step, events, filedAt: c.at, updatedAt: last,
        resolvedAt: c.step === 3 ? last : null, demo: true, x: null, y: null});
      await store.addNotif(u.id, {id: 'n' + rid(last), tk: 'nt_status_t', bk: 'nt_status_b', v: {id, status: '@' + SEED.stepKeys(c.cat)[c.step]},
        at: last, kind: 'app', icon: c.step === 3 ? 'check' : 'flag', read: true, key: null});
    }
    for (const n of h.notifs) await store.addNotif(u.id, Object.assign({id: 'n' + rid(n.at), key: null}, n));
    for (const s of h.sales){
      await store.saveSale({id: 'SL-' + pad(await store.nextId('sale')), uid: u.id, q: s.q, kg: s.kg, amt: s.amt, slot: s.at,
        status: 'paid', createdAt: s.at - DAY, collectedAt: s.at, paidAt: s.at, finalKg: s.kg, finalAmt: s.amt, demo: true});
    }
  }

  /* ---------- citizen: account ---------- */
  async function signIn(input){
    const phone = String((input && input.phone) || '').replace(/\D/g, '').slice(-10);
    if (phone.length !== 10) fail('phone', 'Enter a 10-digit mobile number.');
    let u = input.uid ? await store.getUser(input.uid) : await store.findUserByPhone(phone);
    let isNew = false;
    if (!u){
      const id = input.uid || ('U' + pad(await store.nextId('user'), 5));
      u = {id, phone, name: '', address: SEED.DEFAULT_ADDRESS, street: SEED.DEFAULT_STREET, streetKey: norm(SEED.DEFAULT_STREET),
        ward: SEED.WARD.id, prefs: Object.assign({}, SEED.DEFAULT_PREFS), createdAt: now()};
      await store.saveUser(u);
      isNew = true;
      if (demo) await seedHistory(u);
    } else if (u.phone !== phone){ u.phone = phone; await store.saveUser(u); }
    return {user: publicUser(u), isNew};
  }
  async function saveProfile(ctx, p){
    const u = await me(ctx);
    if (p.name != null) u.name = str(p.name, 60);
    if (p.address != null) u.address = str(p.address, 300);
    if (p.street != null && str(p.street, 60)){ u.street = str(p.street, 60); u.streetKey = norm(u.street); }
    await store.saveUser(u);
    return publicUser(u);
  }
  async function savePrefs(ctx, p){
    const u = await me(ctx);
    u.prefs = {two: !!p.two, start: !!p.start, five: !!p.five, via: oneOf(p.via, ['app', 'sms', 'call'], 'app')};
    await store.saveUser(u);
    return u.prefs;
  }
  async function bootstrap(ctx){
    const u = await me(ctx), t = now(), day = SEED.dayKey(t), sk = norm(u.street);
    const [mine, ev, notifs, sales, pickups, spots, reps, route, missed, alert, recent] = await Promise.all([
      store.listComplaints({uid: u.id}), store.listEvidence(u.id), store.listNotifs(u.id, 30), store.listSales({uid: u.id}),
      store.listPickups({uid: u.id}), store.listSpots(), store.listSpotReports({since: SEED.startOfDay(t) - 6 * DAY}),
      store.getRoute(day), store.listMissed({day, streetKey: sk}), store.getAlert(day, sk), store.listComplaints({since: t - 7 * DAY})]);
    const who = {}; ev.forEach(e => { who[e.cid] = e.whoId || ''; });
    return {
      user: publicUser(u),
      complaints: mine.map(c => Object.assign({}, c, {whoId: who[c.id] || ''})),
      notifs, sales, pickup: currentPickup(pickups, t),
      spots: spotsView(spots, reps, t), mapReports: mapReportsView(recent),
      route: route || null, missed: missedView(missed, alert, u.id),
      sched: {dryDays: SEED.WARD.dryDays, slot: SEED.WARD.slot}, serverNow: t
    };
  }
  /** The public map, for anyone: places, report counts and anonymous reports. */
  async function publicMap(){
    const t = now();
    const [spots, reps, recent] = await Promise.all([store.listSpots(), store.listSpotReports({since: SEED.startOfDay(t) - 6 * DAY}), store.listComplaints({since: t - 7 * DAY})]);
    return {spots: spotsView(spots, reps, t), mapReports: mapReportsView(recent)};
  }

  /* ---------- citizen: complaints ---------- */
  async function fileComplaint(ctx, input){
    const u = await me(ctx), t = now();
    const cat = oneOf(input.cat, SEED.CATS, null);
    if (!cat) fail('cat', 'Choose what the problem is.');
    const photo = input.photo || null;
    const proof = input.proof === 'video' ? 'video' : (photo || input.proof === 'photo') ? 'photo' : null;
    if (cat === 'person' && !proof) fail('proof', 'A photo or video is needed for this report.');
    const other = input.placeMode === 'other';
    const place = other ? str(input.place, 160) : u.street;
    if (!place) fail('place', 'Tell us where it is.');
    const who = SEED.WHO[cat] ? oneOf(input.who, SEED.WHO[cat], SEED.WHO[cat][0]) : '';
    const whoId = who && who !== 'unknown' ? str(input.whoId, 80) : '';
    const ai = input.ai && typeof input.ai === 'object' && input.ai.summary ? {summary: str(input.ai.summary, 300),
      types: strList(input.ai.types, 3, 40), severity: oneOf(input.ai.severity, ['low', 'medium', 'high'], 'medium')} : null;
    let spotId = input.spotId ? str(input.spotId, 20) : SEED.matchSpot(place);
    if (spotId && !(await store.getSpot(spotId))) spotId = null;
    const id = SEED.complaintId(t, await store.nextId('complaint'));
    const pos = SEED.mapPos(id, spotId, other ? place : '', u.street);
    const c = {id, uid: u.id, cat, placeKey: '', place, street: u.street, spotId: spotId || null, details: str(input.details, 1000), who, proof, ai,
      step: 0, events: [{step: 0, at: t, by: 'citizen'}], filedAt: t, updatedAt: t, resolvedAt: null, demo: false,
      x: pos ? Math.round(pos.x * 10) / 10 : null, y: pos ? Math.round(pos.y * 10) / 10 : null};
    await store.saveComplaint(c);
    if (whoId || proof){
      const photoId = photo ? await store.putPhoto(photo, {kind: 'proof', uid: u.id, ref: id}) : null;
      await store.saveEvidence({cid: id, uid: u.id, who, whoId, photoId, video: proof === 'video', at: t});
    }
    if (spotId) await addSpotReport(spotId, t, timeEN(t) + ': ' + SEED.CAT_EN[cat] + (c.details ? ' - ' + c.details.slice(0, 90) : ai ? ' - ' + ai.summary.slice(0, 90) : ''), id);
    emit('complaint', {uid: u.id}); emit('map', {});
    return Object.assign({}, c, {whoId});
  }
  async function reportMissed(ctx, input){
    const u = await me(ctx), t = now(), day = SEED.dayKey(t), sk = norm(u.street);
    let list = await store.listMissed({day, streetKey: sk});
    const add = !!(input && input.add);
    if (add || !list.some(e => e.uid === u.id && !e.sim)){
      await store.addMissed({id: 'm' + rid(t), day, street: u.street, streetKey: sk, uid: u.id, at: t, sim: add});
      list = await store.listMissed({day, streetKey: sk});
    }
    let alert = await store.getAlert(day, sk);
    if (list.length >= SEED.MISSED_ALERT_AT && !alert && await claim('alert:' + day + ':' + sk)){
      alert = await store.getAlert(day, sk);
      if (!alert){
        const id = SEED.complaintId(t, await store.nextId('complaint'));
        const pos = SEED.mapPos(id, null, '', u.street);
        await store.saveComplaint({id, uid: u.id, cat: 'missed', placeKey: '', place: u.street, street: u.street, spotId: null,
          details: list.length + ' homes reported that the garbage auto did not come.', detailsKey: 'missed_auto_detail', detailsV: {n: SEED.MISSED_ALERT_AT},
          who: '', proof: null, ai: null, step: 1,
          events: [{step: 0, at: t, by: 'citizen'}, {step: 1, at: t, by: 'system', note: 'Contractor alerted automatically'}],
          filedAt: t, updatedAt: t, resolvedAt: null, demo: false, x: pos ? pos.x : null, y: pos ? pos.y : null});
        alert = {id: day + '|' + sk, day, street: u.street, streetKey: sk, at: t, complaintId: id};
        await store.saveAlert(alert);
        const homes = await store.listUsers({streetKey: sk});
        if (!homes.some(x => x.id === u.id)) homes.push(u);
        for (const x of homes){ try { await notify(x.id, {tk: 'nt_alert_t', bk: 'nt_alert_b', v: {street: x.street}, icon: 'alert'}); } catch (e) { /* a neighbour's inbox may be out of reach; the alert itself stands */ } }
        emit('complaint', {uid: u.id}); emit('map', {});
      }
    }
    emit('missed', {streetKey: sk});
    return missedView(list, alert, u.id);
  }

  /* ---------- daily collection route ---------- */
  async function startRoute(ctx){
    if (!ctx || (!ctx.uid && !ctx.staff)) fail('auth', 'Please log in.', 401);
    const t = now();
    const r = Object.assign({day: SEED.dayKey(t), startedAt: t, durMs: SEED.ROUTE_MS, by: ctx.staff ? 'staff' : 'citizen'}, SEED.ROUTE_VEHICLE);
    await store.saveRoute(r);
    emit('route', {});
    return r;
  }
  async function tickRoute(scope){
    const t = now(), r = await store.getRoute(SEED.dayKey(t));
    if (!r || !r.startedAt) return false;
    const p = (t - r.startedAt) / r.durMs;
    if (p > 1.02) return false;
    const users = scope && scope.uid ? [await store.getUser(scope.uid)].filter(Boolean) : await store.listUsers({});
    let ch = false;
    for (const u of users){
      const prefs = Object.assign({}, SEED.DEFAULT_PREFS, u.prefs || {});
      const k1 = 'route:' + r.startedAt + ':start:' + u.id, k5 = 'route:' + r.startedAt + ':five:' + u.id;
      if (prefs.start && !sent.has(k1)){
        sent.add(k1);
        if (!(await store.hasNotifKey(u.id, k1))){ await notify(u.id, {tk: 'nt_start_t', bk: 'nt_start_b', v: {street: u.street, n: Math.round(SEED.HOME_P * SEED.ROUTE_MIN)}, icon: 'truck', key: k1}); ch = true; }
      }
      const eta = (SEED.HOME_P - p) * SEED.ROUTE_MIN;
      if (prefs.five && p < SEED.HOME_P && eta <= 5 && !sent.has(k5)){
        sent.add(k5);
        if (!(await store.hasNotifKey(u.id, k5))){ await notify(u.id, {tk: 'nt_5_t', bk: 'nt_5_b', v: {street: u.street}, icon: 'truck', kind: prefs.via, key: k5}); ch = true; }
      }
    }
    return ch;
  }

  /* ---------- notifications ---------- */
  async function addNotif(ctx, n){
    const u = await me(ctx);
    if (!CLIENT_NOTIFS.includes(n.tk)) fail('notif', 'Unknown notification.');
    return notify(u.id, {tk: n.tk, bk: n.tk.replace(/_t$/, '_b'), v: Object.assign({street: u.street}, n.v && typeof n.v === 'object' ? {n: n.v.n} : {}),
      icon: oneOf(n.icon, ['truck', 'bell', 'clock'], 'bell'), kind: oneOf(n.kind, ['app', 'sms', 'call'], 'app')});
  }
  async function markNotifsRead(ctx){ const u = await me(ctx); await store.markNotifsRead(u.id); emit('notif', {uid: u.id}); return true; }

  /* ---------- pickups ---------- */
  async function dispatch(p, by){
    const t = now();
    p.status = 'onway'; p.onwayAt = t; p.assignedBy = by; p.driver = Object.assign({}, SEED.DRIVERS[p.veh] || SEED.DRIVERS.auto);
    await store.savePickup(p);
    await notify(p.uid, {tk: 'nt_bk_t', bk: 'nt_bk_b', v: {n: 12}, icon: 'truck'});
    emit('pickup', {uid: p.uid});
  }
  async function arrive(p){
    p.status = 'arrived'; p.arrivedAt = now();
    await store.savePickup(p);
    await notify(p.uid, {tk: 'nt_bk_arr_t', bk: 'nt_bk_arr_b', v: {otp: p.otp}, icon: 'truck'});
    emit('pickup', {uid: p.uid});
  }
  async function tickPickups(scope){
    const t = now(); let ch = false;
    const list = await store.listPickups(scope && scope.uid ? {uid: scope.uid, active: true} : {active: true});
    for (const x of list){
      const due = (x.status === 'finding' && t - x.createdAt >= SEED.PICKUP_DISPATCH_MS) || (x.status === 'onway' && x.onwayAt && t - x.onwayAt >= SEED.PICKUP_TRAVEL_MS);
      if (!due || !(await claim('pickup:' + x.id + ':' + x.status))) continue;
      const p = await store.getPickup(x.id);
      if (!p || p.status !== x.status) continue;
      if (p.status === 'finding') await dispatch(p, 'system'); else await arrive(p);
      ch = true;
    }
    return ch;
  }
  async function tick(scope){
    const a = await tickPickups(scope || {});
    const b = await tickRoute(scope || {});
    return a || b;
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
    const p = {id, uid: u.id, name: u.name, phone: u.phone, type, aiType: oneOf(input.aiType, SEED.WASTE_TYPES, null), est,
      veh: oneOf(input.veh, ['auto', 'truck'], 'auto'), aiVeh: oneOf(input.aiVeh, ['auto', 'truck'], null), when,
      addr: str(input.addr, 300) || u.address, price: SEED.priceFor(kg), otp: String(1000 + Math.floor(Math.random() * 9000)),
      status: when === 'now' ? 'finding' : 'scheduled', createdAt: t, onwayAt: null, arrivedAt: null, doneAt: null, driver: null,
      finalKg: null, finalPrice: null, photoId};
    await store.savePickup(p);
    if (when !== 'now') await notify(u.id, {tk: 'nt_bk_t2', bk: 'nt_bk_b2', v: {slot: '@when_' + when}, icon: 'truck'});
    emit('pickup', {uid: u.id});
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
    await store.savePickup(p); emit('pickup', {uid: p.uid});
    return p;
  }
  async function handoverPickup(ctx, input){
    const p = await myPickup(ctx, input.id);
    if (p.status !== 'arrived' && p.status !== 'onway') fail('state', 'The vehicle has not arrived yet.');
    p.status = 'done'; p.doneAt = now();   // the driver's weighed kg (staff panel) sets the final price
    await store.savePickup(p);
    await notify(p.uid, {tk: 'nt_bk_done_t', bk: 'nt_bk_done_b', v: {kg: p.finalKg != null ? p.finalKg : p.est.kg}, icon: 'check'});
    emit('pickup', {uid: p.uid});
    return p;
  }

  /* ---------- recyclables ---------- */
  async function bookSale(ctx, input){
    const u = await me(ctx), t = now();
    const q = {}; let kg = 0, amt = 0;
    SEED.RATES.forEach(r => { const v = Math.round(num(input.q && input.q[r.k], 0, 200, 0)); q[r.k] = v; kg += v; amt += v * r.rate; });
    if (!kg) fail('empty', 'Add at least 1 kg.');
    const slot = num(input.slot, t, t + 8 * DAY, 0);
    if (!slot) fail('slot', 'Choose a pickup day.');
    const s = {id: 'SL-' + pad(await store.nextId('sale')), uid: u.id, name: u.name, phone: u.phone, addr: u.address, q, kg, amt, slot,
      status: 'booked', createdAt: t, collectedAt: null, paidAt: null, finalKg: null, finalAmt: null};
    await store.saveSale(s);
    await notify(u.id, {tk: 'nt_sell_t', bk: 'nt_sell_b', v: {date: '@d:' + slot}, icon: 'recycle'});
    emit('sale', {uid: u.id});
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
      dept: a ? str(a.dept, 120) : '', summary: a ? str(a.summary, 400) : text.slice(0, 400), advice: a ? str(a.advice, 300) : '', ai: !!a,
      status: 'open', createdAt: t, closedAt: null};
    await store.saveCallback(c);
    await notify(u.id, {tk: 'nt_cb_t', bk: 'nt_cb_b', v: {id, phone: fPhone(u.phone)}, icon: 'phone'});
    emit('callback', {uid: u.id});
    return c;
  }

  async function resetMyDemo(ctx){
    const u = await me(ctx);
    await store.deleteUserData(u.id);
    if (demo) await seedHistory(u);
    emit('complaint', {uid: u.id}); emit('notif', {uid: u.id}); emit('pickup', {uid: u.id});
    return true;
  }

  /* ---------- staff ---------- */
  async function staffSnapshot(ctx){
    needStaff(ctx);
    const t = now(), day = SEED.dayKey(t);
    let [users, complaints, spots, reps, pickups, sales, callbacks, alerts, route] = await Promise.all([
      store.listUsers({}), store.listComplaints({limit: 300}), store.listSpots(), store.listSpotReports({since: SEED.startOfDay(t) - 6 * DAY}),
      store.listPickups({limit: 150}), store.listSales({limit: 150}), store.listCallbacks({limit: 150}), store.listAlerts({day}), store.getRoute(day)]);
    const byId = {}; users.forEach(u => { byId[u.id] = u; });
    const real = complaints.filter(c => !c.demo);
    sales = sales.filter(s => !s.demo);
    const sv = spotsView(spots, reps, t);
    const C = real.map(c => { const u = byId[c.uid] || {}; return Object.assign({}, c, {reporter: {name: u.name || '', phone: u.phone || '', street: u.street || ''}}); });
    const done30 = pickups.filter(p => p.status === 'done' && p.doneAt > t - 30 * DAY);
    return {
      now: t,
      overview: {
        citizens: users.length,
        open: real.filter(c => c.step < 3).length,
        newToday: real.filter(c => c.filedAt >= SEED.startOfDay(t)).length,
        inCheck: real.filter(c => c.step === 3 && c.resolvedAt > t - 7 * DAY).length,
        red: sv.filter(s => s.k === 'r').length, yellow: sv.filter(s => s.k === 'y').length,
        pickupsActive: pickups.filter(p => ACTIVE_PICKUP.includes(p.status)).length,
        kgCollected: done30.reduce((a, p) => a + (p.finalKg || 0), 0),
        salesBooked: sales.filter(s => s.status !== 'paid').length,
        kgRecycled: sales.filter(s => s.status === 'paid').reduce((a, s) => a + (s.finalKg || s.kg), 0),
        callbacksOpen: callbacks.filter(c => c.status === 'open').length,
        missedAlerts: alerts.length
      },
      complaints: C, spots: sv, pickups, sales, callbacks, alerts, route: route || null
    };
  }
  async function staffEvidence(ctx, input){
    needStaff(ctx);
    const c = await store.getComplaint(str(input.id, 20));
    if (!c) fail('not_found', 'Complaint not found.', 404);
    const e = await store.getEvidence(c.id, c.uid);
    if (!e) return {who: c.who || '', whoId: '', photo: null, video: false};
    return {who: e.who || c.who || '', whoId: e.whoId || '', photo: e.photoId ? await store.photoUrl(e.photoId) : null, video: !!e.video};
  }
  async function staffSetStep(ctx, input){
    needStaff(ctx);
    const c = await store.getComplaint(str(input.id, 20));
    if (!c) fail('not_found', 'Complaint not found.', 404);
    const step = Math.round(num(input.step, 0, 3, -1));
    if (step <= c.step) fail('state', 'That step is already done.');
    const t = now();
    c.step = step; c.updatedAt = t;
    c.events = (c.events || []).concat([{step, at: t, by: 'staff', note: str(input.note, 300)}]);
    if (step === 3) c.resolvedAt = t;
    await store.saveComplaint(c);
    await notify(c.uid, {tk: 'nt_status_t', bk: 'nt_status_b', v: {id: c.id, status: '@' + SEED.stepKeys(c.cat)[step]}, icon: step === 3 ? 'check' : 'flag'});
    emit('complaint', {uid: c.uid}); emit('map', {});
    return c;
  }
  async function staffSetSpot(ctx, input){
    needStaff(ctx);
    const s = await store.getSpot(str(input.id, 20));
    if (!s) fail('not_found', 'Place not found.', 404);
    const k = oneOf(input.k, ['g', 'r', 'y'], null);
    if (!k) fail('kind', 'Choose green, red or yellow.');
    s.k = k; s.updatedAt = now();
    if (k === 'r' && input.cleaned) s.cleanedAt = now();
    await store.saveSpot(s);
    emit('spots', {}); emit('map', {});
    return s;
  }
  async function staffPickup(ctx, input){
    needStaff(ctx);
    const p = await store.getPickup(str(input.id, 20));
    if (!p) fail('not_found', 'Booking not found.', 404);
    const a = input.action;
    if (a === 'assign'){ if (!['finding', 'scheduled'].includes(p.status)) fail('state', 'Already assigned.'); await dispatch(p, 'staff'); }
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
    return p;
  }
  async function staffSale(ctx, input){
    needStaff(ctx);
    const s = await store.getSale(str(input.id, 20));
    if (!s) fail('not_found', 'Booking not found.', 404);
    if (input.action === 'collect'){
      if (s.status !== 'booked') fail('state', 'Already collected.');
      const kg = Math.round(num(input.kg, 0, 4000, s.kg) * 10) / 10 || s.kg;
      s.status = 'collected'; s.collectedAt = now(); s.finalKg = kg; s.finalAmt = Math.round(s.amt * kg / s.kg);
    } else if (input.action === 'pay'){
      if (s.status === 'paid') fail('state', 'Already paid.');
      if (s.finalKg == null){ s.finalKg = s.kg; s.finalAmt = s.amt; }
      s.status = 'paid'; s.paidAt = now();
      await notify(s.uid, {tk: 'nt_paid_t', bk: 'nt_paid_b', v: {amt: inr(s.finalAmt), kg: s.finalKg}, icon: 'recycle'});
    } else fail('action', 'Unknown action.');
    await store.saveSale(s);
    emit('sale', {uid: s.uid});
    return s;
  }
  async function staffCallback(ctx, input){
    needStaff(ctx);
    const c = await store.getCallback(str(input.id, 20));
    if (!c) fail('not_found', 'Request not found.', 404);
    c.status = 'called'; c.closedAt = now(); c.note = str(input.note, 300);
    await store.saveCallback(c);
    emit('callback', {uid: c.uid});
    return c;
  }
  async function staffResetDemo(ctx, input){
    needStaff(ctx);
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
    signIn, saveProfile, savePrefs, bootstrap, publicMap, fileComplaint, reportMissed, startRoute, addNotif, markNotifsRead,
    bookPickup, cancelPickup, handoverPickup, bookSale, requestCallback, resetMyDemo,
    // staff
    staffSnapshot, staffEvidence, staffSetStep, staffSetSpot, staffPickup, staffSale, staffCallback, staffResetDemo,
    // shared
    spotContext, tick, ensureSeeded, seedShared
  };
}

return {createService, KTError, ACTIVE_PICKUP, CB_CATS, PUBLIC_CATS, norm};
});
