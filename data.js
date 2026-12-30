/* KasaTrace data layer for the browser.
   At start it picks one backend; the citizen and staff versions make the same calls on all three:
     server  the KasaTrace Node.js server: REST API, live updates (Server-Sent Events, or polling where a link buffers them)
     claude  the Claude-hosted page: Claude's database (db), photo storage (assets) and sign-in (user)
     local   this browser only (localStorage): index.html opened directly, or a static host
   In "claude" and "local" mode the shared service layer (shared/service.js) runs right here in the page. */
(function(){
'use strict';
const SEED = window.KTSeed, SVC = window.KTService;
const ACTIVE = SVC.ACTIVE_PICKUP;
const clone = v => v == null ? v : JSON.parse(JSON.stringify(v));
const wait = ms => new Promise(r => setTimeout(r, ms));
const norm = SVC.norm;
const tabId = 't' + Math.random().toString(36).slice(2, 10);
const err = (code, message, status) => Object.assign(new Error(message || code), {code, status});
function toDataURL(blob){
  if (!blob || typeof blob === 'string') return Promise.resolve(blob || null);
  return new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => res(null); r.readAsDataURL(blob); });
}
async function toBlob(v){
  if (!v) return null;
  if (typeof v !== 'string') return v;
  const m = /^data:([^;,]+);base64,(.*)$/.exec(v); if (!m) return null;
  const bin = atob(m[2]), a = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
  return new Blob([a], {type: m[1]});
}
/* A photo small enough for one database document (the Claude database refuses large ones), as a JPEG data URL */
async function photoForDoc(blob, maxChars){
  let bmp = null;
  try { bmp = await createImageBitmap(blob); } catch (e) { bmp = null; }
  if (!bmp){ const s = await toDataURL(blob); return typeof s === 'string' && s.length <= maxChars && /^data:image\//.test(s) ? s : null; }
  try {
    for (const side of [1280, 1024, 860, 720, 560]){
      const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
      for (const q of [0.8, 0.66]){ const s = c.toDataURL('image/jpeg', q); if (s.length <= maxChars) return s; }
    }
    return null;
  } finally { try { if (bmp.close) bmp.close(); } catch (e) {} }
}

/* PINs for staff accounts kept in this browser or in Claude's database: salted SHA-256 */
async function sha256hex(s){
  if (!(window.crypto && crypto.subtle)) return null;
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
}
const pagePins = {
  async hash(pin){
    const salt = Array.from(crypto.getRandomValues(new Uint8Array(8))).map(x => x.toString(16).padStart(2, '0')).join('');
    const h = await sha256hex(salt + ':' + pin);
    return h ? 'sha256:' + salt + ':' + h : 'plain:' + pin;
  },
  async check(pin, stored){
    const [k, a, b] = String(stored || '').split(':');
    if (k === 'sha256') return (await sha256hex(a + ':' + pin)) === b;
    if (k === 'plain') return a === String(pin);
    return false;
  }
};

/* ================= this browser (localStorage) ================= */
function LocalStore(){
  const KEY = 'kasatrace-db-v2', PKEY = 'kasatrace-photos-v2';
  const empty = () => ({meta: {}, counters: {complaint: 450}, users: {}, staff: {}, complaints: {}, evidence: {}, spots: {}, reports: {}, missed: {}, alerts: {},
    routes: {}, runs: {}, vehicles: {}, trail: {}, pickups: {}, sales: {}, callbacks: {}, notifs: {}, notices: {}});
  let D = empty();
  const load = () => { try { const j = JSON.parse(localStorage.getItem(KEY) || 'null'); D = j ? Object.assign(empty(), j) : empty(); } catch (e) { D = empty(); } return D; };
  const listeners = new Set();
  let ping = null;
  function commit(){
    try { localStorage.setItem(KEY, JSON.stringify(D)); } catch (e) { console.warn('KasaTrace: this browser\'s storage is full', e); }
    clearTimeout(ping); ping = setTimeout(() => listeners.forEach(f => f('local')), 40);
  }
  window.addEventListener('storage', e => { if (e.key === KEY) listeners.forEach(f => f('other-tab')); });
  const R = fn => async (...a) => clone(fn(load(), ...a));                                         // read
  const W = fn => async (...a) => { load(); const r = fn(D, ...a); commit(); return clone(r); };   // write
  const vals = o => Object.values(o);
  const byDesc = k => (a, b) => (b[k] || 0) - (a[k] || 0);
  const photos = () => { try { return JSON.parse(localStorage.getItem(PKEY) || '{}'); } catch (e) { return {}; } };
  try { localStorage.removeItem('kasatrace-db-v1'); localStorage.removeItem('kasatrace-photos-v1'); localStorage.removeItem('kasatrace-session-v1'); } catch (e) {}
  return {
    kind: 'local',
    watch(scope, f){ listeners.add(f); return () => listeners.delete(f); },
    getMeta: R((d, k) => d.meta[k] == null ? null : d.meta[k]),
    setMeta: W((d, k, v) => { d.meta[k] = v; }),
    nextId: W((d, kind) => (d.counters[kind] = (d.counters[kind] || 0) + 1)),
    claim: async () => true,
    getUser: R((d, id) => d.users[id] || null),
    findUserByPhone: R((d, phone) => vals(d.users).find(u => u.phone === phone) || null),
    saveUser: W((d, u) => { u.streetKey = norm(u.street); d.users[u.id] = clone(u); return u; }),
    listUsers: R((d, f) => vals(d.users).filter(u => (!f || !f.streetKey || norm(u.street) === f.streetKey) && (!f || !f.routeId || u.routeId === f.routeId)).sort(byDesc('createdAt'))),
    getStaff: R((d, id) => d.staff[id] || null),
    listStaff: R(d => vals(d.staff)),
    saveStaff: W((d, s) => { d.staff[s.id] = clone(s); return s; }),
    getComplaint: R((d, id) => d.complaints[id] || null),
    saveComplaint: W((d, c) => { d.complaints[c.id] = clone(c); return c; }),
    listComplaints: R((d, f) => { f = f || {}; return vals(d.complaints).filter(c => (!f.uid || c.uid === f.uid) && (!f.since || c.filedAt >= f.since)).sort(byDesc('filedAt')).slice(0, f.limit || 500); }),
    saveEvidence: W((d, e) => { d.evidence[e.cid] = clone(e); }),
    getEvidence: R((d, cid) => d.evidence[cid] || null),
    listEvidence: R((d, uid) => vals(d.evidence).filter(e => e.uid === uid)),
    async putPhoto(data, meta){
      const url = await toDataURL(data); if (!url || !/^data:image\//.test(url) || url.length > 900000) return null;
      const id = 'ph_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const P = photos(); P[id] = {url, kind: (meta && meta.kind) || 'proof'};
      const keys = Object.keys(P);   // this browser keeps the newest 12 photos
      while (keys.length > 12) delete P[keys.shift()];
      try { localStorage.setItem(PKEY, JSON.stringify(P)); return id; } catch (e) { return null; }
    },
    async photoUrl(id){ const p = photos()[id]; return p ? (p.url || p) : null; },
    async deletePhoto(id){ const P = photos(); if (P[id]){ delete P[id]; try { localStorage.setItem(PKEY, JSON.stringify(P)); } catch (e) { return false; } } return true; },
    getSpot: R((d, id) => d.spots[id] || null),
    listSpots: R(d => vals(d.spots)),
    saveSpot: W((d, s) => { d.spots[s.id] = clone(s); return s; }),
    deleteSpot: W((d, id) => { delete d.spots[id]; vals(d.complaints).forEach(c => { if (c.spotId === id) c.spotId = null; }); }),
    addSpotReport: W((d, r) => { d.reports[r.id] = clone(r); }),
    listSpotReports: R((d, f) => vals(d.reports).filter(r => r.at >= (f.since || 0) && (!f.spotId || r.spotId === f.spotId))),
    addMissed: W((d, m) => { d.missed[m.id] = clone(m); }),
    listMissed: R((d, f) => vals(d.missed).filter(m => f.since ? m.day >= f.since : m.day === f.day && m.streetKey === f.streetKey)),
    getAlert: R((d, day, sk) => d.alerts[day + '|' + sk] || null),
    saveAlert: W((d, a) => { d.alerts[a.day + '|' + a.streetKey] = clone(a); }),
    listAlerts: R((d, f) => vals(d.alerts).filter(a => f.since ? a.day >= f.since : a.day === f.day)),
    listVehicles: R(d => vals(d.vehicles).sort((a, b) => a.vehicleNo.localeCompare(b.vehicleNo))),
    getVehicle: R((d, no) => d.vehicles[no] || null),
    saveVehicle: W((d, v) => { d.vehicles[v.vehicleNo] = clone(v); return v; }),
    deleteVehicle: W((d, no) => { delete d.vehicles[no]; delete d.trail[no]; vals(d.routes).forEach(r => { if (r.vehicleNo === no) r.vehicleNo = null; }); vals(d.staff).forEach(s => { if (s.vehicleNo === no) s.vehicleNo = null; }); }),
    savePosition: W((d, no, pos) => { if (d.vehicles[no]) d.vehicles[no].pos = clone(pos); const L = d.trail[no] || (d.trail[no] = []); L.push({at: pos.at, lat: pos.lat, lng: pos.lng}); d.trail[no] = L.slice(-600); }),
    listTrail: R((d, no, since) => (d.trail[no] || []).filter(p => p.at >= (since || 0))),
    listRoutes: R(d => vals(d.routes).filter(r => r.active !== false).sort((a, b) => a.name.localeCompare(b.name))),
    getRouteDef: R((d, id) => d.routes[id] || null),
    saveRouteDef: W((d, r) => { d.routes[r.id] = clone(r); return r; }),
    deleteRouteDef: W((d, id) => { delete d.routes[id]; vals(d.vehicles).forEach(v => { if (v.routeId === id) v.routeId = null; }); }),
    getRun: R((d, day, routeId) => d.runs[day + '|' + routeId] || null),
    listRuns: R((d, day) => vals(d.runs).filter(r => r.day === day)),
    saveRun: W((d, r) => { d.runs[r.day + '|' + r.routeId] = clone(r); return r; }),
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
    addNotice: W((d, n) => { d.notices[n.id] = clone(n); }),
    listNotices: R((d, n) => vals(d.notices).sort(byDesc('at')).slice(0, n || 30)),
    deleteUserData: W((d, uid) => {
      ['complaints', 'pickups', 'sales', 'callbacks', 'missed', 'evidence'].forEach(k => { Object.keys(d[k]).forEach(id => { if (d[k][id].uid === uid) delete d[k][id]; }); });
      delete d.notifs[uid];
    }),
    clearShared: W((d, scope) => {
      d.reports = {}; d.missed = {}; d.alerts = {}; d.runs = {};
      if (scope === 'all'){
        d.complaints = {}; d.evidence = {}; d.pickups = {}; d.sales = {}; d.callbacks = {}; d.notifs = {}; d.notices = {}; d.trail = {};
        try { localStorage.setItem(PKEY, '{}'); } catch (e) {}
      }
    })
  };
}

/* ================= Claude's database (the Claude-hosted page) ================= */
function ClaudeStore(db, assets){
  const Col = p => db.collection(p), Doc = p => db.doc(p);
  const seg = s => String(s).replace(/[^A-Za-z0-9_\-.~:@+]/g, '-').replace(/^\.+$/, 'x').slice(0, 180) || 'x';
  const val = s => s && s.exists ? clone(s.data()) : null;
  const docs = qs => qs.docs.filter(d => d.exists).map(d => clone(d.data()));
  const put = (path, obj) => Doc(path).set(clone(obj));
  async function retry(fn){ try { return await fn(); } catch (e) { if (e && e.code === 'unavailable'){ await wait(400 + Math.random() * 600); return fn(); } throw e; } }
  async function wipe(q, path){ const s = await q.get(); for (const d of s.docs) await retry(() => Doc(path + '/' + d.id).delete()); }
  const quiet = async (fn, d) => { try { return await fn(); } catch (e) { return d; } };   // reads a visitor may not be allowed to make
  let adds = 0;
  const S = {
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
    async getUser(id){ return quiet(async () => val(await Doc('profiles/' + seg(id)).get()), null); },
    async findUserByPhone(phone){ return quiet(async () => docs(await Col('profiles').where('phone', '==', phone).limit(1).get())[0] || null, null); },
    async saveUser(u){ u.streetKey = norm(u.street); await put('profiles/' + seg(u.id), u); return u; },
    async listUsers(f){
      f = f || {};
      return quiet(async () => {
        let q = Col('profiles');
        if (f.streetKey) q = q.where('streetKey', '==', f.streetKey);
        if (f.routeId) q = q.where('routeId', '==', f.routeId);
        return docs(await q.limit(500).get());
      }, []);
    },
    async getStaff(id){ return quiet(async () => val(await Doc('staff/' + seg(id)).get()), null); },
    async listStaff(){ return quiet(async () => docs(await Col('staff').get()), []); },
    async saveStaff(s){ await put('staff/' + seg(s.id), s); return s; },
    async getComplaint(id){ return val(await Doc('complaints/' + seg(id)).get()); },
    async saveComplaint(c){ await put('complaints/' + seg(c.id), c); return c; },
    async listComplaints(f){
      f = f || {}; let q = Col('complaints');
      if (f.uid) q = q.where('uid', '==', f.uid);
      if (f.since) q = q.where('filedAt', '>=', f.since);
      return docs(await q.orderBy('filedAt', 'desc').limit(Math.min(1000, f.limit || 500)).get());
    },
    saveEvidence: e => put('evidence/' + seg(e.uid) + '/items/' + seg(e.cid), e),
    async getEvidence(cid, uid){ return quiet(async () => val(await Doc('evidence/' + seg(uid) + '/items/' + seg(cid)).get()), null); },
    async listEvidence(uid){ return quiet(async () => docs(await Col('evidence/' + seg(uid) + '/items').get()), []); },
    async putPhoto(data, meta){
      const b = await toBlob(data); if (!b) return null;
      if (assets){ try { return (await assets.upload(b)).id; } catch (e) { /* keep a copy in the database instead */ } }
      // Visitors may not upload files on this page. Their photo goes into the database, under their own id:
      // only they and the page's owner and editors (the ward office) can open it.
      if (!meta || !meta.uid) return null;
      const small = await photoForDoc(b, 190000); if (!small) return null;
      const owner = seg(meta.uid), pid = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
      try { await put('photos/' + owner + '/items/' + pid, {data: small, kind: String(meta.kind || ''), ref: String(meta.ref || ''), at: Date.now()}); }
      catch (e){ console.warn('KasaTrace: the photo could not be saved', e && e.code); return null; }
      return 'db~' + owner + '~' + pid;
    },
    async photoUrl(id){
      const m = /^db~([^~/]+)~([^~/]+)$/.exec(String(id || ''));
      if (!m) return '/_blob/' + id;
      const d = await quiet(async () => val(await Doc('photos/' + m[1] + '/items/' + m[2]).get()), null);
      if (!d || typeof d.data !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/.test(d.data)) return null;
      const blob = await toBlob(d.data);
      return blob ? URL.createObjectURL(blob) : null;
    },
    /** true once the photo is gone; false when this person may not delete it */
    async deletePhoto(id){
      const m = /^db~([^~/]+)~([^~/]+)$/.exec(String(id || ''));
      try {
        if (m) await Doc('photos/' + m[1] + '/items/' + m[2]).delete();
        else if (assets) await assets.delete(id);
        else return false;
        return true;
      } catch (e){ return !!(e && /not.?found/i.test(String(e.code || '') + ' ' + String(e.message || ''))); }
    },
    async getSpot(id){ return val(await Doc('spots/' + seg(id)).get()); },
    async listSpots(){ return docs(await Col('spots').get()); },
    async saveSpot(s){ await put('spots/' + seg(s.id), s); return s; },
    async deleteSpot(id){ await Doc('spots/' + seg(id)).delete(); },
    addSpotReport: r => put('spot_reports/' + seg(r.id), r),
    async listSpotReports(f){ let q = Col('spot_reports').where('at', '>=', f.since || 0); if (f.spotId) q = q.where('spotId', '==', f.spotId); return docs(await q.limit(1000).get()); },
    addMissed: m => put('missed/' + seg(m.id), m),
    async listMissed(f){ return docs(await (f.since ? Col('missed').where('day', '>=', f.since).limit(1000) : Col('missed').where('day', '==', f.day).where('streetKey', '==', f.streetKey)).get()); },
    async getAlert(day, sk){ return val(await Doc('missed_alerts/' + seg(day + '_' + sk)).get()); },
    saveAlert: a => put('missed_alerts/' + seg(a.day + '_' + a.streetKey), a),
    async listAlerts(f){ return docs(await Col('missed_alerts').where('day', f.since ? '>=' : '==', f.since || f.day).get()); },
    async listVehicles(){ return docs(await Col('vehicles').get()).sort((a, b) => a.vehicleNo.localeCompare(b.vehicleNo)); },
    async getVehicle(no){ return val(await Doc('vehicles/' + seg(no)).get()); },
    async saveVehicle(v){ await put('vehicles/' + seg(v.vehicleNo), v); return v; },
    async deleteVehicle(no){
      for (const r of await S.listRoutes()) if (r.vehicleNo === no){ r.vehicleNo = null; await S.saveRouteDef(r); }
      for (const s of await S.listStaff()) if (s.vehicleNo === no){ s.vehicleNo = null; await S.saveStaff(s); }
      await Doc('vehicles/' + seg(no)).delete();
    },
    async savePosition(no, pos){ await Doc('vehicles/' + seg(no)).update({pos: clone(pos)}); await put('positions/' + seg(no + '_' + pos.at), {vehicleNo: no, at: pos.at, lat: pos.lat, lng: pos.lng}); },
    async listTrail(no, since){ return docs(await Col('positions').where('vehicleNo', '==', no).where('at', '>=', since || 0).limit(1000).get()).sort((a, b) => a.at - b.at); },
    async listRoutes(){ return docs(await Col('route_defs').get()).filter(r => r.active !== false).sort((a, b) => a.name.localeCompare(b.name)); },
    async getRouteDef(id){ return val(await Doc('route_defs/' + seg(id)).get()); },
    async saveRouteDef(r){ await put('route_defs/' + seg(r.id), r); return r; },
    async deleteRouteDef(id){
      for (const v of await S.listVehicles()) if (v.routeId === id){ v.routeId = null; await S.saveVehicle(v); }
      await Doc('route_defs/' + seg(id)).delete();
    },
    async getRun(day, routeId){ return val(await Doc('runs/' + seg(day + '_' + routeId)).get()); },
    async listRuns(day){ return docs(await Col('runs').where('day', '==', day).get()); },
    async saveRun(r){ await put('runs/' + seg(r.day + '_' + r.routeId), r); return r; },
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
      await put('profiles/' + seg(uid) + '/notifs/' + seg(n.id), n);
      if (++adds % 8 === 0){
        const s = await Col('profiles/' + seg(uid) + '/notifs').orderBy('at', 'desc').limit(120).get();
        for (const d of s.docs.slice(50)) await Doc('profiles/' + seg(uid) + '/notifs/' + d.id).delete();
      }
      return n;
    },
    async listNotifs(uid, n){ return docs(await Col('profiles/' + seg(uid) + '/notifs').orderBy('at', 'desc').limit(n || 30).get()); },
    async markNotifsRead(uid){ const s = await Col('profiles/' + seg(uid) + '/notifs').where('read', '==', false).get(); for (const d of s.docs) await retry(() => Doc('profiles/' + seg(uid) + '/notifs/' + d.id).update({read: true})); },
    async hasNotifKey(uid, key){ return !(await Col('profiles/' + seg(uid) + '/notifs').where('key', '==', key).limit(1).get()).empty; },
    addNotice: n => put('notices/' + seg(n.id), n),
    async listNotices(n){ return quiet(async () => docs(await Col('notices').orderBy('at', 'desc').limit(n || 30).get()), []); },
    async deleteUserData(uid){
      for (const c of ['complaints', 'pickups', 'sales', 'callbacks', 'missed']) await wipe(Col(c).where('uid', '==', uid), c);
      await wipe(Col('evidence/' + seg(uid) + '/items'), 'evidence/' + seg(uid) + '/items');
      await quiet(() => wipe(Col('photos/' + seg(uid) + '/items'), 'photos/' + seg(uid) + '/items'));
      await wipe(Col('profiles/' + seg(uid) + '/notifs'), 'profiles/' + seg(uid) + '/notifs');
    },
    async clearShared(scope){
      for (const c of ['spot_reports', 'missed', 'missed_alerts', 'runs', 'locks', 'routes']) await quiet(() => wipe(Col(c), c));   // "routes" held the old demo's daily runs
      if (scope === 'all'){
        for (const c of ['complaints', 'pickups', 'sales', 'callbacks', 'notices', 'positions']) await quiet(() => wipe(Col(c), c));
        for (const p of await S.listUsers({})){
          await quiet(() => wipe(Col('profiles/' + seg(p.id) + '/notifs'), 'profiles/' + seg(p.id) + '/notifs'));
          await quiet(() => wipe(Col('evidence/' + seg(p.id) + '/items'), 'evidence/' + seg(p.id) + '/items'));
          await quiet(() => wipe(Col('photos/' + seg(p.id) + '/items'), 'photos/' + seg(p.id) + '/items'));
        }
      }
    },
    /* live updates: one listener per query, opened once */
    watch(scope, cb){
      const offs = [], t0 = Date.now(), day = SEED.dayKey(t0), since = SEED.startOfDay(t0) - 6 * SEED.DAY;
      const on = (q, topic) => { try { offs.push(q.onSnapshot(() => cb(topic), e => console.warn('KasaTrace: live updates stopped for', topic, e && e.code))); } catch (e) { console.warn(e); } };
      if (scope.uid){
        on(Doc('profiles/' + seg(scope.uid)), 'me');
        on(Col('profiles/' + seg(scope.uid) + '/notifs').orderBy('at', 'desc').limit(30), 'notif');
        on(Col('complaints').where('uid', '==', scope.uid), 'complaint');
        on(Col('pickups').where('uid', '==', scope.uid), 'pickup');
        on(Col('sales').where('uid', '==', scope.uid), 'sale');
        on(Col('complaints').where('filedAt', '>=', since), 'map');
      } else {
        on(Col('complaints').orderBy('filedAt', 'desc').limit(300), 'complaint');
        on(Col('pickups').orderBy('createdAt', 'desc').limit(150), 'pickup');
        on(Col('sales').orderBy('createdAt', 'desc').limit(150), 'sale');
        on(Col('callbacks').orderBy('createdAt', 'desc').limit(150), 'callback');
        on(Col('profiles'), 'staff');
        on(Col('staff'), 'staff');
      }
      on(Col('runs').where('day', '==', day), 'route');
      on(Col('route_defs'), 'route');
      on(Col('vehicles'), 'fleet');
      on(Col('missed').where('day', '==', day), 'missed');
      on(Col('missed_alerts').where('day', '==', day), 'missed');
      on(Col('spots'), 'spots');
      on(Col('spot_reports').where('at', '>=', since), 'spots');
      return () => offs.forEach(f => { try { f(); } catch (e) {} });
    }
  };
  return S;
}

/* ================= the service running in this page (claude / local) ================= */
function InPage(store, mode, who){
  const svc = SVC.createService(store, {pins: pagePins});
  const SKEY = 'kasatrace-session-v2', STKEY = 'kasatrace-staff-v2';
  const getLS = (k, s) => { try { return JSON.parse((s || localStorage).getItem(k) || 'null'); } catch (e) { return null; } };
  const setLS = (k, v, s) => { try { if (v) (s || localStorage).setItem(k, JSON.stringify(v)); else (s || localStorage).removeItem(k); } catch (e) {} };
  let uid = mode === 'claude' ? who.uid : getLS(SKEY);
  let staffId = mode === 'claude' ? (getLS(STKEY, sessionStorage) && who.canEdit ? 'owner' : null) : getLS(STKEY, sessionStorage);
  const C = () => ({uid});
  async function Sx(){
    if (!staffId) throw err('staff_only', 'Staff login needed.', 401);
    const s = await store.getStaff(staffId);
    if (!s || !s.active){ staffId = null; setLS(STKEY, null, sessionStorage); throw err('staff_only', 'Staff login needed.', 401); }
    return {staff: true, staffId: s.id, role: s.role};
  }
  const S = name => async (...a) => svc[name](await Sx(), ...a);
  const setUid = v => { uid = v; if (mode !== 'claude') setLS(SKEY, v); };
  return {
    svc, store,
    async requestOtp(phone){ if (String(phone).replace(/\D/g, '').length !== 10) throw err('phone', 'Enter a 10-digit mobile number.'); return {sent: true}; },
    async verifyOtp(phone, otp){
      if (String(otp || '').trim() !== '1234') throw err('otp_wrong', 'That code is not right.');
      const digits = String(phone).replace(/\D/g, '').slice(-10);
      const r = await svc.signIn({phone: digits, uid: mode === 'claude' ? who.uid : 'L' + digits});
      setUid(r.user.id);
      return r;
    },
    async logout(){ if (mode !== 'claude') setUid(null); return {ok: true}; },
    hasSession: () => !!uid,
    bootstrap: () => svc.bootstrap(C()),
    track: () => svc.myTracking(C()),
    saveProfile: p => svc.saveProfile(C(), p),
    savePrefs: p => svc.savePrefs(C(), p),
    submitVerification: input => svc.submitVerification(C(), input),
    fileComplaint: input => svc.fileComplaint(C(), input),
    reportMissed: () => svc.reportMissed(C(), {}),
    addNotif: n => svc.addNotif(C(), n),
    markNotifsRead: () => svc.markNotifsRead(C()),
    bookPickup: input => svc.bookPickup(C(), input),
    cancelPickup: id => svc.cancelPickup(C(), {id}),
    handoverPickup: id => svc.handoverPickup(C(), {id}),
    bookSale: input => svc.bookSale(C(), input),
    requestCallback: input => svc.requestCallback(C(), input),
    publicMap: () => svc.publicMap(),
    tick: () => uid ? svc.tick({uid}) : Promise.resolve(false),
    watch: cb => store.watch({uid}, cb),
    /* staff */
    staffMode: mode === 'claude' ? 'owner' : 'pin',
    staffCanUse: () => mode === 'claude' ? !!who.canEdit : true,
    async staffLogin(id, pin){
      if (mode === 'claude'){
        // On the Claude-hosted page the page owner and editors use the staff version with their Claude sign-in, in any role.
        if (!who.canEdit) throw err('staff_only', 'Only the owner or editors of this page can open the staff version.', 403);
        const role = SEED.ROLES.includes(id) ? id : 'officer';
        const old = await store.getStaff('owner');
        let vehicleNo = old && old.vehicleNo;
        if (role === 'driver' && !vehicleNo){ const r = (await store.listRoutes()).find(x => x.vehicleNo); vehicleNo = r ? r.vehicleNo : null; }
        await store.saveStaff(Object.assign({}, old || {createdAt: Date.now(), pinHash: ''}, {id: 'owner', name: 'Page owner', role, phone: '', vehicleNo: role === 'driver' ? vehicleNo : (old ? old.vehicleNo : null), active: true, lastLoginAt: Date.now()}));
        staffId = 'owner'; setLS(STKEY, 'owner', sessionStorage);
        return {staff: await svc.staffMe({staff: true, staffId: 'owner', role})};
      }
      const s = await svc.staffSignIn({id, pin}).catch(async e => { await wait(300); throw e; });
      staffId = s.id; setLS(STKEY, s.id, sessionStorage);
      return {staff: s};
    },
    async staffLogout(){ staffId = null; setLS(STKEY, null, sessionStorage); return {ok: true}; },
    async staffMe(){ return {staff: await svc.staffMe(await Sx())}; },
    staffChangePin: (current, next) => S('staffChangePin')({current, next}),
    staffSnapshot: S('staffSnapshot'),
    staffFleet: S('staffFleet'),
    staffCitizens: (q, status) => S('staffCitizens')({q, status}),
    staffVerify: input => S('staffVerify')(input),
    staffEvidence: id => S('staffEvidence')({id}),
    staffSetStep: (id, step, note, photo) => S('staffSetStep')({id, step, note, photo}),
    staffAssign: (id, sid) => S('staffAssign')({id, staffId: sid}),
    staffFileForCaller: input => S('staffFileForCaller')(input),
    staffSetSpot: (id, k, cleaned, photo) => S('staffSetSpot')({id, k, cleaned, photo}),
    staffSaveSpot: input => S('staffSaveSpot')(input),
    staffDeleteSpot: id => S('staffDeleteSpot')({id}),
    staffPickup: (id, action, extra) => S('staffPickup')(Object.assign({id, action}, extra || {})),
    staffSale: (id, action, kg) => S('staffSale')({id, action, kg}),
    staffCallback: (id, note) => S('staffCallback')({id, note}),
    staffSaveVehicle: input => S('staffSaveVehicle')(input),
    staffDeleteVehicle: no => S('staffDeleteVehicle')({vehicleNo: no}),
    staffVehicleStatus: (no, status, note) => S('staffVehicleStatus')({vehicleNo: no, status, note}),
    staffReplaceVehicle: (routeId, no) => S('staffReplaceVehicle')({routeId, vehicleNo: no}),
    staffSaveRoute: input => S('staffSaveRoute')(input),
    staffDeleteRoute: id => S('staffDeleteRoute')({id}),
    staffTrailToPath: routeId => S('staffTrailToPath')({routeId}),
    driverGps: pos => S('driverGps')(pos),
    driverRun: action => S('driverRun')({action}),
    staffSaveStaff: input => S('staffSaveStaff')(input),
    staffNotice: input => S('staffNotice')(input),
    staffSettings: input => S('staffSettings')(input),
    staffRates: r => S('staffRates')({rates: r}),
    staffReset: scope => S('staffResetData')({scope}),
    staffTick: () => staffId ? svc.tick({}) : Promise.resolve(false),
    staffWatch: cb => store.watch({}, cb),
    spotContext: id => svc.spotContext({}, {id})
  };
}

/* ================= the KasaTrace server (REST) ================= */
function Rest(health){
  async function api(method, url, body){
    let r;
    try { r = await fetch(url, {method, credentials: 'same-origin', cache: 'no-store', headers: body !== undefined ? {'Content-Type': 'application/json'} : {}, body: body !== undefined ? JSON.stringify(body) : undefined}); }
    catch (e) { throw err('offline', 'Could not reach the KasaTrace server.'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw err((j.error && j.error.code) || ('http_' + r.status), (j.error && j.error.message) || 'Request failed', r.status);
    return j;
  }
  const E = encodeURIComponent;
  const withPhoto = async input => Object.assign({}, input, {photo: await toDataURL(input && input.photo)});
  /* live updates: Server-Sent Events; where a link holds the stream back (Cloudflare quick tunnels do), poll the change feed */
  function liveFeed(cb){
    let es = null, timer = null, stopped = false, hello = false, polling = false, seq = -1;
    async function poll(){
      if (stopped) return;
      try {
        const r = await api('GET', '/api/changes?since=' + Math.max(0, seq));
        if (seq >= 0) r.topics.forEach(t => cb(t));
        seq = r.seq;
      } catch (e) { /* offline for a moment: try again */ }
      timer = setTimeout(poll, document.hidden ? 8000 : 2500);
    }
    const toPolling = () => { if (polling || stopped) return; polling = true; if (es){ es.close(); es = null; } poll(); };
    try {
      es = new EventSource('/api/stream');
      es.onmessage = e => { let m = null; try { m = JSON.parse(e.data); } catch (x) { return; } if (m.topic === 'hello'){ hello = true; return; } cb(m.topic); };
      es.onerror = () => { if (!hello) toPolling(); };
    } catch (e) { toPolling(); }
    const check = setTimeout(() => { if (!hello) toPolling(); }, 4000);
    return () => { stopped = true; clearTimeout(check); clearTimeout(timer); if (es) es.close(); };
  }
  let session = true;
  return {
    requestOtp: phone => api('POST', '/api/auth/otp', {phone}),
    verifyOtp: async (phone, otp) => { const r = await api('POST', '/api/auth/verify', {phone, otp}); session = true; return r; },
    logout: () => api('POST', '/api/auth/logout', {}),
    hasSession: () => session,
    bootstrap: () => api('GET', '/api/me/bootstrap'),
    track: () => api('GET', '/api/me/track'),
    saveProfile: p => api('PATCH', '/api/me', p),
    savePrefs: p => api('PATCH', '/api/me/prefs', p),
    submitVerification: async input => api('POST', '/api/me/verify', await withPhoto(input)),
    fileComplaint: async input => api('POST', '/api/complaints', await withPhoto(input)),
    reportMissed: () => api('POST', '/api/missed', {}),
    addNotif: n => api('POST', '/api/notifications', n),
    markNotifsRead: () => api('POST', '/api/notifications/read', {}),
    bookPickup: async input => api('POST', '/api/pickups', await withPhoto(input)),
    cancelPickup: id => api('POST', '/api/pickups/' + E(id) + '/cancel', {}),
    handoverPickup: id => api('POST', '/api/pickups/' + E(id) + '/handover', {}),
    bookSale: input => api('POST', '/api/sales', input),
    requestCallback: input => api('POST', '/api/callbacks', input),
    publicMap: () => api('GET', '/api/map'),
    ai: async (kind, body) => { const b = Object.assign({}, body); if (b.image) b.image = await toDataURL(b.image); return api('POST', '/api/ai/' + kind, b); },
    tick: () => Promise.resolve(false),     // the server runs the clock
    watch: liveFeed,
    /* staff */
    staffMode: 'pin',
    staffCanUse: () => true,
    staffLogin: (id, pin) => api('POST', '/api/staff/login', {id, pin}),
    staffLogout: () => api('POST', '/api/staff/logout', {}),
    staffMe: () => api('GET', '/api/staff/me'),
    staffChangePin: (current, next) => api('POST', '/api/staff/me/pin', {current, next}),
    staffSnapshot: () => api('GET', '/api/staff/snapshot'),
    staffFleet: () => api('GET', '/api/staff/fleet'),
    staffCitizens: (q, status) => api('GET', '/api/staff/citizens?q=' + E(q || '') + '&status=' + E(status || '')),
    staffVerify: input => api('POST', '/api/staff/citizens/' + E(input.uid) + '/verify', input),
    staffEvidence: id => api('GET', '/api/staff/complaints/' + E(id) + '/evidence'),
    staffSetStep: async (id, step, note, photo) => api('POST', '/api/staff/complaints/' + E(id) + '/step', {step, note, photo: await toDataURL(photo)}),
    staffAssign: (id, staffId) => api('POST', '/api/staff/complaints/' + E(id) + '/assign', {staffId}),
    staffFileForCaller: input => api('POST', '/api/staff/complaints', input),
    staffSetSpot: async (id, k, cleaned, photo) => api('POST', '/api/staff/spots/' + E(id), {k, cleaned, photo: await toDataURL(photo)}),
    staffSaveSpot: input => input.id ? api('PUT', '/api/staff/spots/' + E(input.id), input) : api('POST', '/api/staff/spots', input),
    staffDeleteSpot: id => api('DELETE', '/api/staff/spots/' + E(id)),
    staffPickup: (id, action, extra) => api('POST', '/api/staff/pickups/' + E(id) + '/' + action, extra || {}),
    staffSale: (id, action, kg) => api('POST', '/api/staff/sales/' + E(id) + '/' + action, {kg}),
    staffCallback: (id, note) => api('POST', '/api/staff/callbacks/' + E(id) + '/close', {note}),
    staffSaveVehicle: input => api('POST', '/api/staff/vehicles', input),
    staffDeleteVehicle: no => api('DELETE', '/api/staff/vehicles/' + E(no)),
    staffVehicleStatus: (no, status, note) => api('POST', '/api/staff/vehicles/' + E(no) + '/status', {status, note}),
    staffReplaceVehicle: (routeId, no) => api('POST', '/api/staff/routes/' + E(routeId) + '/vehicle', {vehicleNo: no}),
    staffSaveRoute: input => api('POST', '/api/staff/routes', input),
    staffDeleteRoute: id => api('DELETE', '/api/staff/routes/' + E(id)),
    staffTrailToPath: routeId => api('POST', '/api/staff/routes/' + E(routeId) + '/trail', {}),
    driverGps: pos => api('POST', '/api/staff/gps', pos),
    driverRun: action => api('POST', '/api/staff/run/' + E(action), {}),
    staffSaveStaff: input => api('POST', '/api/staff/staff', input),
    staffNotice: input => api('POST', '/api/staff/notices', input),
    staffSettings: input => api('POST', '/api/staff/settings', input),
    staffRates: rates => api('POST', '/api/staff/rates', {rates}),
    staffReset: scope => api('POST', '/api/staff/reset', {scope}),
    staffTick: () => Promise.resolve(false),
    staffWatch: liveFeed,
    health
  };
}

/* ================= start-up: pick the backend ================= */
const KTData = {mode: 'starting', label: '', ai: false, api: null, who: null, tiles: true, gps: !!navigator.geolocation};
async function useCap(C, n){ try { return await Promise.resolve(C.use(n)); } catch (e) { return null; } }
KTData.ready = (async () => {
  const C = window.claude;
  if (C && typeof C.use === 'function'){
    KTData.tiles = false;   // the Claude-hosted page draws its own map
    KTData.gps = false;     // and the page's frame may not ask for the phone's location
    const [db, user, assets] = await Promise.all([useCap(C, 'db'), useCap(C, 'user'), useCap(C, 'assets')]);
    let uid = null, canEdit = false, canWrite = null;
    if (db && user){
      try { uid = await user.id(); } catch (e) {}
      try { canEdit = !!(await user.canEdit()); } catch (e) {}
      try { canWrite = typeof user.can === 'function' ? await user.can('data.write') : null; } catch (e) {}
    }
    // A visitor who may only view this page gets a working copy in their own browser instead.
    if (db && uid && (canWrite !== false || canEdit)){
      KTData.mode = 'claude'; KTData.label = 'Claude database (shared, live)';
      KTData.who = {uid, canEdit};
      KTData.api = InPage(ClaudeStore(db, assets), 'claude', KTData.who);
      await KTData.api.svc.ensureSeeded();
      return KTData.mode;
    }
  } else if (/^https?:$/.test(location.protocol)){
    try {
      const r = await fetch('/api/health', {cache: 'no-store', credentials: 'same-origin'});
      const j = r.ok ? await r.json() : null;
      if (j && j.app === 'kasatrace'){
        KTData.mode = 'server'; KTData.label = 'KasaTrace server'; KTData.ai = !!j.ai;
        KTData.api = Rest(j);
        return KTData.mode;
      }
    } catch (e) {}
  }
  KTData.mode = 'local'; KTData.label = 'This browser only';
  KTData.api = InPage(LocalStore(), 'local', {});
  await KTData.api.svc.ensureSeeded();
  return KTData.mode;
})().catch(e => { console.error('KasaTrace: could not start the data layer', e); KTData.mode = 'local'; KTData.api = InPage(LocalStore(), 'local', {}); return 'local'; });

/** Call any data operation once the backend is ready. */
KTData.call = async (name, ...args) => { await KTData.ready; const f = KTData.api[name]; if (typeof f !== 'function') throw err('na', 'Not available here.'); return f.apply(KTData.api, args); };
window.KTData = KTData;
})();
