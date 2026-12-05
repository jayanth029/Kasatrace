/* KasaTrace data layer for the browser.
   At start it picks one backend, and the app and staff panel use the same calls on all three:
     claude  the Claude-hosted page: Claude's database (db), photo storage (assets) and sign-in (user)
     server  the KasaTrace Node.js server: REST API + live updates (Server-Sent Events)
     local   this browser only (localStorage): GitHub Pages, or index.html opened directly
   In "claude" and "local" mode the shared service layer (shared/service.js) runs right here in the page. */
(function(){
'use strict';
const SEED = window.KTSeed, SVC = window.KTService;
const ACTIVE = SVC.ACTIVE_PICKUP;
const clone = v => v == null ? v : JSON.parse(JSON.stringify(v));
const wait = ms => new Promise(r => setTimeout(r, ms));
const norm = SVC.norm;
const tabId = 't' + Math.random().toString(36).slice(2, 10);
const err = (code, message) => Object.assign(new Error(message || code), {code});
function toDataURL(blob){
  if (!blob || typeof blob === 'string') return Promise.resolve(blob || null);
  return new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => res(null); r.readAsDataURL(blob); });
}

/* ================= this browser (localStorage) ================= */
function LocalStore(){
  const KEY = 'kasatrace-db-v1', PKEY = 'kasatrace-photos-v1';
  const empty = () => ({meta: {}, counters: {complaint: 450}, users: {}, complaints: {}, evidence: {}, spots: {}, reports: {}, missed: {}, alerts: {},
    routes: {}, pickups: {}, sales: {}, callbacks: {}, notifs: {}});
  let D = empty();
  const load = () => { try { const j = JSON.parse(localStorage.getItem(KEY) || 'null'); D = j ? Object.assign(empty(), j) : empty(); } catch (e) { D = empty(); } return D; };
  const listeners = new Set();
  let ping = null;
  function commit(){
    try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e) { console.warn('KasaTrace: this browser\'s storage is full', e); }
    clearTimeout(ping); ping = setTimeout(() => listeners.forEach(f => f('local')), 40);
  }
  window.addEventListener('storage', e => { if (e.key === KEY) listeners.forEach(f => f('other-tab')); });
  const R = fn => async (...a) => clone(fn(load(), ...a));                       // read
  const W = fn => async (...a) => { load(); const r = fn(D, ...a); commit(); return clone(r); };   // write
  const vals = o => Object.values(o);
  const byDesc = k => (a, b) => (b[k] || 0) - (a[k] || 0);
  const photos = () => { try { return JSON.parse(localStorage.getItem(PKEY) || '{}'); } catch (e) { return {}; } };
  return {
    kind: 'local',
    watch(scope, f){ listeners.add(f); return () => listeners.delete(f); },
    getMeta: R((d, k) => d.meta[k] == null ? null : d.meta[k]),
    setMeta: W((d, k, v) => { d.meta[k] = v; }),
    nextId: W((d, kind) => (d.counters[kind] = (d.counters[kind] || 0) + 1)),
    claim: async () => true,
    getUser: R((d, id) => d.users[id] || null),
    findUserByPhone: R((d, phone) => vals(d.users).find(u => u.phone === phone) || null),
    saveUser: W((d, u) => { d.users[u.id] = clone(u); return u; }),
    listUsers: R((d, f) => vals(d.users).filter(u => !f || !f.streetKey || (u.streetKey || norm(u.street)) === f.streetKey)),
    getComplaint: R((d, id) => d.complaints[id] || null),
    saveComplaint: W((d, c) => { d.complaints[c.id] = clone(c); return c; }),
    listComplaints: R((d, f) => { f = f || {}; return vals(d.complaints).filter(c => (!f.uid || c.uid === f.uid) && (!f.since || c.filedAt >= f.since)).sort(byDesc('filedAt')).slice(0, f.limit || 500); }),
    saveEvidence: W((d, e) => { d.evidence[e.cid] = clone(e); }),
    getEvidence: R((d, cid) => d.evidence[cid] || null),
    listEvidence: R((d, uid) => vals(d.evidence).filter(e => e.uid === uid)),
    async putPhoto(blob){
      const url = await toDataURL(blob); if (!url || url.length > 700000) return null;
      const id = 'ph_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const P = photos(); P[id] = url;
      const keys = Object.keys(P); while (keys.length > 10) delete P[keys.shift()];
      try { localStorage.setItem(PKEY, JSON.stringify(P)); return id; } catch (e) { return null; }
    },
    async photoUrl(id){ return photos()[id] || null; },
    getSpot: R((d, id) => d.spots[id] || null),
    listSpots: R(d => vals(d.spots)),
    saveSpot: W((d, s) => { d.spots[s.id] = clone(s); return s; }),
    addSpotReport: W((d, r) => { d.reports[r.id] = clone(r); }),
    listSpotReports: R((d, f) => vals(d.reports).filter(r => r.at >= (f.since || 0) && (!f.spotId || r.spotId === f.spotId))),
    addMissed: W((d, m) => { d.missed[m.id] = clone(m); }),
    listMissed: R((d, f) => vals(d.missed).filter(m => m.day === f.day && m.streetKey === f.streetKey)),
    getAlert: R((d, day, sk) => d.alerts[day + '|' + sk] || null),
    saveAlert: W((d, a) => { d.alerts[a.day + '|' + a.streetKey] = clone(a); }),
    listAlerts: R((d, f) => vals(d.alerts).filter(a => a.day === f.day)),
    getRoute: R((d, day) => d.routes[day] || null),
    saveRoute: W((d, r) => { d.routes[r.day] = clone(r); return r; }),
    getPickup: R((d, id) => d.pickups[id] || null),
    savePickup: W((d, p) => { d.pickups[p.id] = clone(p); return p; }),
    listPickups: R((d, f) => { f = f || {}; return vals(d.pickups).filter(p => (!f.uid || p.uid === f.uid) && (!f.active || ACTIVE.includes(p.status))).sort(byDesc('createdAt')).slice(0, f.limit || 300); }),
    getSale: R((d, id) => d.sales[id] || null),
    saveSale: W((d, s) => { d.sales[s.id] = clone(s); return s; }),
    listSales: R((d, f) => vals(d.sales).filter(s => !f || !f.uid || s.uid === f.uid).sort(byDesc('createdAt')).slice(0, (f && f.limit) || 300)),
    getCallback: R((d, id) => d.callbacks[id] || null),
    saveCallback: W((d, c) => { d.callbacks[c.id] = clone(c); return c; }),
    listCallbacks: R((d, f) => vals(d.callbacks).filter(c => !f || !f.uid || c.uid === f.uid).sort(byDesc('createdAt')).slice(0, (f && f.limit) || 300)),
    addNotif: W((d, uid, n) => { const L = d.notifs[uid] || (d.notifs[uid] = []); if (n.key && L.some(x => x.key === n.key)) return n; L.push(clone(n)); L.sort(byDesc('at')); d.notifs[uid] = L.slice(0, 60); return n; }),
    listNotifs: R((d, uid, n) => (d.notifs[uid] || []).slice().sort(byDesc('at')).slice(0, n || 30)),
    markNotifsRead: W((d, uid) => { (d.notifs[uid] || []).forEach(x => { x.read = true; }); }),
    hasNotifKey: R((d, uid, key) => (d.notifs[uid] || []).some(x => x.key === key)),
    deleteUserData: W((d, uid) => {
      ['complaints', 'pickups', 'sales', 'callbacks', 'missed', 'evidence'].forEach(k => { Object.keys(d[k]).forEach(id => { if (d[k][id].uid === uid) delete d[k][id]; }); });
      delete d.notifs[uid];
    }),
    clearShared: W((d, scope) => {
      d.reports = {}; d.missed = {}; d.alerts = {}; d.routes = {};
      if (scope === 'all'){ d.complaints = {}; d.evidence = {}; d.pickups = {}; d.sales = {}; d.callbacks = {}; d.notifs = {}; try { localStorage.removeItem(PKEY); } catch (e) {} }
    })
  };
}

/* ================= Claude's database (Claude-hosted page) ================= */
function ClaudeStore(db, assets){
  const Col = p => db.collection(p), Doc = p => db.doc(p);
  const seg = s => String(s).replace(/[^A-Za-z0-9_\-.~:@+]/g, '-').replace(/^\.+$/, 'x').slice(0, 180) || 'x';
  const val = s => s && s.exists ? clone(s.data()) : null;
  const docs = qs => qs.docs.filter(d => d.exists).map(d => clone(d.data()));
  const put = (path, obj) => Doc(path).set(clone(obj));
  async function retry(fn){ try { return await fn(); } catch (e) { if (e && e.code === 'unavailable'){ await wait(400 + Math.random() * 600); return fn(); } throw e; } }
  async function wipe(q, path){ const s = await q.get(); for (const d of s.docs) await retry(() => Doc(path + '/' + d.id).delete()); }
  let adds = 0;
  return {
    kind: 'claude',
    async getMeta(k){ const v = val(await Doc('meta/' + seg(k)).get()); return v ? v.value : null; },
    setMeta: (k, v) => put('meta/' + seg(k), {value: v}),
    async nextId(kind){
      const ref = Doc('counters/' + seg(kind));
      for (let i = 0; i < 6; i++){
        let r = null;
        try { r = await ref.acquire({holder: tabId, ttlMs: 4000}); } catch (e) { break; }
        if (r && r.acquired){
          const cur = val(await ref.get());
          const v = ((cur && cur.value) || (kind === 'complaint' ? 450 : 0)) + 1;
          await ref.set({value: v});
          return v;
        }
        await wait(250 + Math.random() * 400);
      }
      return 5000 + Math.floor(Math.random() * 4999);
    },
    async claim(key){ try { const r = await Doc('locks/' + seg(key)).acquire({holder: tabId, ttlMs: 8000}); return !!(r && r.acquired); } catch (e) { return true; } },
    async getUser(id){ return val(await Doc('profiles/' + id).get()); },
    async findUserByPhone(){ return null; },
    async saveUser(u){ await put('profiles/' + u.id, u); return u; },
    async listUsers(f){ let q = Col('profiles'); if (f && f.streetKey) q = q.where('streetKey', '==', f.streetKey); return docs(await q.limit(500).get()); },
    async getComplaint(id){ return val(await Doc('complaints/' + seg(id)).get()); },
    async saveComplaint(c){ await put('complaints/' + seg(c.id), c); return c; },
    async listComplaints(f){
      f = f || {}; let q = Col('complaints');
      if (f.uid) q = q.where('uid', '==', f.uid);
      if (f.since) q = q.where('filedAt', '>=', f.since);
      return docs(await q.orderBy('filedAt', 'desc').limit(Math.min(1000, f.limit || 500)).get());
    },
    saveEvidence: e => put('evidence/' + e.uid + '/items/' + seg(e.cid), e),
    async getEvidence(cid, uid){ return val(await Doc('evidence/' + uid + '/items/' + seg(cid)).get()); },
    async listEvidence(uid){ try { return docs(await Col('evidence/' + uid + '/items').get()); } catch (e) { return []; } },
    async putPhoto(blob){ if (!assets || !blob || typeof blob === 'string') return null; try { return (await assets.upload(blob)).id; } catch (e) { return null; } },
    async photoUrl(id){ return '/_blob/' + id; },
    async getSpot(id){ return val(await Doc('spots/' + seg(id)).get()); },
    async listSpots(){ return docs(await Col('spots').get()); },
    async saveSpot(s){ await put('spots/' + seg(s.id), s); return s; },
    addSpotReport: r => put('spot_reports/' + seg(r.id), r),
    async listSpotReports(f){ let q = Col('spot_reports').where('at', '>=', f.since || 0); if (f.spotId) q = q.where('spotId', '==', f.spotId); return docs(await q.limit(1000).get()); },
    addMissed: m => put('missed/' + seg(m.id), m),
    async listMissed(f){ return docs(await Col('missed').where('day', '==', f.day).where('streetKey', '==', f.streetKey).get()); },
    async getAlert(day, sk){ return val(await Doc('missed_alerts/' + seg(day + '_' + sk)).get()); },
    saveAlert: a => put('missed_alerts/' + seg(a.day + '_' + a.streetKey), a),
    async listAlerts(f){ return docs(await Col('missed_alerts').where('day', '==', f.day).get()); },
    async getRoute(day){ return val(await Doc('routes/' + seg(day)).get()); },
    async saveRoute(r){ await put('routes/' + seg(r.day), r); return r; },
    async getPickup(id){ return val(await Doc('pickups/' + seg(id)).get()); },
    async savePickup(p){ await put('pickups/' + seg(p.id), p); return p; },
    async listPickups(f){
      f = f || {}; let q = Col('pickups');
      if (f.uid) q = q.where('uid', '==', f.uid);
      if (f.active) q = q.where('status', 'in', ACTIVE);
      return docs(await q.orderBy('createdAt', 'desc').limit(Math.min(1000, f.limit || 300)).get());
    },
    async getSale(id){ return val(await Doc('sales/' + seg(id)).get()); },
    async saveSale(s){ await put('sales/' + seg(s.id), s); return s; },
    async listSales(f){ let q = Col('sales'); if (f && f.uid) q = q.where('uid', '==', f.uid); return docs(await q.orderBy('createdAt', 'desc').limit((f && f.limit) || 300).get()); },
    async getCallback(id){ return val(await Doc('callbacks/' + seg(id)).get()); },
    async saveCallback(c){ await put('callbacks/' + seg(c.id), c); return c; },
    async listCallbacks(f){ let q = Col('callbacks'); if (f && f.uid) q = q.where('uid', '==', f.uid); return docs(await q.orderBy('createdAt', 'desc').limit((f && f.limit) || 300).get()); },
    async addNotif(uid, n){
      await put('profiles/' + uid + '/notifs/' + seg(n.id), n);
      if (++adds % 8 === 0){
        const s = await Col('profiles/' + uid + '/notifs').orderBy('at', 'desc').limit(120).get();
        for (const d of s.docs.slice(50)) await Doc('profiles/' + uid + '/notifs/' + d.id).delete();
      }
      return n;
    },
    async listNotifs(uid, n){ return docs(await Col('profiles/' + uid + '/notifs').orderBy('at', 'desc').limit(n || 30).get()); },
    async markNotifsRead(uid){ const s = await Col('profiles/' + uid + '/notifs').where('read', '==', false).get(); for (const d of s.docs) await retry(() => Doc('profiles/' + uid + '/notifs/' + d.id).update({read: true})); },
    async hasNotifKey(uid, key){ return !(await Col('profiles/' + uid + '/notifs').where('key', '==', key).limit(1).get()).empty; },
    async deleteUserData(uid){
      for (const c of ['complaints', 'pickups', 'sales', 'callbacks', 'missed']) await wipe(Col(c).where('uid', '==', uid), c);
      await wipe(Col('evidence/' + uid + '/items'), 'evidence/' + uid + '/items');
      await wipe(Col('profiles/' + uid + '/notifs'), 'profiles/' + uid + '/notifs');
    },
    async clearShared(scope){
      for (const c of ['spot_reports', 'missed', 'missed_alerts', 'routes', 'locks']) await wipe(Col(c), c);
      if (scope === 'all'){
        for (const c of ['complaints', 'pickups', 'sales', 'callbacks']) await wipe(Col(c), c);
        for (const p of await this.listUsers({})){
          await wipe(Col('profiles/' + p.id + '/notifs'), 'profiles/' + p.id + '/notifs');
          try { await wipe(Col('evidence/' + p.id + '/items'), 'evidence/' + p.id + '/items'); } catch (e) { /* evidence is written only by its citizen */ }
        }
      }
    },
    /* live updates: one listener per query, opened once */
    watch(scope, cb){
      const offs = [], t0 = Date.now(), day = SEED.dayKey(t0), since = SEED.startOfDay(t0) - 6 * SEED.DAY;
      const on = (q, topic) => { try { offs.push(q.onSnapshot(() => cb(topic), e => console.warn('KasaTrace: live updates stopped for', topic, e && e.code))); } catch (e) { console.warn(e); } };
      if (scope.uid){
        on(Doc('profiles/' + scope.uid), 'me');
        on(Col('profiles/' + scope.uid + '/notifs').orderBy('at', 'desc').limit(30), 'notif');
        on(Col('complaints').where('uid', '==', scope.uid), 'complaint');
        on(Col('pickups').where('uid', '==', scope.uid), 'pickup');
        on(Col('sales').where('uid', '==', scope.uid), 'sale');
        on(Col('complaints').where('filedAt', '>=', since), 'map');
      } else {
        on(Col('complaints').orderBy('filedAt', 'desc').limit(300), 'complaint');
        on(Col('pickups').orderBy('createdAt', 'desc').limit(150), 'pickup');
        on(Col('sales').orderBy('createdAt', 'desc').limit(150), 'sale');
        on(Col('callbacks').orderBy('createdAt', 'desc').limit(150), 'callback');
        on(Col('profiles'), 'users');
      }
      on(Doc('routes/' + day), 'route');
      on(Col('missed').where('day', '==', day), 'missed');
      on(Col('missed_alerts').where('day', '==', day), 'missed');
      on(Col('spots'), 'spots');
      on(Col('spot_reports').where('at', '>=', since), 'spots');
      return () => offs.forEach(f => { try { f(); } catch (e) {} });
    }
  };
}

/* ================= service running in this page (claude / local) ================= */
function InPage(store, mode, who){
  const svc = SVC.createService(store, {demo: true});
  const SKEY = 'kasatrace-session-v1';
  let uid = mode === 'claude' ? null : (() => { try { return JSON.parse(localStorage.getItem(SKEY) || 'null'); } catch (e) { return null; } })();
  let staff = mode === 'claude' ? !!who.canEdit : (() => { try { return sessionStorage.getItem('kasatrace-staff') === '1'; } catch (e) { return false; } })();
  if (mode === 'claude') uid = who.uid;
  const C = () => ({uid});
  const Sx = () => ({staff});
  const setUid = v => { uid = v; if (mode !== 'claude'){ try { if (v) localStorage.setItem(SKEY, JSON.stringify(v)); else localStorage.removeItem(SKEY); } catch (e) {} } };
  return {
    svc, store,
    async requestOtp(phone){ if (String(phone).replace(/\D/g, '').length !== 10) throw err('phone'); return {sent: true, demo: true}; },
    async verifyOtp(phone, otp){
      if (String(otp || '').trim() !== '1234') throw err('otp_wrong', 'That code is not right.');
      const r = await svc.signIn({phone, uid: mode === 'claude' ? who.uid : 'L' + String(phone).replace(/\D/g, '').slice(-10)});
      setUid(r.user.id);
      return r;
    },
    async logout(){ if (mode !== 'claude') setUid(null); return {ok: true}; },
    hasSession: () => !!uid,
    bootstrap: () => svc.bootstrap(C()),
    saveProfile: p => svc.saveProfile(C(), p),
    savePrefs: p => svc.savePrefs(C(), p),
    fileComplaint: input => svc.fileComplaint(C(), input),
    reportMissed: add => svc.reportMissed(C(), {add}),
    startRoute: () => svc.startRoute(C()),
    addNotif: n => svc.addNotif(C(), n),
    markNotifsRead: () => svc.markNotifsRead(C()),
    bookPickup: input => svc.bookPickup(C(), input),
    cancelPickup: id => svc.cancelPickup(C(), {id}),
    handoverPickup: id => svc.handoverPickup(C(), {id}),
    bookSale: input => svc.bookSale(C(), input),
    requestCallback: input => svc.requestCallback(C(), input),
    resetMyDemo: () => svc.resetMyDemo(C()),
    publicMap: () => svc.publicMap(),
    tick: () => uid ? svc.tick({uid}) : Promise.resolve(false),
    watch: cb => store.watch({uid}, cb),
    /* staff */
    staffCanUse: () => mode === 'claude' ? !!who.canEdit : true,
    async staffLogin(id, pin){
      if (mode === 'claude'){ if (!who.canEdit) throw err('staff_only', 'Only the owner or editors of this page can open the staff panel.'); staff = true; return {staff: {id: 'owner', name: 'Page owner'}}; }
      if (String(id || '').trim().toLowerCase() !== 'admin' || String(pin || '') !== '4321'){ await wait(300); throw err('login', 'Wrong staff ID or PIN.'); }
      staff = true; try { sessionStorage.setItem('kasatrace-staff', '1'); } catch (e) {}
      return {staff: {id: 'admin', name: 'Ward officer (demo)'}};
    },
    async staffLogout(){ if (mode !== 'claude'){ staff = false; try { sessionStorage.removeItem('kasatrace-staff'); } catch (e) {} } return {ok: true}; },
    async staffMe(){ if (!staff) throw err('staff_only'); return {staff: mode === 'claude' ? {id: 'owner', name: 'Page owner'} : {id: 'admin', name: 'Ward officer (demo)'}}; },
    staffSnapshot: () => svc.staffSnapshot(Sx()),
    staffEvidence: id => svc.staffEvidence(Sx(), {id}),
    staffSetStep: (id, step, note) => svc.staffSetStep(Sx(), {id, step, note}),
    staffSetSpot: (id, k, cleaned) => svc.staffSetSpot(Sx(), {id, k, cleaned}),
    staffPickup: (id, action, kg) => svc.staffPickup(Sx(), {id, action, kg}),
    staffSale: (id, action, kg) => svc.staffSale(Sx(), {id, action, kg}),
    staffCallback: (id, note) => svc.staffCallback(Sx(), {id, note}),
    staffStartRoute: () => svc.startRoute(Sx()),
    staffResetDemo: scope => svc.staffResetDemo(Sx(), {scope}),
    staffTick: () => staff ? svc.tick({}) : Promise.resolve(false),
    staffWatch: cb => store.watch({}, cb),
    spotContext: id => svc.spotContext({}, {id}),
    seeded: async () => !!(await store.getMeta('seeded')) || (await store.listSpots()).length > 0
  };
}

/* ================= KasaTrace server (REST) ================= */
function Rest(health){
  async function api(method, url, body){
    let r;
    try { r = await fetch(url, {method, credentials: 'same-origin', headers: body !== undefined ? {'Content-Type': 'application/json'} : {}, body: body !== undefined ? JSON.stringify(body) : undefined}); }
    catch (e) { throw err('offline', 'Could not reach the KasaTrace server.'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(err((j.error && j.error.code) || ('http_' + r.status), (j.error && j.error.message) || 'Request failed'), {status: r.status});
    return j;
  }
  const E = encodeURIComponent;
  const withPhoto = async input => Object.assign({}, input, {photo: await toDataURL(input.photo)});
  let session = true;
  return {
    requestOtp: phone => api('POST', '/api/auth/otp', {phone}),
    verifyOtp: async (phone, otp) => { const r = await api('POST', '/api/auth/verify', {phone, otp}); session = true; return r; },
    logout: () => api('POST', '/api/auth/logout', {}),
    hasSession: () => session,
    bootstrap: () => api('GET', '/api/me/bootstrap'),
    saveProfile: p => api('PATCH', '/api/me', p),
    savePrefs: p => api('PATCH', '/api/me/prefs', p),
    fileComplaint: async input => api('POST', '/api/complaints', await withPhoto(input)),
    reportMissed: add => api('POST', '/api/missed', {add}),
    startRoute: () => api('POST', '/api/route/start', {}),
    addNotif: n => api('POST', '/api/notifications', n),
    markNotifsRead: () => api('POST', '/api/notifications/read', {}),
    bookPickup: async input => api('POST', '/api/pickups', await withPhoto(input)),
    cancelPickup: id => api('POST', '/api/pickups/' + E(id) + '/cancel', {}),
    handoverPickup: id => api('POST', '/api/pickups/' + E(id) + '/handover', {}),
    bookSale: input => api('POST', '/api/sales', input),
    requestCallback: input => api('POST', '/api/callbacks', input),
    resetMyDemo: () => api('POST', '/api/me/reset-demo', {}),
    publicMap: () => api('GET', '/api/map'),
    ai: async (kind, body) => { const b = Object.assign({}, body); if (b.image) b.image = await toDataURL(b.image); return api('POST', '/api/ai/' + kind, b); },
    tick: () => Promise.resolve(false),     // the server runs the clock
    watch(cb){
      let es = null;
      try { es = new EventSource('/api/stream'); es.onmessage = e => { try { const m = JSON.parse(e.data); if (m.topic !== 'hello') cb(m.topic); } catch (x) {} }; } catch (e) {}
      return () => { if (es) es.close(); };
    },
    staffCanUse: () => true,
    staffLogin: (id, pin) => api('POST', '/api/staff/login', {id, pin}),
    staffLogout: () => api('POST', '/api/staff/logout', {}),
    staffMe: () => api('GET', '/api/staff/me'),
    staffSnapshot: () => api('GET', '/api/staff/snapshot'),
    staffEvidence: id => api('GET', '/api/staff/complaints/' + E(id) + '/evidence'),
    staffSetStep: (id, step, note) => api('POST', '/api/staff/complaints/' + E(id) + '/step', {step, note}),
    staffSetSpot: (id, k, cleaned) => api('POST', '/api/staff/spots/' + E(id), {k, cleaned}),
    staffPickup: (id, action, kg) => api('POST', '/api/staff/pickups/' + E(id) + '/' + action, {kg}),
    staffSale: (id, action, kg) => api('POST', '/api/staff/sales/' + E(id) + '/' + action, {kg}),
    staffCallback: (id, note) => api('POST', '/api/staff/callbacks/' + E(id) + '/close', {note}),
    staffStartRoute: () => api('POST', '/api/staff/route/start', {}),
    staffResetDemo: scope => api('POST', '/api/staff/reset-demo', {scope}),
    staffTick: () => Promise.resolve(false),
    staffWatch(cb){ return this.watch(cb); },
    seeded: async () => true,
    health
  };
}

/* ================= start-up: pick the backend ================= */
const KTData = {mode: 'starting', label: '', ai: false, api: null, who: null};
async function useCap(C, n){ try { return await Promise.resolve(C.use(n)); } catch (e) { return null; } }
KTData.ready = (async () => {
  const C = window.claude;
  if (C && typeof C.use === 'function'){
    const [db, user, assets] = await Promise.all([useCap(C, 'db'), useCap(C, 'user'), useCap(C, 'assets')]);
    let uid = null, canEdit = false, canWrite = null;
    if (db && user){
      try { uid = await user.id(); } catch (e) {}
      try { canEdit = !!(await user.canEdit()); } catch (e) {}
      try { canWrite = typeof user.can === 'function' ? await user.can('data.write') : null; } catch (e) {}
    }
    // A visitor who may only view this page (e.g. a judge with the link) gets the full demo in their own browser instead.
    if (db && uid && (canWrite !== false || canEdit)){
      KTData.mode = 'claude'; KTData.label = 'Claude database (shared, live)';
      KTData.who = {uid, canEdit};
      KTData.api = InPage(ClaudeStore(db, assets), 'claude', KTData.who);
      return KTData.mode;
    }
  } else if (/^https?:$/.test(location.protocol)){
    try {
      const r = await fetch('/api/health', {cache: 'no-store', credentials: 'same-origin'});
      const j = r.ok ? await r.json() : null;
      if (j && j.app === 'kasatrace'){
        KTData.mode = 'server'; KTData.label = 'KasaTrace server (SQLite)'; KTData.ai = !!j.ai;
        KTData.api = Rest(j);
        return KTData.mode;
      }
    } catch (e) {}
  }
  KTData.mode = 'local'; KTData.label = C && typeof C.use === 'function' ? 'This browser only (view-only visitor)' : 'This browser only';
  const st = LocalStore();
  KTData.api = InPage(st, 'local', {});
  await KTData.api.svc.ensureSeeded();
  return KTData.mode;
})().catch(e => { console.error('KasaTrace: could not start the data layer', e); KTData.mode = 'local'; KTData.api = InPage(LocalStore(), 'local', {}); return 'local'; });

/** Call any data operation once the backend is ready. */
KTData.call = async (name, ...args) => { await KTData.ready; const f = KTData.api[name]; if (typeof f !== 'function') throw err('na', 'Not available here.'); return f.apply(KTData.api, args); };
window.KTData = KTData;
})();
