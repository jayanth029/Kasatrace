/* KasaTrace staff version: ward officer, driver, call-centre agent and marshal.
   Opens at #staff. It uses the same data layer (data.js) as the citizen version,
   so whatever staff do here reaches citizens' phones as it happens. */
(function(){
'use strict';
const DATA = window.KTData, SEED = window.KTSeed, PR = window.KTPrompts, KM = window.KTMap;
const EN = (window.KT_STR && window.KT_STR.en) || {};
const $ = (q, r) => (r || document).querySelector(q);
const $$ = (q, r) => Array.from((r || document).querySelectorAll(q));
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const inr = n => '₹' + Math.round(+n || 0).toLocaleString('en-IN');
const when = t => t ? new Intl.DateTimeFormat('en-IN', {day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'}).format(new Date(t)) : '';
const day = t => t ? new Intl.DateTimeFormat('en-IN', {weekday: 'short', day: 'numeric', month: 'short'}).format(new Date(t)) : '';
function ago(t){ if (!t) return ''; const s = Math.round((Date.now() - t) / 1000); return s < 45 ? 'just now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' d ago'; }
function secs(t){ if (!t) return ''; const s = Math.max(0, Math.round((Date.now() - t) / 1000)); return s < 60 ? s + ' s ago' : ago(t); }
const en = (k, d) => EN[k] || d || k;
const phone = p => p && p.length === 10 ? '+91 ' + p.slice(0, 5) + ' ' + p.slice(5) : (p || '');
const gmap = p => `https://www.google.com/maps/search/?api=1&query=${p[0]},${p[1]}`;
const gdir = p => `https://www.google.com/maps/dir/?api=1&destination=${p[0]},${p[1]}`;
const ROLE = {officer: 'Ward officer', driver: 'Driver', agent: 'Call-centre agent', marshal: 'Marshal'};
const ROLE_D = {officer: 'Everything: live fleet, verification, complaints, places, routes and staff', driver: 'Share your location, run your route, pickups, report a breakdown',
  agent: 'Call-backs, verification, file complaints for callers, notices', marshal: 'Assigned complaints, clean-ups with photo proof'};
const TABS = {
  officer: [['live', 'Live map'], ['verify', 'Home checks'], ['complaints', 'Complaints'], ['pickups', 'Pickups'], ['sales', 'Recyclables'], ['callbacks', 'Call-backs'], ['places', 'Places'], ['fleet', 'Fleet and routes'], ['team', 'Staff'], ['notices', 'Notices'], ['settings', 'Settings']],
  agent: [['callbacks', 'Call-backs'], ['caller', 'File for a caller'], ['verify', 'Home checks'], ['complaints', 'Complaints'], ['pickups', 'Pickups'], ['live', 'Live map'], ['notices', 'Notices'], ['settings', 'My account']],
  marshal: [['complaints', 'Complaints'], ['places', 'Places'], ['live', 'Map'], ['settings', 'My account']],
  driver: [['drive', 'My route'], ['settings', 'My account']]
};
const NEXT = {std: [null, 'Mark assigned', 'Start work', 'Mark resolved'], missed: [null, 'Alert the collection team', 'Send the vehicle', 'Mark resolved']};
const PST = {finding: 'Finding a vehicle', scheduled: 'Scheduled', onway: 'On the way', arrived: 'Arrived', done: 'Done', cancelled: 'Cancelled'};
const KIND = {g: 'Give waste here', r: 'Cleaned, no dumping', y: 'Watched, many reports'};
const CBC = {missed: 'Missed pickup', dumping: 'Illegal dumping', staff: 'Staff behaviour', billing: 'Billing or payment', app: 'App problem', other: 'Other'};
const VST = {ok: 'In service', broken: 'Broken down', spare: 'Spare', off: 'Off duty'};
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const COLORS = ['#0B7A47', '#2563EB', '#B45309', '#7C3AED', '#DB2777', '#0E7490'];

const Z = {on: false, who: null, tab: null, snap: null, fleet: null, err: '', msg: '', loading: false, again: false, pending: false,
  inp: {}, files: {}, ev: {}, ai: {}, busy: {}, confirm: '', cf: 'open', pf: 'active', vf: 'pending', vq: '', citizens: null,
  layers: {spots: true, missed: true, complaints: true, pickups: true}, sel: null,
  login: {id: '', pin: '', err: ''}, ver: null, place: null, rt: null, veh: null, sf: null, caller: null, pin: null, rates: null, sched: null,
  unwatch: null, timer: null, ftimer: null};
const G = {on: false, watch: null, beat: null, last: null, sent: 0, ok: 0, err: '', sendErr: '', wake: null};
try { Z.tab = sessionStorage.getItem('kt-staff-tab') || null; } catch (e) {}

/* ---------- icons ---------- */
const P = {
  flag: '<path d="M4 21V4"/><path d="M4 4h12l-2 4 2 4H4"/>', truck: '<path d="M3 7h11v9H3z"/><path d="M14 10h4l3 3v3h-7z"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
  recycle: '<path d="M7 19H4.8a1.8 1.8 0 0 1-1.6-2.7L5 13"/><path d="M11 19h8.2a1.8 1.8 0 0 0 1.6-2.7l-1.2-2"/><path d="m14 16-3 3 3 3"/><path d="M8.3 13.7 5 13l-.7 3.3"/><path d="m9.4 5 1-1.7a1.8 1.8 0 0 1 3.1 0L17.6 10"/><path d="m14 10.3 3.6-.3.4-3.4"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
  map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>', home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4"/><path d="m12 8 1.5 2.5L16 12l-2.5 1.5L12 16l-1.5-2.5L8 12l2.5-1.5z"/>', eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>', back: '<path d="m15 18-6-6 6-6"/>',
  alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>', check: '<path d="m5 12 5 5L20 7"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  db: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
  gps: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 21a7.5 7.5 0 0 1 15 0"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  card: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="8.5" cy="11" r="2"/><path d="M5.5 16c.6-1.6 1.7-2.4 3-2.4s2.4.8 3 2.4M14 10h4M14 13h3"/>',
  bell: '<path d="M6 16v-5a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', pin: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  route: '<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7"/>', camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.9 1.9M16.6 16.6l1.9 1.9M5.5 18.5l1.9-1.9M16.6 7.4l1.9-1.9"/>',
  nav: '<path d="M3 11 21 3l-8 18-2-8z"/>', play: '<path d="M7 4v16l13-8z"/>', stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>'
};
const ic = n => `<svg class="sx-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || ''}</svg>`;
const spin = () => '<span class="spin" aria-hidden="true"></span>';

/* ---------- open and close ---------- */
const isStaff = () => location.hash === '#staff';
function route(){
  const on = isStaff();
  document.body.classList.toggle('staff-mode', on);
  const a = $('#sw-cit'), b = $('#sw-staff');
  if (a) { if (on) a.removeAttribute('aria-current'); else a.setAttribute('aria-current', 'page'); }
  if (b) { if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  if (on && !Z.on) enter();
  else if (!on && Z.on) leave();
}
async function enter(){
  Z.on = true; Z.err = ''; render(true);
  await DATA.ready;
  try { Z.who = (await DATA.call('staffMe')).staff; } catch (e) { Z.who = null; }
  if (Z.who) begin(); else render(true);
}
function leave(){ Z.on = false; stop(); unmountMaps(); const r = $('#staff'); if (r) r.innerHTML = ''; }
async function begin(){
  stop();
  const tabs = TABS[Z.who.role] || TABS.officer;
  if (!tabs.some(t => t[0] === Z.tab)) Z.tab = tabs[0][0];
  await load();
  try { Z.unwatch = DATA.api.staffWatch(topic => { if (topic === 'fleet' || topic === 'route') fleetSoon(); else loadSoon(); }); } catch (e) {}
  Z.timer = setInterval(tick, 1500);
  Z.ftimer = setInterval(() => { if (needFleet()) pollFleet(); }, 3000);
  pollFleet();
}
function stop(){ if (Z.unwatch){ try { Z.unwatch(); } catch (e) {} Z.unwatch = null; } clearInterval(Z.timer); clearInterval(Z.ftimer); Z.timer = Z.ftimer = null; }
let lt = null, ft = null;
function loadSoon(){ clearTimeout(lt); lt = setTimeout(load, 350); }
function fleetSoon(){ clearTimeout(ft); ft = setTimeout(pollFleet, 250); }
const needFleet = () => Z.on && Z.who && !document.hidden && (Z.tab === 'live' || Z.tab === 'drive' || Z.tab === 'fleet');
async function load(){
  if (!Z.who) return;
  if (Z.loading){ Z.again = true; return; }
  Z.loading = true;
  try { Z.snap = await DATA.call('staffSnapshot'); Z.err = ''; }
  catch (e){ if (e && (e.status === 401 || e.code === 'staff_only')){ Z.who = null; stop(); } else Z.err = (e && e.message) || 'Could not load.'; }
  Z.loading = false; render();
  if (Z.again){ Z.again = false; loadSoon(); }
}
let fBusy = false;
// what the side panels show about the fleet: when this changes, redraw them, not only the map
const fleetSig = f => f ? f.vehicles.map(v => v.vehicleNo + ':' + v.status + ':' + (v.route || '')).join('|') + '#' + (f.runs || []).map(r => r.routeId + ':' + r.vehicleNo + ':' + (r.startedAt || '') + ':' + (r.endedAt || '')).join('|') : '';
async function pollFleet(){
  if (!Z.who || fBusy) return;
  fBusy = true;
  try {
    const before = fleetSig(Z.fleet);
    Z.fleet = await DATA.call('staffFleet');
    if (before && before !== fleetSig(Z.fleet)){ render(); loadSoon(); } else liveUpdate();
  } catch (e) { /* the next poll tries again */ }
  fBusy = false;
}
let ticking = false;
async function tick(){
  if (DATA.mode === 'server' || ticking || !Z.who) return;
  ticking = true;
  try { if (await DATA.call('staffTick')) loadSoon(); } catch (e) {}
  ticking = false;
}
async function act(name, args, key, okMsg){
  if (Z.busy[key]) return null;
  Z.busy[key] = true; render(true);
  let out = null;
  try { out = await DATA.call(name, ...args); Z.confirm = ''; Z.err = ''; if (okMsg) flash(okMsg); await load(); }
  catch (e){ Z.err = (e && e.message) || 'That did not work.'; }
  Z.busy[key] = false; render(true);
  return out;
}
function flash(m){ Z.msg = m; setTimeout(() => { if (Z.msg === m){ Z.msg = ''; const el = $('#sx-flash'); if (el) el.remove(); } }, 3500); }
async function shrink(file, max){
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, (max || 1280) / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(b => r(b || file), 'image/jpeg', 0.84));
  } catch (e) { return file; }
}

/* ---------- AI cause analysis (Claude on the hosted page, or the server's API key) ---------- */
let SAMPLE;
async function spotAI(s){
  if (SAMPLE === undefined){ SAMPLE = null; const C = window.claude; if (C && typeof C.use === 'function'){ try { SAMPLE = await C.use('sample'); } catch (e) { SAMPLE = null; } } }
  if (SAMPLE){
    const prompt = PR.spot(s, s.rep, 'en');
    let v = null;
    if (typeof SAMPLE.json === 'function'){ try { v = await SAMPLE.json(prompt); if (typeof v === 'string') v = PR.parseJSON(v); } catch (e) { v = null; } }
    if (!v || typeof v !== 'object'){ const r = await SAMPLE(prompt); v = PR.parseJSON(r && r.text); }
    return v;
  }
  if (DATA.ai) return DATA.call('ai', 'spot', {id: s.id, lang: 'en'});
  throw {code: 'na'};
}

/* ---------- small pieces ---------- */
const chip = (txt, cls) => `<span class="sx-chip ${cls || ''}">${esc(txt)}</span>`;
const stepName = c => en(SEED.stepKeys(c.cat)[c.step]);
const stepCls = s => ['s0', 's1', 's2', 's3'][s] || 's0';
const btn = (label, a, attrs, cls, busyKey) => `<button type="button" class="sx-btn ${cls || ''}" data-sx="${a}" ${attrs || ''}${busyKey && Z.busy[busyKey] ? ' disabled' : ''}>${busyKey && Z.busy[busyKey] ? spin() : ''}${label}</button>`;
const inp = (key, ph, type, w, extra) => `<input class="sx-in" data-in="${esc(key)}" value="${esc(Z.inp[key] != null ? Z.inp[key] : '')}" placeholder="${esc(ph)}" ${type ? `type="${type}"${type === 'number' ? ' step="0.1" min="0" inputmode="decimal"' : ''}` : ''} style="${w ? 'flex:0 1 ' + w : ''}" aria-label="${esc(ph)}" ${extra || ''}>`;
const fileIn = (key, label) => Z.files[key] ? `<span class="sx-chip s3">${ic('camera')} Photo added</span><button type="button" class="sx-link" data-sx="file-clear" data-v="${esc(key)}">Remove</button>`
  : `<label class="sx-btn ghost sm sx-file">${ic('camera')}${esc(label || 'Add photo')}<input type="file" accept="image/*" capture="environment" data-file="${esc(key)}"></label>`;
function confirmBtn(label, a, id, cls){
  const k = a + ':' + (id || '');
  return Z.confirm === k ? `<button type="button" class="sx-btn warn ${cls === 'ghost' ? 'sm' : ''}" data-sx="${a}" data-id="${esc(id || '')}" data-ok="1">Tap again to confirm</button>` : `<button type="button" class="sx-btn ${cls || ''} ${cls === 'ghost' ? 'sm' : ''}" data-sx="ask" data-v="${esc(k)}">${label}</button>`;
}
const routes = () => (Z.snap && Z.snap.routes) || [];
// the fleet poll and the full snapshot arrive at different times: use whichever is newer
const fleetNewer = () => !!(Z.fleet && (!Z.snap || (Z.fleet.at || 0) >= (Z.snap.now || 0)));
const vehicles = () => { const f = fleetNewer() && Z.fleet.vehicles, s = (Z.snap && Z.snap.vehicles) || []; return s.map(v => { const x = f && f.find(y => y.vehicleNo === v.vehicleNo); return x ? Object.assign({}, v, {pos: x.pos, status: x.status, route: x.route}) : v; }); };
const routeOf = v => routes().find(r => r.vehicleNo === v.vehicleNo) || null;
const runOf = r => ((fleetNewer() && Z.fleet.runs) || (Z.snap && Z.snap.runs) || []).find(x => x.routeId === r.id) || null;
const colorOf = v => { const r = routeOf(v); return r ? r.color : '#5B6B62'; };
const settings = () => (Z.snap && Z.snap.settings) || {sim: false, dryDays: SEED.WARD.dryDays, slot: SEED.WARD.slot};
function posText(p){
  if (!p) return 'No signal yet';
  if (p.source === 'gps') return 'Live GPS · ' + secs(p.at);
  if (p.source === 'sim') return 'Simulated';
  return 'Last seen ' + ago(p.at);
}
function runText(r){
  const v = vehicles().find(x => x.vehicleNo === r.vehicleNo), run = runOf(r);
  if (!r.vehicleNo) return 'No vehicle assigned';
  if (v && v.status === 'broken') return 'Vehicle broken down';
  if (run && !run.endedAt) return 'Running since ' + when(run.startedAt).split(', ').pop() + (run.replacedFrom ? ' · replacement for ' + run.replacedFrom : '');
  if (settings().sim) return 'Running (simulated)';
  if (run && run.endedAt) return 'Done for today';
  return 'Not started today';
}

/* ---------- maps ---------- */
const MAPS = {}, VIEWS = {}, FIT = {};
function unmountMaps(){ for (const k of Object.keys(MAPS)){ try { VIEWS[k] = MAPS[k].view(); MAPS[k].destroy(); } catch (e) {} delete MAPS[k]; } }
function mountMaps(){
  if (!KM) return;
  $$('#staff [data-smap]').forEach(el => {
    const name = el.dataset.smap, w = (Z.snap && Z.snap.ward) || {center: SEED.WARD.center, zoom: SEED.WARD.zoom};
    const m = KM.create(el, {center: w.center, zoom: w.zoom, tiles: DATA.tiles !== false, toXY: SEED.toXY, drawn: window.KTDrawn || null, label: 'Ward map', onTap: TAP[name] || null});
    MAPS[name] = m;
    if (TAP[name] && (name !== 'places' || Z.place) && (name !== 'route' || (Z.rt && Z.rt.drawing))) m.setPicking(true);
    if (VIEWS[name]){ m.setView(VIEWS[name].center, VIEWS[name].zoom); m.fit([]); }
    fill(name);
  });
}
const TAP = {
  verify: ll => {
    if (!Z.ver) return; Z.ver.lat = ll.lat; Z.ver.lng = ll.lng; fill('verify');
    const t = $('#ver-pin'); if (t) t.textContent = pinText(Z.ver);
    const r = $('#ver-ref'); if (r) r.textContent = refNote(Z.ver);
    const g = $('#ver-gmap'); if (g) g.href = gmap([ll.lat, ll.lng]);
  },
  places: ll => { if (!Z.place) return; Z.place.lat = ll.lat; Z.place.lng = ll.lng; fill('places'); const t = $('#pl-pin'); if (t) t.textContent = pinText(Z.place); },
  route: ll => { if (!Z.rt || !Z.rt.drawing) return; Z.rt.path.push([ll.lat, ll.lng]); fill('route'); const t = $('#rt-n'); if (t) t.textContent = Z.rt.path.length + ' points'; }
};
const pinText = o => o && o.lat != null ? `Pin at ${(+o.lat).toFixed(5)}, ${(+o.lng).toFixed(5)}` : 'No pin yet: tap the map';
function vMarker(v, label){
  const color = colorOf(v), xy = KM.alongXY(routeOf(v), v.pos.lat, v.pos.lng);
  return {id: 'v' + v.vehicleNo, lat: v.pos.lat, lng: v.pos.lng, xy, anim: true, z: 8, title: v.vehicleNo + (v.driverName ? ' · ' + v.driverName : '') + ' · ' + posText(v.pos),
    html: `<span class="sx-vmk${v.pos.source === 'last' ? ' stale' : ''}">${KM.ICON.truck(color, v.status)}<b>${esc(label || v.vehicleNo.split(' ').pop())}</b></span>`,
    onClick: () => { Z.sel = v.vehicleNo; render(true); }};
}
/* The waste map: places, citizens' reports, and streets where the pickup was missed. It is on every staff map. o.show: what to show of it, when not everything. */
const missedText = m => [m.r7[6] ? m.r7[6] + ' today' : '', m.r7.reduce((a, b) => a + b, 0) + ' in 7 days', m.step ? en(SEED.stepKeys('missed')[m.step]) : ''].filter(Boolean).join(' · ');
const wasteName = (kind, x) => kind === 'spot' ? x.name.en + ' · ' + KIND[x.k] : kind === 'rep' ? (x.reporter ? x.id : 'Citizen report') + ' · ' + en('cat_' + x.cat, x.cat) : (x.street || 'A street on this route') + ' · ' + missedText(x);
function wasteLayer(o){
  const s = Z.snap;
  return KM.waste(Object.assign({spots: s.spots || [], reports: s.mapReports || [], missed: s.missedStreets || []}, o.show), Object.assign({label: wasteName, places: s.spots}, o));
}
/* what the signs on a staff map mean */
function wasteKey(rep){
  const sign = (dot, txt) => `<span><i class="dot ${dot}"></i>${txt}</span>`;
  return `<div class="legend">${sign('miss', 'Pickup missed')}${(Z.snap.missedStreets || []).some(m => m.path && !m.open) ? sign('miss past', 'Missed earlier this week') : ''}${['g', 'r', 'y'].map(k => sign(k, KIND[k])).join('')}${sign('rep', rep || 'Citizen report')}</div>`;
}
const missedList = M => `<ul class="sx-list">${M.map(m => `<li><b>${esc(m.street || 'A street on this route')}</b> · ${esc(missedText(m))}${m.alertedAt ? ` · <span class="sx-muted">alerted ${esc(when(m.alertedAt))}</span>` : ''}${m.path ? '' : '<br><span class="sx-muted">Not on the map: no route lists this street. Add it in Fleet and routes.</span>'}</li>`).join('')}</ul>`;
function fill(name){
  const m = MAPS[name]; if (!m || !Z.snap) return;
  const I = KM.ICON, mk = [], ln = [];
  let fit = [], key = name, W = null;
  const s = Z.snap;
  if (name === 'live' || name === 'drive'){
    const mine = name === 'drive' ? s.myRoute : null;
    (name === 'drive' ? (mine ? [mine] : []) : routes()).forEach(r => { if ((r.path || []).length > 1){ ln.push({path: r.path, xy: r.pathXY, color: r.color, width: 5, opacity: .75}); fit = fit.concat(r.path); } });
    vehicles().forEach(v => { if (v.pos && (name === 'live' || (s.myVehicle && v.vehicleNo === s.myVehicle.vehicleNo))) mk.push(vMarker(v)); });
    if (name === 'live'){
      const L = Z.layers, M = L.missed ? s.missedStreets || [] : [], alerts = new Set(M.filter(x => x.path).map(x => x.complaintId));   // the alert for a street that is marked itself needs no pin
      W = wasteLayer({show: {spots: L.spots ? s.spots || [] : [], missed: M, reports: L.complaints ? (s.complaints || []).filter(c => c.step < 3 && c.lat != null && !alerts.has(c.id)) : []}});
    } else W = wasteLayer({small: true, names: true});
    const pk = (s.pickups || []).filter(p => ['finding', 'scheduled', 'onway', 'arrived'].includes(p.status) && p.home);
    if (name === 'drive' || Z.layers.pickups) pk.forEach((p, i) => mk.push({id: 'p' + p.id, lat: p.home[0], lng: p.home[1], html: I.num(i + 1, '#B45309'), z: 4, solid: true, title: p.id + ' · ' + (p.addr || '')}));
    if (name === 'drive' && G.last) mk.push({id: 'me', lat: G.last.lat, lng: G.last.lng, html: I.me(), z: 9, title: 'You'});
    key = name + ':' + routes().map(r => r.id + (r.path || []).length).join(',');
  } else if (name === 'verify' && Z.ver){
    const V = Z.ver, r = routes().find(x => x.id === V.routeId);
    if (r && (r.path || []).length > 1) ln.push({path: r.path, xy: r.pathXY, color: r.color, width: 4, opacity: .55});
    if (V.ref && (V.ref[0] !== V.lat || V.ref[1] !== V.lng)) mk.push({id: 'prop', lat: V.ref[0], lng: V.ref[1], html: I.pin('#8A9A90'), z: 4, title: V.refTitle});
    if (V.lat != null) mk.push({id: 'pin', lat: V.lat, lng: V.lng, html: I.pin('#2563EB'), z: 6, title: 'Home pin'});
    fit = V.lat != null ? [[V.lat, V.lng]] : []; key = 'verify:' + V.uid;
  } else if (name === 'places'){
    const P = (s.spots || []).filter(p => !(Z.place && Z.place.id === p.id)); fit = P.map(p => [p.lat, p.lng]);
    W = wasteLayer({show: {spots: P}, small: ['rep', 'missed'], open: (kind, x) => kind === 'spot' && Z.who.role === 'officer' ? () => editPlace(x.id) : null});
    if (Z.place && Z.place.lat != null) mk.push({id: 'edit', lat: Z.place.lat, lng: Z.place.lng, html: I.pin(Z.place.k === 'g' ? '#14A05A' : Z.place.k === 'r' ? '#D9412F' : '#E9A400'), z: 6});
  } else if (name === 'route' && Z.rt){
    routes().filter(r => r.id !== Z.rt.id && (r.path || []).length > 1).forEach(r => ln.push({path: r.path, xy: r.pathXY, color: r.color, width: 3, opacity: .35}));
    if (Z.rt.path.length > 1) ln.push({path: Z.rt.path, color: Z.rt.color, width: 5, dots: true});
    else if (Z.rt.path.length === 1) mk.push({id: 'p0', lat: Z.rt.path[0][0], lng: Z.rt.path[0][1], html: I.num(1, Z.rt.color), z: 5});
    fit = Z.rt.path.slice(); key = 'route:' + Z.rt.id;
  }
  if (!W) W = wasteLayer({small: true, dim: true});   // the officer places a pin or draws here: taps go through
  m.setLines(name === 'route' ? W.lines.concat(ln) : ln.concat(W.lines)); m.setMarkers(W.markers.concat(mk));
  if (FIT[name] !== key){
    FIT[name] = key;
    if (name === 'verify'){ if (fit[0]) m.setView(fit[0], 17); else m.setView((s.ward && s.ward.center) || SEED.WARD.center, 15); }
    else if (fit.length > 1) m.fit(fit, true, 16);
  }
}
function liveUpdate(){
  fill('live'); fill('drive');
  vehicles().forEach(v => { const el = document.getElementById('vs-' + v.vehicleNo.replace(/\W/g, '')); if (el) el.textContent = posText(v.pos); });
}

/* ---------- views ---------- */
function head(){
  const s = settings();
  return `<header class="sx-top"><div class="sx-brand"><div><b>KasaTrace Staff</b><small>${esc(SEED.WARD.name)}</small></div></div>
<div class="sx-meta">${Z.who && s.sim ? `<span class="sx-badge warn">${ic('truck')}Simulated trucks on</span>` : ''}<span class="sx-badge">${ic('db')}${esc(DATA.label || DATA.mode)}</span>${DATA.mode !== 'starting' ? `<span class="sx-badge ${DATA.ai || DATA.mode === 'claude' ? 'on' : ''}">${ic('spark')}AI ${DATA.ai || DATA.mode === 'claude' ? 'on' : 'off'}</span>` : ''}
${Z.who ? `<span class="sx-who">${ic('user')}${esc(Z.who.name)}${Z.who.name !== (ROLE[Z.who.role] || Z.who.role) ? ' · ' + esc(ROLE[Z.who.role] || Z.who.role) : ''}</span>${btn(ic('out') + (DATA.api && DATA.api.staffMode === 'owner' ? 'Change role' : 'Log out'), 'logout', '', 'ghost sm')}` : ''}</div></header>`;
}
function loginView(){
  if (DATA.mode === 'starting') return `<main class="sx-main"><p class="sx-note">${spin()} Connecting…</p></main>`;
  const L = Z.login;
  if (DATA.api && DATA.api.staffMode === 'owner'){
    if (!DATA.api.staffCanUse()) return `<main class="sx-main"><section class="sx-card sx-narrow"><h2>Staff only</h2><p>On this Claude-hosted page, only the page owner and editors can open the staff version. Staff with a staff ID and PIN use the KasaTrace server link.</p><a class="sx-btn" href="#">${ic('back')}Back to the citizen version</a></section></main>`;
    return `<main class="sx-main"><section class="sx-card sx-narrow wide"><h2>Choose your role</h2><p class="sx-muted">You own this page, so you can work in any role. Staff with their own ID and PIN use the KasaTrace server link.</p>
<div class="sx-roles">${SEED.ROLES.map(r => `<button type="button" class="sx-role" data-sx="owner-role" data-v="${r}"><b>${ROLE[r]}</b><small>${ROLE_D[r]}</small></button>`).join('')}</div>${L.err ? `<p class="sx-err">${esc(L.err)}</p>` : ''}</section></main>`;
  }
  return `<main class="sx-main"><form class="sx-card sx-narrow" data-sxform="login"><h2>Staff login</h2><p class="sx-muted">Ward officers, drivers, call-centre agents and marshals. Ask your ward officer for your staff ID and PIN.</p>
${DATA.mode === 'local' ? `<p class="sx-hint">This copy keeps its data in this browser only. First login: staff ID <b>admin</b>, PIN <b>4321</b>. Change the PIN in Settings.</p>` : ''}
<label class="sx-lbl">Staff ID<input class="sx-in big" data-login="id" value="${esc(L.id)}" autocomplete="username" autocapitalize="none" spellcheck="false"></label>
<label class="sx-lbl">PIN<input class="sx-in big" data-login="pin" type="password" inputmode="numeric" value="${esc(L.pin)}" autocomplete="current-password"></label>
${L.err ? `<p class="sx-err">${esc(L.err)}</p>` : ''}<button class="sx-btn" type="submit">Log in</button></form></main>`;
}
function badge(tab){
  const s = Z.snap; if (!s) return '';
  const o = s.overview || {};
  const n = {verify: o.pendingVerify, complaints: s.role === 'marshal' ? (s.complaints || []).filter(c => c.step < 3 && c.assignee === Z.who.id).length || o.open : o.open, pickups: o.pickupsActive, sales: o.salesBooked, callbacks: o.callbacksOpen,
    live: o.trucksBroken ? '!' : '', places: o.yellow, drive: (s.pickups || []).filter(p => ['onway', 'arrived'].includes(p.status)).length}[tab];
  return n ? `<span class="sx-n${n === '!' ? ' bad' : ''}">${esc(n)}</span>` : '';
}
function tabs(){
  const T = TABS[Z.who.role] || TABS.officer;
  return `<nav class="sx-tabs" aria-label="Staff sections">${T.map(([k, l]) => `<button type="button" class="${Z.tab === k ? 'on' : ''}" data-sx="tab" data-v="${k}"${Z.tab === k ? ' aria-current="page"' : ''}>${l}${badge(k)}</button>`).join('')}</nav>`;
}
function body(){
  const s = Z.snap;
  const top = (Z.err ? `<p class="sx-err sx-bar">${esc(Z.err)} <button type="button" class="sx-link" data-sx="dismiss">Dismiss</button></p>` : '') + (Z.msg ? `<p class="sx-ok sx-bar ok" id="sx-flash">${ic('check')}${esc(Z.msg)}</p>` : '');
  if (!s) return top + `<p class="sx-note">${spin()} Loading…</p>`;
  const V = {live, verify: verifyView, complaints, pickups, sales, callbacks, places, fleet, team, notices, settingsView, caller, drive}[Z.tab === 'settings' ? 'settingsView' : Z.tab];
  return top + (V ? V(s) : '');
}

/* live map: every truck, where it is now */
function live(s){
  const officer = Z.who.role === 'officer', st = settings(), V = vehicles();
  const sel = Z.sel && V.find(v => v.vehicleNo === Z.sel);
  const spareFor = r => V.filter(v => v.vehicleNo !== r.vehicleNo && v.status !== 'broken');
  const routeRow = r => {
    const v = V.find(x => x.vehicleNo === r.vehicleNo), broken = v && v.status === 'broken';
    return `<div class="sx-rrow${broken ? ' bad' : ''}"><span class="sx-sw" style="background:${esc(r.color)}"></span><div class="grow"><b>${esc(r.name)}</b><small>${esc(r.vehicleNo || 'No vehicle')} · ${esc(runText(r))}</small>
${officer && (broken || Z.inp['rep-open:' + r.id]) ? `<div class="sx-actions tight"><select class="sx-in" data-in="rep:${esc(r.id)}" aria-label="Replacement vehicle"><option value="">Choose a vehicle…</option>${spareFor(r).map(x => `<option value="${esc(x.vehicleNo)}"${Z.inp['rep:' + r.id] === x.vehicleNo ? ' selected' : ''}>${esc(x.vehicleNo)} · ${esc(VST[x.status] || x.status)}${routeOf(x) ? ' · on ' + esc(routeOf(x).name) : ''}</option>`).join('')}</select>${btn(ic('truck') + 'Send this vehicle', 'replace', `data-id="${esc(r.id)}"`, broken ? 'warn' : '', 'rep:' + r.id)}</div>` : ''}
${officer && !broken && !Z.inp['rep-open:' + r.id] && r.vehicleNo ? `<button type="button" class="sx-link" data-sx="rep-open" data-id="${esc(r.id)}">Send another vehicle</button>` : ''}</div></div>`;
  };
  const vehRow = v => `<div class="sx-vrow${v.status === 'broken' ? ' bad' : ''}${sel && sel.vehicleNo === v.vehicleNo ? ' sel' : ''}"><button type="button" class="sx-vbtn" data-sx="sel" data-v="${esc(v.vehicleNo)}" title="Show on the map"><span class="sx-sw round" style="background:${esc(colorOf(v))}"></span></button>
<div class="grow"><b>${esc(v.vehicleNo)}</b> ${chip(VST[v.status] || v.status, v.status === 'broken' ? 'warn' : v.status === 'ok' ? 's3' : '')}<small>${esc(v.kind === 'truck' ? 'Mini truck' : 'Auto tipper')}${v.driverName ? ' · ' + esc(v.driverName) : ''}${routeOf(v) ? ' · ' + esc(routeOf(v).name) : v.pickups ? ' · home pickups' : ''}</small><small id="vs-${esc(v.vehicleNo.replace(/\W/g, ''))}">${esc(posText(v.pos))}</small>
${officer ? `<div class="sx-actions tight">${v.status === 'broken' ? btn(ic('check') + 'Back in service', 'vstatus', `data-id="${esc(v.vehicleNo)}" data-v="ok"`, 'soft sm', 'vs:' + v.vehicleNo) : confirmBtn('Mark broken down', 'vbroken', v.vehicleNo, 'ghost')}${v.pos ? `<a class="sx-btn ghost sm" href="${gmap([v.pos.lat, v.pos.lng])}" target="_blank" rel="noopener">${ic('nav')}Google Maps</a>` : ''}</div>` : ''}</div></div>`;
  return `<div class="sx-live"><div class="sx-mapcol"><div class="sx-maptools">${[['spots', 'Places'], ['missed', 'Missed pickups'], ['complaints', 'Open complaints'], ['pickups', 'Pickups']].map(([k, l]) => `<label class="sx-tog"><input type="checkbox" data-layer="${k}"${Z.layers[k] ? ' checked' : ''}> ${l}</label>`).join('')}</div><div class="sx-map tall" data-smap="live"></div>${wasteKey('Open complaint')}
<p class="sx-muted">Trucks show live from the drivers' phones (staff version, My route). ${st.sim ? 'Simulated trucks are on: vehicles with no live GPS move along their routes.' : ''}</p></div>
<aside class="sx-side">
${officer ? `<section class="sx-card"><div class="sx-row"><h3 class="grow">${ic('truck')} Simulated trucks</h3><button type="button" class="tog ${st.sim ? 'on' : ''}" role="switch" aria-checked="${st.sim}" aria-label="Simulated trucks" data-sx="sim"></button></div><p class="sx-muted">For presentations: trucks without live GPS drive their routes. Citizens see them marked "Simulated".</p></section>` : ''}
<section class="sx-card"><h3>${ic('route')} Routes today</h3>${routes().map(routeRow).join('') || '<p class="sx-muted">No routes yet. Add one in Fleet and routes.</p>'}</section>
<section class="sx-card"><h3>${ic('truck')} Vehicles</h3>${V.map(vehRow).join('') || '<p class="sx-muted">No vehicles yet.</p>'}</section>
<section class="sx-card"><h3>${ic('alert')} Missed pickups, last 7 days</h3>${(s.missedStreets || []).length ? missedList(s.missedStreets) : '<p class="sx-muted">None reported.</p>'}</section>
</aside></div>`;
}

/* home checks: citizens confirm their home by location, no ID */
const VSTAT = {verified: ['Confirmed', 's3'], pending: ['Waiting', 's0'], rejected: ['Not accepted', 'warn'], none: ['Not confirmed', '']};
const howText = v => !v ? '' : v.method === 'gps' ? 'Phone location' + (v.acc != null ? ' ±' + v.acc + ' m' : '') : 'Pin placed by hand';
function nearestRouteTo(p){
  let best = null;
  routes().forEach(r => { if ((r.path || []).length < 2) return; const q = SEED.project(r.path, p); if (q && (!best || q.d < best.d)) best = {route: r, d: q.d}; });
  return best;
}
const refNote = V => V.ref && (V.ref[0] !== V.lat || V.ref[1] !== V.lng) ? ' The grey pin is ' + (V.refTitle === 'Their current home' ? 'their current home.' : 'where the citizen placed it.') : '';
const askOf = u => { const v = u.verify || {}; const chg = v.status === 'verified' && v.next; return {v, chg: !!chg, wait: v.status === 'pending' || !!chg, ask: chg ? v.next : v}; };
function verifyView(s){
  const F = Z.vf;
  const list = F === 'pending' ? (s.pending || []) : (Z.citizens || null);
  const card = u => {
    const {v, chg, wait, ask} = askOf(u), st = chg ? ['New home pin', 's0'] : (VSTAT[v.status] || VSTAT.none);
    const near = wait && ask.proposed ? nearestRouteTo(ask.proposed) : null;
    return `<article class="sx-card${Z.ver && Z.ver.uid === u.id ? ' sel' : ''}"><div class="sx-row"><span class="sx-id">${esc(u.id)}</span>${chip(st[0], st[1])}${v.status === 'verified' && !chg ? chip(v.by === 'gps' ? 'By phone location' : 'Checked by the office') : ''}</div>
<h3>${ic('user')} ${esc(u.name || 'No name')} · ${esc(phone(u.phone))}</h3><p class="sx-line">${ic('home')}<span>${esc(u.address || 'No address given')}${u.street ? ' · ' + esc(u.street) : ''}</span></p>
<p class="sx-muted">${ask.submittedAt ? esc(howText(ask)) + ' · sent ' + esc(ago(ask.submittedAt)) : 'joined ' + esc(ago(u.createdAt))}${near ? ' · nearest route: ' + esc(near.route.name) + ', ' + Math.round(near.d) + ' m' : ''}${v.status === 'rejected' && v.reason ? ' · reason: ' + esc(v.reason) : ''}</p>
${wait || v.status === 'verified' ? btn(ic('map') + (wait ? 'Check the pin' : 'Open'), 'ver-open', `data-id="${esc(u.id)}"`, wait ? '' : 'ghost sm') : ''}</article>`;
  };
  return `<p class="sx-muted sx-lead">Citizens confirm their home with their phone's location, no ID. A location accurate to ${SEED.GPS_VERIFY_ACC_M} m and within ${SEED.ROUTE_MATCH_M} m of a route is confirmed at once. A pin placed by hand, or one far from every route, waits here for you.</p>
<div class="sx-row sx-filters">${[['pending', 'Waiting'], ['verified', 'Confirmed'], ['rejected', 'Not accepted'], ['none', 'Not confirmed'], ['', 'All citizens']].map(([k, l]) => `<button type="button" class="sx-pill ${F === k ? 'on' : ''}" data-sx="vf" data-v="${k}">${l}${k === 'pending' && (s.pending || []).length ? ' (' + s.pending.length + ')' : ''}</button>`).join('')}
${F !== 'pending' ? `<form class="sx-row" data-sxform="vsearch">${inp('vq', 'Search phone, name or street', '', '260px')}<button class="sx-btn sm" type="submit">Search</button></form>` : ''}</div>
${Z.ver ? reviewPanel() : ''}
<div class="sx-grid">${list == null ? `<p class="sx-note">${spin()} Loading…</p>` : list.map(card).join('') || `<p class="sx-note">${F === 'pending' ? ic('check') + ' Nobody is waiting. Home pins placed by hand appear here.' : 'No citizens here.'}</p>`}</div>`;
}
function reviewPanel(){
  const V = Z.ver, u = V.user, R = routes(), r = R.find(x => x.id === V.routeId);
  const {v, chg, wait, ask} = askOf(u);
  const streets = r ? (r.streets || []) : [];
  const near = V.lat != null ? nearestRouteTo([V.lat, V.lng]) : null;
  const acts = wait
    ? `<div class="sx-actions">${btn(ic('check') + (chg ? 'Move their home here' : 'Confirm the home'), 'ver-ok', '', '', 'ver')}</div>
<div class="sx-actions">${inp('ver-reason', 'Why not (the citizen sees this)', '', '320px')}${btn(ic('x') + 'Not accepted', 'ver-no', '', 'ghost', 'ver')}</div>`
    : v.status === 'verified' ? `<div class="sx-actions">${btn(ic('check') + 'Save changes', 'ver-ok', '', '', 'ver')}</div>
<div class="sx-actions">${inp('ver-reason', 'Why (the citizen sees this)', '', '320px')}${btn(ic('x') + 'Take back the confirmation', 'ver-remove', '', 'ghost', 'ver')}</div>` : '';
  return `<section class="sx-card sx-review"><div class="sx-row"><h3 class="grow">${ic('home')} ${esc(u.name || 'Citizen')} · ${esc(phone(u.phone))}</h3><button type="button" class="sx-btn ghost sm" data-sx="ver-close">${ic('x')}Close</button></div>
<div class="sx-rv"><div class="sx-rvinfo"><p><b>${chg ? 'New home pin' : wait ? 'Home pin' : 'Confirmed home'}:</b> ${esc(howText(ask))}${ask.submittedAt ? ' · sent ' + esc(when(ask.submittedAt)) : ''}</p>
${chg ? `<p class="sx-muted">Their current home stays confirmed, with its truck, until you decide.</p>` : ''}
<p><b>Address given:</b> ${esc(u.address || '-')}</p>${u.street ? `<p><b>Street given:</b> ${esc(u.street)}</p>` : ''}
<p><b>Nearest route to the pin:</b> ${near ? esc(near.route.name) + ', ' + Math.round(near.d) + ' m away' : 'no route drawn yet'}</p>
<p class="sx-muted">Exact home locations are for ward officials only. They never appear on the public map.</p></div>
<div class="sx-form"><p class="sx-lbl">Home pin <span class="sx-muted" id="ver-pin">${esc(pinText(V))}</span></p><div class="sx-map" data-smap="verify"></div>
${wasteKey()}<p class="sx-muted">Tap the map to move the pin.<span id="ver-ref">${esc(refNote(V))}</span>${V.lat != null ? ` <a id="ver-gmap" href="${gmap([V.lat, V.lng])}" target="_blank" rel="noopener">Check in Google Maps</a>` : ''}</p>
<div class="sx-f2"><label class="sx-lbl">Collection route<select class="sx-in big" data-vr="routeId"><option value="">Choose…</option>${R.map(x => `<option value="${esc(x.id)}"${x.id === V.routeId ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
<label class="sx-lbl">Street (optional)<input class="sx-in big" data-vr="street" value="${esc(V.street)}" list="sx-streets" placeholder="e.g. 2nd Cross"><datalist id="sx-streets">${streets.map(x => `<option value="${esc(x)}">`).join('')}</datalist></label></div>
${acts}</div></div></section>`;
}

/* complaints */
function complaintCard(c){
  const role = Z.who.role, fam = c.cat === 'missed' ? 'missed' : 'std', nx = c.step < 3 ? NEXT[fam][c.step + 1] : null, key = 'c:' + c.id;
  const ev = Z.ev[c.id], sp = c.spotId && (Z.snap.spots || []).find(x => x.id === c.spotId);
  const canStep = role === 'officer' || role === 'marshal', staff = ((Z.snap && Z.snap.staff) || []).filter(x => x.active && x.role !== 'driver');
  return `<article class="sx-card" id="c-${esc(c.id)}"><div class="sx-row"><span class="sx-id">${esc(c.id)}</span>${c.filedBy === 'agent' ? chip('By phone') : ''}${chip(stepName(c), stepCls(c.step))}</div>
<h3>${esc(en('cat_' + c.cat, c.cat))}</h3>
<p class="sx-line">${ic('map')}<span>${esc(c.place)}${sp && String(sp.name.en).toLowerCase() !== String(c.place).toLowerCase() ? ` <span class="sx-muted">(${esc(sp.name.en)})</span>` : ''}${c.lat != null ? ` · <a href="${gmap([c.lat, c.lng])}" target="_blank" rel="noopener">map</a>` : ''}</span></p>
<p class="sx-muted">Filed ${esc(when(c.filedAt))} · ${esc(ago(c.filedAt))}${c.reporter && c.reporter.name ? ` · by ${esc(c.reporter.name)}, ${esc(phone(c.reporter.phone))}` : ''}${c.assigneeName ? ` · <b>with ${esc(c.assigneeName)}</b>` : ''}</p>
${c.details ? `<p>${esc(c.details)}</p>` : ''}
${c.ai && c.ai.summary ? `<div class="sx-ai">${ic('spark')}<div><b>AI photo check${c.ai.severity ? ' · ' + esc(c.ai.severity) + ' severity' : ''}</b><p>${esc(c.ai.summary)}</p></div></div>` : ''}
${(c.proof || c.who) && role !== 'driver' ? (ev ? evidenceBox(ev) : btn(ic('eye') + (c.proof ? 'View ' + esc(c.proof) + ' and details' : 'View details'), 'evidence', `data-id="${esc(c.id)}"`, 'ghost sm', 'e:' + c.id)) : ''}
<details class="sx-tl"><summary>Timeline (${(c.events || []).length})</summary><ol>${(c.events || []).map(e => `<li><b>${esc(en(SEED.stepKeys(c.cat)[e.step]))}</b> <span class="sx-muted">${esc(when(e.at))} · ${esc(e.staffName || e.by)}</span>${e.note ? `<br>${esc(e.note)}` : ''}${e.photoId ? ' <span class="sx-muted">· photo on file</span>' : ''}</li>`).join('')}</ol></details>
${role === 'officer' && c.step < 3 ? `<div class="sx-actions"><select class="sx-in" data-in="as:${esc(c.id)}" aria-label="Assign to"><option value="">Assign to…</option>${staff.map(x => `<option value="${esc(x.id)}"${(Z.inp['as:' + c.id] || c.assignee) === x.id ? ' selected' : ''}>${esc(x.name)} · ${esc(ROLE[x.role])}</option>`).join('')}</select>${btn(ic('user') + 'Assign', 'assign', `data-id="${esc(c.id)}"`, 'soft', 'as:' + c.id)}</div>` : ''}
${nx && canStep ? `<div class="sx-actions">${inp('note:' + c.id, 'Note for the record (optional)')}${c.step + 1 === 3 ? fileIn('cph:' + c.id, 'Photo of the result') : ''}${btn(ic('check') + nx, 'step', `data-id="${esc(c.id)}" data-v="${c.step + 1}"`, '', key)}</div>`
  : !nx ? `<p class="sx-ok">${ic('check')} Resolved ${esc(ago(c.resolvedAt))}. 7-day clean check: day ${Math.min(7, Math.max(0, Math.floor((Date.now() - (c.resolvedAt || 0)) / 86400000)))} of 7.</p>` : ''}</article>`;
}
function evidenceBox(ev){
  if (ev.loading) return `<p class="sx-note">${spin()} Opening…</p>`;
  if (ev.err) return `<p class="sx-err">${esc(ev.err)}</p>`;
  const who = ev.who ? en('who_' + ev.who, ev.who) : '';
  return `<div class="sx-ev"><p class="sx-muted">${ic('eye')} Officials only. Never shown in public.</p>${ev.url ? `<img src="${esc(ev.url)}" alt="Proof photo sent by the citizen">` : ev.video ? '<p>The citizen marked a video. Ask them to share it on a call-back if needed.</p>' : ''}${who ? `<p><b>Who:</b> ${esc(who)}${ev.whoId ? ' · ' + esc(ev.whoId) : ''}</p>` : ''}</div>`;
}
function complaints(s){
  const F = Z.cf, me = Z.who.id;
  let list = (s.complaints || []).filter(c => F === 'all' || (F === 'mine' ? c.assignee === me && c.step < 3 : F === 'open' ? c.step < 3 : c.step === 3));
  const fl = [['open', 'Open'], ['done', 'Resolved'], ['all', 'All']];
  if (Z.who.role === 'marshal') fl.unshift(['mine', 'Assigned to me']);
  return `<div class="sx-row sx-filters">${fl.map(([k, l]) => `<button type="button" class="sx-pill ${F === k ? 'on' : ''}" data-sx="cf" data-v="${k}">${l}</button>`).join('')}<span class="sx-muted">${list.length} shown · reports about a person or staff member never appear on the public map</span></div>
<div class="sx-grid">${list.map(complaintCard).join('') || '<p class="sx-note">No complaints here.</p>'}</div>`;
}

/* pickups */
function pickupCard(p){
  const role = Z.who.role, key = 'p:' + p.id, active = ['finding', 'scheduled', 'onway', 'arrived'].includes(p.status), est = p.est || {};
  const pv = vehicles().filter(v => v.pickups && v.status !== 'broken' && v.status !== 'off');
  let acts = '';
  if ((role === 'officer' || role === 'agent') && ['finding', 'scheduled'].includes(p.status))
    acts += `<select class="sx-in" data-in="pv:${esc(p.id)}" aria-label="Vehicle"><option value="">Any free vehicle</option>${pv.map(v => `<option value="${esc(v.vehicleNo)}"${Z.inp['pv:' + p.id] === v.vehicleNo ? ' selected' : ''}>${esc(v.vehicleNo)}${v.driverName ? ' · ' + esc(v.driverName) : ''}</option>`).join('')}</select>` + btn(ic('truck') + 'Send vehicle', 'pk-assign', `data-id="${esc(p.id)}"`, '', key);
  if (role === 'officer' && p.status === 'onway') acts += btn(ic('check') + 'Mark arrived', 'pickup', `data-id="${esc(p.id)}" data-v="arrive"`, 'soft', key);
  if (role === 'officer' && (['onway', 'arrived'].includes(p.status) || (p.status === 'done' && p.finalKg == null))) acts += inp('kg:' + p.id, 'Weighed kg', 'number', '120px') + btn('Confirm weight', 'weigh', `data-id="${esc(p.id)}"`, 'soft', key + 'w');
  if ((role === 'officer' || role === 'agent') && active) acts += confirmBtn('Cancel booking', 'pk-cancel', p.id, 'ghost');
  return `<article class="sx-card"><div class="sx-row"><span class="sx-id">${esc(p.id)}</span>${chip(PST[p.status] || p.status, p.status === 'done' ? 's3' : p.status === 'cancelled' ? 'off' : 's1')}</div>
<h3>${ic('truck')} ${esc(en('wt_' + p.type, p.type))} · about ${esc(est.kg)} kg <span class="sx-muted">(${esc(est.min)} to ${esc(est.max)} kg, ${est.src === 'ai' ? 'AI photo estimate' : 'size chosen'})</span></h3>
${(est.items || []).length ? `<p class="sx-tags">${est.items.map(x => chip(x)).join('')}</p>` : ''}
<p class="sx-line">${ic('home')}<span>${esc(p.addr || 'No address')}${p.home ? ` · <a href="${gmap(p.home)}" target="_blank" rel="noopener">map</a>` : ''}</span></p>
<p class="sx-muted">${esc(p.name || 'Citizen')} · ${esc(phone(p.phone))} · ${esc(en('when_' + p.when, p.when))} · ${esc(en('veh_' + p.veh, p.veh))}${p.aiVeh ? ' (AI pick)' : ''} · booked ${esc(ago(p.createdAt))}</p>
<p>Price: <b>${p.finalPrice != null ? (p.finalPrice ? inr(p.finalPrice) : 'Free') + ' (weighed ' + esc(p.finalKg) + ' kg)' : p.price ? inr(p.price) + ' estimate' : 'Free'}</b>${p.driver ? ` · ${esc(p.driver.name || '')} ${esc(p.driver.vehicleNo)}` : ''}</p>
${acts ? `<div class="sx-actions">${acts}</div>` : ''}</article>`;
}
function pickups(s){
  const F = Z.pf, act = ['finding', 'scheduled', 'onway', 'arrived'];
  const list = (s.pickups || []).filter(p => F === 'all' || (F === 'active' ? act.includes(p.status) : !act.includes(p.status)));
  return `<div class="sx-row sx-filters">${[['active', 'Active'], ['closed', 'Done and cancelled'], ['all', 'All']].map(([k, l]) => `<button type="button" class="sx-pill ${F === k ? 'on' : ''}" data-sx="pf" data-v="${k}">${l}</button>`).join('')}<span class="sx-muted">"Now" bookings get a free pickup vehicle automatically; send one yourself for scheduled bookings.</span></div>
<div class="sx-grid">${list.map(pickupCard).join('') || '<p class="sx-note">No bookings here.</p>'}</div>`;
}
function saleCard(x){
  const key = 's:' + x.id, role = Z.who.role, items = Object.keys(x.q || {}).filter(k => x.q[k] > 0).map(k => chip(en('rc_' + k, k) + ' ' + x.q[k] + ' kg')).join('');
  let acts = '';
  if (x.status === 'booked') acts = inp('skg:' + x.id, 'Weighed kg', 'number', '120px') + btn(ic('check') + 'Mark collected', 'sale', `data-id="${esc(x.id)}" data-v="collect"`, '', key);
  else if (x.status === 'collected' && role === 'officer') acts = btn(ic('recycle') + 'Mark paid by UPI', 'sale', `data-id="${esc(x.id)}" data-v="pay"`, '', key);
  return `<article class="sx-card"><div class="sx-row"><span class="sx-id">${esc(x.id)}</span>${chip(x.status === 'paid' ? 'Paid' : x.status === 'collected' ? 'Collected' : 'Booked', x.status === 'paid' ? 's3' : 's1')}</div>
<h3>${ic('recycle')} ${esc(x.finalKg != null ? x.finalKg : x.kg)} kg · ${esc(inr(x.finalAmt != null ? x.finalAmt : x.amt))}</h3><p class="sx-tags">${items}</p>
<p class="sx-muted">${esc(x.name || 'Citizen')}${x.phone ? ' · ' + esc(phone(x.phone)) : ''} · pickup ${esc(day(x.slot))}, 9 to 11 AM</p>${x.addr ? `<p class="sx-line">${ic('home')}<span>${esc(x.addr)}</span></p>` : ''}
${acts ? `<div class="sx-actions">${acts}</div>` : ''}</article>`;
}
function sales(s){ return `<div class="sx-grid">${(s.sales || []).map(saleCard).join('') || '<p class="sx-note">No recyclable pickups booked yet.</p>'}</div>`; }
function callbackCard(c){
  const key = 'cb:' + c.id;
  return `<article class="sx-card"><div class="sx-row"><span class="sx-id">${esc(c.id)}</span>${chip(c.status === 'open' ? 'Call needed' : 'Called', c.status === 'open' ? 'warn' : 's3')}${chip((c.urgency || 'medium') + ' urgency', c.urgency === 'high' ? 'warn' : '')}</div>
<h3>${ic('phone')} ${esc(c.name || 'Citizen')} · <a href="tel:+91${esc(c.phone)}">${esc(phone(c.phone))}</a></h3>
<p class="sx-muted">${esc(CBC[c.cat] || c.cat)}${c.dept ? ' · ' + esc(c.dept) : ''}${c.street ? ' · ' + esc(c.street) : ''} · ${esc(ago(c.createdAt))}${c.ai ? ' · sorted by AI' : ''}</p>
${c.ai && c.summary ? `<p><b>${esc(c.summary)}</b></p>` : ''}<blockquote class="sx-quote">${esc(c.text)}</blockquote>${c.advice ? `<p class="sx-muted">Advice given: ${esc(c.advice)}</p>` : ''}
${c.status === 'open' ? `<div class="sx-actions">${inp('cbn:' + c.id, 'What was agreed on the call')}${btn(ic('check') + 'Mark called', 'callback', `data-id="${esc(c.id)}"`, '', key)}</div>` : c.note ? `<p class="sx-ok">${ic('check')} ${esc(c.note)}</p>` : ''}</article>`;
}
function callbacks(s){ const L = (s.callbacks || []).slice().sort((a, b) => (a.status === 'open' ? 0 : 1) - (b.status === 'open' ? 0 : 1) || b.createdAt - a.createdAt); return `<div class="sx-grid">${L.map(callbackCard).join('') || '<p class="sx-note">No call-back requests yet.</p>'}</div>`; }

/* agent: a complaint from someone who phoned in */
function caller(){
  const C = Z.caller || (Z.caller = {phone: '', name: '', street: '', cat: 'dumping', place: '', details: ''});
  return `<section class="sx-card sx-narrow wide"><h2>File a complaint for a caller</h2><p class="sx-muted">For citizens who phone in. If the number is new, a citizen account is made for it, and they can log in later with the same number.</p>
<form class="sx-form" data-sxform="caller"><div class="sx-f2"><label class="sx-lbl">Caller's mobile<input class="sx-in big" data-cf="phone" value="${esc(C.phone)}" inputmode="numeric" maxlength="10" required></label><label class="sx-lbl">Name<input class="sx-in big" data-cf="name" value="${esc(C.name)}"></label></div>
<div class="sx-f2"><label class="sx-lbl">Street<input class="sx-in big" data-cf="street" value="${esc(C.street)}"></label><label class="sx-lbl">Problem<select class="sx-in big" data-cf="cat">${SEED.CATS.map(k => `<option value="${k}"${C.cat === k ? ' selected' : ''}>${esc(en('cat_' + k, k))}</option>`).join('')}</select></label></div>
<label class="sx-lbl">Where exactly<input class="sx-in big" data-cf="place" value="${esc(C.place)}" placeholder="Landmark or address" required></label>
<label class="sx-lbl">What the caller said<textarea class="sx-in big" rows="3" data-cf="details">${esc(C.details)}</textarea></label>
<div class="sx-actions"><button class="sx-btn" type="submit"${Z.busy.caller ? ' disabled' : ''}>${Z.busy.caller ? spin() : ic('check')}File the complaint</button></div></form></section>`;
}

/* places */
function placeForm(){
  const F = Z.place, T = (o, k) => (F[o] || {})[k] || '';
  return `<section class="sx-card"><div class="sx-row"><h3 class="grow">${ic('pin')} ${F.id ? 'Edit place' : 'New place'}</h3><button type="button" class="sx-btn ghost sm" data-sx="pl-close">${ic('x')}Close</button></div>
<p class="sx-muted" id="pl-pin">${esc(pinText(F))}</p><p class="sx-muted">Tap the map to put or move the pin.</p>
<div class="sx-actions tight sx-seg">${[['g', 'Green: give waste here'], ['r', 'Red: cleaned, no dumping'], ['y', 'Yellow: watched']].map(([k, l]) => `<button type="button" class="${F.k === k ? 'on' : ''}" data-sx="pl-kind" data-v="${k}"><span class="dot ${k}"></span>${l}</button>`).join('')}</div>
<div class="sx-f3">${['en', 'hi', 'kn'].map(l => `<label class="sx-lbl">Name (${l === 'en' ? 'English' : l === 'hi' ? 'Hindi' : 'Kannada'})<input class="sx-in big" data-pf="name.${l}" value="${esc(T('name', l))}"${l === 'en' ? ' required' : ''}></label>`).join('')}</div>
<div class="sx-f3">${['en', 'hi', 'kn'].map(l => `<label class="sx-lbl">Note for citizens (${l})<input class="sx-in big" data-pf="note.${l}" value="${esc(T('note', l))}"></label>`).join('')}</div>
${F.k === 'g' ? `<div class="sx-f2"><label class="sx-lbl">Opening hours (English)<input class="sx-in big" data-pf="hours.en" value="${esc(T('hours', 'en'))}" placeholder="Mon to Sat, 8 AM to 6 PM"></label><label class="sx-lbl">What it takes (English)<input class="sx-in big" data-pf="accepts.en" value="${esc(T('accepts', 'en'))}" placeholder="Dry waste, e-waste"></label></div>` : ''}
<label class="sx-lbl">Local facts for the AI (why waste piles up here)<input class="sx-in big" data-pf="facts" value="${esc(F.facts || '')}"></label>
<p class="sx-muted">Leave Hindi or Kannada empty to show the English text.</p>
<div class="sx-actions">${btn(ic('check') + 'Save place', 'pl-save', '', '', 'pl')}${F.id ? confirmBtn('Delete place', 'pl-del', F.id, 'ghost') : ''}</div></section>`;
}
function places(s){
  const officer = Z.who.role === 'officer';
  const card = p => {
    const a = Z.ai[p.id], n = (p.r7 || []).reduce((x, y) => x + y, 0), key = 'sp:' + p.id;
    return `<article class="sx-card"><div class="sx-row"><span class="dot ${p.k} lg"></span><h3 class="grow">${esc(p.name.en)}</h3>${p.k !== 'g' ? bars(p.r7 || []) : ''}</div>
<p class="sx-muted">${esc(KIND[p.k])}${p.k !== 'g' ? ' · ' + n + (n === 1 ? ' report' : ' reports') + ' in 7 days' : ''}${p.cleanedAt ? ' · cleaned ' + esc(ago(p.cleanedAt)) : ''} · <a href="${gmap([p.lat, p.lng])}" target="_blank" rel="noopener">map</a></p>
${p.facts ? `<p><b>Local facts:</b> ${esc(p.facts)}</p>` : ''}
${(p.rep || []).length ? `<details class="sx-tl"><summary>Latest reports</summary><ol>${p.rep.slice().reverse().slice(0, 6).map(r => `<li>${esc(r)}</li>`).join('')}</ol></details>` : ''}
${p.k !== 'g' && (p.rep || []).length ? (a ? (a.loading ? `<p class="sx-note">${spin()} Finding the cause…</p>` : a.err ? `<p class="sx-err">${esc(a.err)}</p>` : `<div class="sx-ai">${ic('spark')}<div><b>Why it keeps coming back (${esc(a.confidence)} confidence)</b><p><b>Pattern:</b> ${esc(a.pattern)}</p><p><b>Cause:</b> ${esc(a.cause)}</p><p><b>Fix:</b> ${esc(a.fix)}</p></div></div>`) : btn(ic('spark') + 'Find the cause with AI', 'spot-ai', `data-id="${esc(p.id)}"`, 'ghost sm')) : ''}
<div class="sx-actions">${p.k !== 'g' ? `${fileIn('clean:' + p.id, 'Photo of the clean spot')}${btn(ic('check') + 'Mark cleaned', 'sp-clean', `data-id="${esc(p.id)}"`, '', key)}${p.k !== 'y' ? btn(ic('eye') + 'Put under watch', 'sp-watch', `data-id="${esc(p.id)}"`, 'ghost sm', key) : ''}` : ''}${officer ? btn(ic('edit') + 'Edit', 'pl-edit', `data-id="${esc(p.id)}"`, 'ghost sm') : ''}</div></article>`;
  };
  return `<div class="sx-split"><div class="sx-mapcol">${officer ? `<div class="sx-row sx-filters">${btn(ic('plus') + 'Add a place', 'pl-new', '', 'sm')}<span class="sx-muted">Green = give waste here, red = cleaned and no dumping, yellow = watched. A red place turns yellow by itself after ${SEED.RED_TO_YELLOW_AT} new reports in 7 days.</span></div>` : `<p class="sx-muted sx-pad">Clean a red or yellow place, add a photo, then mark it cleaned. Citizens see the change at once.</p>`}
${Z.place ? placeForm() : ''}<div class="sx-map" data-smap="places"></div>${wasteKey()}</div>
<div class="sx-col">${(s.spots || []).map(card).join('') || '<p class="sx-note">No places yet.</p>'}</div></div>`;
}
function bars(r7){ const mx = Math.max(1, ...r7); return `<span class="sx-bars" role="img" aria-label="${r7.reduce((a, b) => a + b, 0)} reports in 7 days">${r7.map(v => `<i style="height:${Math.max(8, v / mx * 100)}%"></i>`).join('')}</span>`; }

/* fleet, routes and the weekly schedule */
function fleet(s){
  const V = vehicles(), F = Z.veh, R = Z.rt, sch = Z.sched || (Z.sched = {dryDays: settings().dryDays.slice(), slot: settings().slot});
  const vehForm = `<form class="sx-card sx-form" data-sxform="veh"><h3>${ic('truck')} ${F && F.edit ? 'Edit ' + esc(F.vehicleNo) : 'Add a vehicle'}</h3>
<div class="sx-f2"><label class="sx-lbl">Registration number<input class="sx-in big" data-vf="vehicleNo" value="${esc(F ? F.vehicleNo : '')}" placeholder="KA 02 HF 2290"${F && F.edit ? ' readonly' : ''} required></label>
<label class="sx-lbl">Type<select class="sx-in big" data-vf="kind">${[['auto', 'Auto tipper (up to 300 kg)'], ['truck', 'Mini truck (up to 1,000 kg)']].map(([k, l]) => `<option value="${k}"${(F ? F.kind : 'auto') === k ? ' selected' : ''}>${l}</option>`).join('')}</select></label></div>
<div class="sx-f2"><label class="sx-lbl">Driver's name<input class="sx-in big" data-vf="driverName" value="${esc(F ? F.driverName : '')}"></label><label class="sx-lbl">Driver's mobile<input class="sx-in big" data-vf="driverPhone" value="${esc(F ? F.driverPhone : '')}" inputmode="numeric" maxlength="10"></label></div>
<label class="sx-tog"><input type="checkbox" data-vf="pickups"${F && F.pickups ? ' checked' : ''}> Also does home pickups</label>
<div class="sx-actions"><button class="sx-btn" type="submit">${ic('check')}Save vehicle</button>${F ? `<button type="button" class="sx-btn ghost sm" data-sx="veh-close">Cancel</button>` : ''}</div></form>`;
  const vrow = v => `<tr><td><b>${esc(v.vehicleNo)}</b><br><small>${v.kind === 'truck' ? 'Mini truck' : 'Auto tipper'}${v.pickups ? ' · home pickups' : ''}</small></td><td>${esc(v.driverName || '-')}<br><small>${esc(phone(v.driverPhone))}</small></td><td>${routeOf(v) ? esc(routeOf(v).name) : '-'}</td><td>${chip(VST[v.status] || v.status, v.status === 'broken' ? 'warn' : v.status === 'ok' ? 's3' : '')}<br><small id="vs-${esc(v.vehicleNo.replace(/\W/g, ''))}">${esc(posText(v.pos))}</small></td>
<td class="sx-acts">${btn(ic('edit') + 'Edit', 'veh-edit', `data-id="${esc(v.vehicleNo)}"`, 'ghost sm')}<select class="sx-in sm" data-vstatus="${esc(v.vehicleNo)}" aria-label="Status">${Object.keys(VST).map(k => `<option value="${k}"${v.status === k ? ' selected' : ''}>${VST[k]}</option>`).join('')}</select>${confirmBtn('Delete', 'veh-del', v.vehicleNo, 'ghost')}</td></tr>`;
  const rtForm = R ? `<section class="sx-card sx-form"><div class="sx-row"><h3 class="grow">${ic('route')} ${R.id ? 'Edit route' : 'New route'}</h3><button type="button" class="sx-btn ghost sm" data-sx="rt-close">${ic('x')}Close</button></div>
<div class="sx-f2"><label class="sx-lbl">Name<input class="sx-in big" data-rf="name" value="${esc(R.name)}" placeholder="Ideal Homes, Block C"></label>
<label class="sx-lbl">Vehicle<select class="sx-in big" data-rf="vehicleNo"><option value="">None yet</option>${V.map(v => `<option value="${esc(v.vehicleNo)}"${R.vehicleNo === v.vehicleNo ? ' selected' : ''}>${esc(v.vehicleNo)}${routeOf(v) && routeOf(v).id !== R.id ? ' (now on ' + esc(routeOf(v).name) + ')' : ''}</option>`).join('')}</select></label></div>
<label class="sx-lbl">Streets on this route (comma between them)<input class="sx-in big" data-rf="streets" value="${esc(R.streets)}" placeholder="1st Cross, 2nd Cross, 3rd Cross"></label>
<div class="sx-row">${COLORS.map(c => `<button type="button" class="sx-color${R.color === c ? ' on' : ''}" style="background:${c}" data-sx="rt-color" data-v="${c}" aria-label="Colour ${c}"></button>`).join('')}</div>
<p class="sx-lbl">Path <span class="sx-muted" id="rt-n">${R.path.length} points</span></p>
<div class="sx-actions tight">${R.drawing ? btn(ic('check') + 'Stop drawing', 'rt-draw', '', 'soft sm') : btn(ic('edit') + 'Draw on the map', 'rt-draw', '', 'ghost sm')}${btn('Undo last point', 'rt-undo', '', 'ghost sm')}${btn('Clear', 'rt-clear', '', 'ghost sm')}${R.id ? btn(ic('gps') + "Use today's GPS trail", 'rt-trail', '', 'ghost sm', 'rt') : ''}</div>
${R.drawing ? '<p class="sx-hint">Tap the map at each turn, in the order the vehicle drives.</p>' : ''}<div class="sx-map" data-smap="route"></div>${wasteKey()}
<div class="sx-actions">${btn(ic('check') + 'Save route', 'rt-save', '', '', 'rt')}${R.id ? confirmBtn('Delete route', 'rt-del', R.id, 'ghost') : ''}</div></section>` : '';
  return `<div class="sx-grid2"><div>
<section class="sx-card"><div class="sx-row"><h3 class="grow">${ic('route')} Routes</h3>${btn(ic('plus') + 'New route', 'rt-new', '', 'sm')}</div>
${routes().map(r => `<div class="sx-rrow"><span class="sx-sw" style="background:${esc(r.color)}"></span><div class="grow"><b>${esc(r.name)}</b><small>${esc((r.streets || []).join(', ') || 'No streets listed')} · ${esc(r.vehicleNo || 'no vehicle')} · ${(r.path || []).length} points</small></div>${btn(ic('edit') + 'Edit', 'rt-edit', `data-id="${esc(r.id)}"`, 'ghost sm')}</div>`).join('') || '<p class="sx-muted">No routes yet.</p>'}
<p class="sx-muted">Starter routes are rough outlines. Draw each route along its real streets, or let the driver run it once with location on and use that day's GPS trail.</p></section>
${rtForm}
<section class="sx-card sx-form"><h3>${ic('clock')} Weekly schedule</h3><p class="sx-muted">Dry-waste days (wet waste is collected every day)</p>
<div class="sx-row">${DOW.map((d, i) => `<label class="sx-tog"><input type="checkbox" data-dow="${i}"${sch.dryDays.includes(i) ? ' checked' : ''}> ${d}</label>`).join('')}</div>
<label class="sx-lbl">Usual time<input class="sx-in big" data-sch="slot" value="${esc(sch.slot)}"></label><div class="sx-actions">${btn(ic('check') + 'Save schedule', 'sch-save', '', '', 'sch')}</div></section>
</div><div>${vehForm}
<section class="sx-card"><h3>${ic('truck')} Vehicles (${V.length})</h3><div class="sx-tablewrap"><table class="sx-table"><thead><tr><th>Vehicle</th><th>Driver</th><th>Route</th><th>Status</th><th></th></tr></thead><tbody>${V.map(vrow).join('')}</tbody></table></div>
<p class="sx-muted">A driver's phone becomes the vehicle's tracker when their staff account is linked to the vehicle (Staff tab).</p></section></div></div>`;
}

/* staff accounts */
function team(s){
  const F = Z.sf, V = vehicles();
  const form = `<form class="sx-card sx-form" data-sxform="staff"><h3>${ic('user')} ${F && F.edit ? 'Edit ' + esc(F.id) : 'Add a staff member'}</h3>
<div class="sx-f2"><label class="sx-lbl">Staff ID (for logging in)<input class="sx-in big" data-sf="id" value="${esc(F ? F.id : '')}" placeholder="ravi.k" autocapitalize="none"${F && F.edit ? ' readonly' : ''} required></label><label class="sx-lbl">Name<input class="sx-in big" data-sf="name" value="${esc(F ? F.name : '')}" required></label></div>
<div class="sx-f2"><label class="sx-lbl">Role<select class="sx-in big" data-sf="role">${SEED.ROLES.map(r => `<option value="${r}"${(F ? F.role : 'driver') === r ? ' selected' : ''}>${ROLE[r]}</option>`).join('')}</select></label><label class="sx-lbl">Mobile<input class="sx-in big" data-sf="phone" value="${esc(F ? F.phone : '')}" inputmode="numeric" maxlength="10"></label></div>
${(F ? F.role : 'driver') === 'driver' ? `<label class="sx-lbl">Vehicle they drive<select class="sx-in big" data-sf="vehicleNo"><option value="">None</option>${V.map(v => `<option value="${esc(v.vehicleNo)}"${F && F.vehicleNo === v.vehicleNo ? ' selected' : ''}>${esc(v.vehicleNo)}</option>`).join('')}</select></label>` : ''}
<div class="sx-f2"><label class="sx-lbl">${F && F.edit ? 'New PIN (leave empty to keep)' : 'PIN (4 to 6 digits)'}<input class="sx-in big" data-sf="pin" value="${esc(F ? F.pin || '' : '')}" inputmode="numeric" maxlength="6" type="password" autocomplete="new-password"></label>
${F && F.edit ? `<label class="sx-tog sx-mt"><input type="checkbox" data-sf="active"${F.active ? ' checked' : ''}> Can log in</label>` : ''}</div>
<div class="sx-actions"><button class="sx-btn" type="submit"${Z.busy.staff ? ' disabled' : ''}>${ic('check')}Save</button>${F ? `<button type="button" class="sx-btn ghost sm" data-sx="sf-close">Cancel</button>` : ''}</div></form>`;
  return `<div class="sx-grid2"><div><section class="sx-card"><h3>${ic('user')} Staff accounts</h3><div class="sx-tablewrap"><table class="sx-table"><thead><tr><th>Name</th><th>Role</th><th>Vehicle</th><th>Last login</th><th></th></tr></thead><tbody>
${(s.staff || []).map(x => `<tr class="${x.active ? '' : 'off'}"><td><b>${esc(x.name)}</b><br><small>${esc(x.id)}${x.phone ? ' · ' + esc(phone(x.phone)) : ''}</small></td><td>${esc(ROLE[x.role])}${x.active ? '' : ' · ' + chip('Cannot log in', 'off')}</td><td>${esc(x.vehicleNo || '-')}</td><td>${esc(x.lastLoginAt ? ago(x.lastLoginAt) : 'never')}</td><td>${btn(ic('edit') + 'Edit', 'sf-edit', `data-id="${esc(x.id)}"`, 'ghost sm')}</td></tr>`).join('')}</tbody></table></div>
<p class="sx-muted">Each person logs in with their staff ID and PIN, from any phone or computer with the KasaTrace link.</p></section></div><div>${form}</div></div>`;
}

/* notices to a route's citizens */
function notices(s){
  const N = Z.inp;
  return `<div class="sx-grid2"><form class="sx-card sx-form" data-sxform="notice"><h3>${ic('bell')} Send a notice</h3><p class="sx-muted">Goes to every verified citizen on the route, in their app, right away.</p>
<label class="sx-lbl">To<select class="sx-in big" data-in="nt-route"><option value="">All routes</option>${routes().map(r => `<option value="${esc(r.id)}"${N['nt-route'] === r.id ? ' selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label>
<label class="sx-lbl">Message<textarea class="sx-in big" rows="3" data-in="nt-msg" maxlength="300" placeholder="No collection on Friday because of the festival.">${esc(N['nt-msg'] || '')}</textarea></label>
<div class="sx-actions"><button class="sx-btn" type="submit"${Z.busy.notice ? ' disabled' : ''}>${Z.busy.notice ? spin() : ic('bell')}Send notice</button></div></form>
<section class="sx-card"><h3>Sent</h3>${(s.notices || []).map(n => `<div class="sx-rrow"><div class="grow"><b>${esc(n.routeName || 'All routes')}</b> <span class="sx-muted">· ${esc(when(n.at))} · ${esc(n.count)} citizens</span><p>${esc(n.message)}</p></div></div>`).join('') || '<p class="sx-muted">None yet.</p>'}</section></div>`;
}

/* my account (all roles) and the ward settings (officer) */
function settingsView(s){
  const officer = Z.who.role === 'officer', pinMode = !(DATA.api && DATA.api.staffMode === 'owner');
  const RC = Z.rates || (Z.rates = Object.fromEntries(((s.rates && s.rates.length) ? s.rates : SEED.RATES).map(r => [r.k, r.rate])));
  return `<div class="sx-grid2"><div>
${pinMode ? `<form class="sx-card sx-form" data-sxform="pin"><h3>${ic('user')} Change my PIN</h3><div class="sx-f2"><label class="sx-lbl">Current PIN<input class="sx-in big" type="password" inputmode="numeric" data-in="pin-cur" autocomplete="current-password"></label><label class="sx-lbl">New PIN (4 to 6 digits)<input class="sx-in big" type="password" inputmode="numeric" data-in="pin-new" autocomplete="new-password"></label></div><div class="sx-actions"><button class="sx-btn" type="submit">${ic('check')}Change PIN</button></div></form>` : ''}
<section class="sx-card"><h3>${ic('db')} Where the data is kept</h3><p><b>${esc(DATA.label)}</b></p><p class="sx-muted">${DATA.mode === 'server' ? 'The KasaTrace server keeps everything in its SQLite database and the uploaded photos on its disk. Phones reach it through the public link.' : DATA.mode === 'claude' ? 'This page keeps data in its Claude database, shared live with everyone who opens it. Photos go to the page\'s file storage.' : 'This copy keeps its data in this browser only.'}</p></section>
</div><div>${officer ? `<section class="sx-card sx-form"><h3>${ic('recycle')} Recycling rates (₹ per kg)</h3><div class="sx-f3">${Object.keys(RC).map(k => `<label class="sx-lbl">${esc(en('rc_' + k, k))}<input class="sx-in big" type="number" min="0" step="1" data-rate="${esc(k)}" value="${esc(RC[k])}"></label>`).join('')}</div><div class="sx-actions">${btn(ic('check') + 'Save rates', 'rates-save', '', '', 'rates')}</div></section>
<section class="sx-card"><div class="sx-row"><h3 class="grow">${ic('truck')} Simulated trucks</h3><button type="button" class="tog ${settings().sim ? 'on' : ''}" role="switch" aria-checked="${settings().sim}" aria-label="Simulated trucks" data-sx="sim"></button></div><p class="sx-muted">For presentations. Vehicles with no live GPS drive their routes; citizens see them marked "Simulated". Turn it off for real use.</p></section>
<section class="sx-card sx-danger"><h3>${ic('alert')} Clear test data</h3><p class="sx-muted">Clear today's reports on the map, runs and missed-pickup alerts. Places go back to their starting colours.</p>${confirmBtn('Clear map reports', 'reset-map', '', 'ghost')}
<p class="sx-muted">Also delete every complaint, pickup, recyclable booking, call-back, notification and notice. Citizen and staff accounts, confirmed homes, vehicles and routes are kept.</p>${confirmBtn('Clear all activity', 'reset-all', '', 'ghost')}</section>` : ''}</div></div>`;
}

/* driver: my route, my location, my pickups */
function drive(s){
  const v = s.myVehicle, r = s.myRoute, run = s.myRun, sim = settings().sim;
  if (!v) return `<section class="sx-card sx-narrow"><h2>No vehicle linked</h2><p>Your account is not linked to a vehicle yet. Ask the ward officer to link it in the Staff tab.</p></section>`;
  const running = run && !run.endedAt, broken = v.status === 'broken';
  const gpsLine = G.on ? (G.err ? `<span class="sx-err">${esc(G.err)}</span>` : G.last ? `Sharing your location · accuracy ${Math.round(G.last.acc || 0)} m · ${G.ok ? 'sent ' + secs(G.ok) : 'sending…'}${G.sendErr ? ' · ' + esc(G.sendErr) : ''}` : `${spin()} Finding your location…`) : 'Location is not being shared.';
  const pk = (s.pickups || []).filter(p => p.status !== 'cancelled'), missedHere = (s.missedStreets || []).filter(m => r && m.routeId === r.id);
  return `<div class="sx-drive">
<section class="sx-card sx-dcard${broken ? ' bad' : ''}"><div class="sx-row"><span class="sx-sw big" style="background:${esc(r ? r.color : '#5B6B62')}"></span><div class="grow"><h2>${esc(v.vehicleNo)}</h2><p class="sx-muted">${v.kind === 'truck' ? 'Mini truck' : 'Auto tipper'}${r ? ' · ' + esc(r.name) : ' · no route today'}${r && (r.streets || []).length ? ' · ' + esc(r.streets.join(', ')) : ''}</p></div>${chip(broken ? 'Broken down' : running ? 'Collection on' : 'Not started', broken ? 'warn' : running ? 's3' : '')}</div>
${broken ? `<p class="sx-err">Reported broken down${v.note ? ': ' + esc(v.note) : ''}. The ward office will send another vehicle; citizens on your route have been told.</p>` : ''}
<div class="sx-big">${r && !broken ? (running ? `<button type="button" class="sx-btn big ghost" data-sx="run-end"${Z.busy.run ? ' disabled' : ''}>${ic('stop')}End today's collection</button>` : `<button type="button" class="sx-btn big" data-sx="run-start"${Z.busy.run ? ' disabled' : ''}>${ic('play')}Start collection</button>`) : ''}
<button type="button" class="sx-btn big ${G.on ? 'soft' : 'ghost'}" data-sx="gps">${ic('gps')}${G.on ? 'Stop sharing location' : 'Share my location'}</button></div>
<p class="sx-gps" id="sx-gps">${gpsLine}</p>
${G.on ? `<p class="sx-hint">Keep this screen open while you drive. ${G.wake ? 'The screen will stay on.' : 'Turn off screen lock, or keep tapping the screen now and then.'}</p>` : ''}
${sim && !G.on ? '<p class="sx-muted">Simulated trucks are on, so the ward map shows a moving truck for you until you share your location.</p>' : ''}</section>
<div class="sx-map" data-smap="drive"></div>${wasteKey()}
${missedHere.length ? `<section class="sx-card"><h3>${ic('alert')} Missed on your route, last 7 days</h3>${missedList(missedHere)}</section>` : ''}
${pk.length ? `<h2 class="sx-h">My pickups</h2><div class="sx-grid">${pk.map(p => {
    const key = 'p:' + p.id, est = p.est || {};
    return `<article class="sx-card"><div class="sx-row"><span class="sx-id">${esc(p.id)}</span>${chip(PST[p.status] || p.status, p.status === 'done' ? 's3' : 's1')}</div>
<h3>${esc(en('wt_' + p.type, p.type))} · about ${esc(est.kg)} kg</h3><p class="sx-line">${ic('home')}<span>${esc(p.addr || 'No address')}</span></p>
<p class="sx-muted">${esc(p.name || 'Citizen')} · <a href="tel:+91${esc(p.phone)}">${esc(phone(p.phone))}</a></p>
<div class="sx-actions">${p.home ? `<a class="sx-btn ghost sm" href="${gdir(p.home)}" target="_blank" rel="noopener">${ic('nav')}Directions</a>` : ''}
${p.status === 'onway' ? btn(ic('check') + "I've arrived", 'pickup', `data-id="${esc(p.id)}" data-v="arrive"`, '', key) : ''}
${['onway', 'arrived'].includes(p.status) || (p.status === 'done' && p.finalKg == null) ? inp('kg:' + p.id, 'Weighed kg', 'number', '120px') + btn(ic('check') + 'Weigh and finish', 'weigh', `data-id="${esc(p.id)}"`, '', key + 'w') : ''}
${p.status === 'done' && p.finalKg != null ? `<span class="sx-ok">${ic('check')} ${esc(p.finalKg)} kg · ${p.finalPrice ? esc(inr(p.finalPrice)) : 'free'}</span>` : ''}</div></article>`;
  }).join('')}</div>` : ''}
${(s.sales || []).length ? `<h2 class="sx-h">Recyclables to collect</h2><div class="sx-grid">${s.sales.map(saleCard).join('')}</div>` : ''}
${!broken ? `<section class="sx-card sx-danger"><h3>${ic('alert')} Breakdown</h3><p class="sx-muted">If your vehicle cannot continue, report it. The ward office and the citizens on your route are told at once.</p><div class="sx-actions">${inp('bk-note', 'What happened (optional)')}${confirmBtn('Report breakdown', 'breakdown', v.vehicleNo, 'warn')}</div></section>` : ''}
</div>`;
}

/* ---------- drawing ---------- */
function render(force){
  const root = $('#staff'); if (!root || !Z.on) return;
  const a = document.activeElement;
  if (!force && a && root.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && root.firstChild){ Z.pending = true; return; }
  unmountMaps();
  const y = window.scrollY;
  root.innerHTML = head() + (Z.who ? tabs() + `<main class="sx-main" id="sx-main">${body()}</main>` : loginView());
  window.scrollTo(0, y);
  mountMaps();
}
function updGps(){
  const el = $('#sx-gps'); if (!el) return;
  el.innerHTML = G.on ? (G.err ? `<span class="sx-err">${esc(G.err)}</span>` : G.last ? `Sharing your location · accuracy ${Math.round(G.last.acc || 0)} m · ${G.ok ? 'sent ' + secs(G.ok) : 'sending…'}${G.sendErr ? ' · ' + esc(G.sendErr) : ''}` : `${spin()} Finding your location…`) : 'Location is not being shared.';
  fill('drive');
}

/* ---------- the driver's phone as the vehicle's GPS tracker ---------- */
function gpsStart(){
  if (!navigator.geolocation){ G.on = true; G.err = 'This phone or browser cannot share its location.'; render(true); return; }
  if (G.watch != null) return;
  G.on = true; G.err = ''; G.sendErr = '';
  G.watch = navigator.geolocation.watchPosition(p => {
    G.err = '';
    G.last = {lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy, speed: p.coords.speed, heading: p.coords.heading, at: Date.now()};
    sendGps(); updGps();
  }, e => { G.err = e && e.code === 1 ? 'Location permission is off. Allow location for this site in your browser, then tap Share again.' : 'Could not get the location yet. Move to an open area.'; updGps(); },
  {enableHighAccuracy: true, maximumAge: 3000, timeout: 20000});
  G.beat = setInterval(() => { if (G.last && Date.now() - G.sent > 15000) sendGps(true); updGps(); }, 5000);   // standing still still counts as live
  wakeLock(); render(true);
}
function gpsStop(){
  if (G.watch != null && navigator.geolocation) navigator.geolocation.clearWatch(G.watch);
  G.watch = null; clearInterval(G.beat); G.beat = null; G.on = false; G.err = '';
  if (G.wake){ try { G.wake.release(); } catch (e) {} G.wake = null; }
  render(true);
}
async function sendGps(force){
  const L = G.last; if (!L || !Z.who) return;
  if (!force && Date.now() - G.sent < 3000) return;
  G.sent = Date.now();
  try {
    await DATA.call('driverGps', {lat: L.lat, lng: L.lng, speed: L.speed != null ? L.speed * 3.6 : null, heading: L.heading, acc: L.acc});
    G.ok = Date.now(); G.sendErr = '';
  } catch (e){ G.sendErr = (e && e.message) || 'Could not send'; }
  updGps();
}
async function wakeLock(){ try { if ('wakeLock' in navigator){ G.wake = await navigator.wakeLock.request('screen'); G.wake.addEventListener('release', () => { G.wake = null; }); } } catch (e) { G.wake = null; } }
document.addEventListener('visibilitychange', () => { if (!document.hidden && G.on && !G.wake) wakeLock(); if (!document.hidden && Z.on && Z.who){ loadSoon(); pollFleet(); } });

/* ---------- actions ---------- */
function editPlace(id){
  const p = ((Z.snap && Z.snap.spots) || []).find(x => x.id === id); if (!p) return;
  Z.place = {id: p.id, k: p.k, lat: p.lat, lng: p.lng, name: Object.assign({}, p.name), note: Object.assign({}, p.note || {}), hours: Object.assign({}, p.hours || {}), accepts: Object.assign({}, p.accepts || {}), facts: p.facts || ''};
  render(true); const f = $('#staff .sx-mapcol'); if (f) f.scrollIntoView({block: 'start', behavior: 'smooth'});
}
function openReview(id){
  const s = Z.snap, all = [].concat(s.pending || [], Z.citizens || []);
  const u = all.find(x => x.id === id); if (!u) return;
  const {v, chg, ask} = askOf(u);
  const pin = v.status === 'verified' && !chg ? (u.home || v.proposed || null) : (ask.proposed || u.home || null);
  const near = pin ? nearestRouteTo(pin) : null;
  const byStreet = routes().find(r => (r.streets || []).some(x => SEED.norm(x) === SEED.norm(u.street)));
  let routeId = u.routeId || '';   // a new pin, or a citizen without a route yet: suggest the route nearest the pin
  if (chg || !routeId) routeId = (near && near.d <= 400 && near.route.id) || (byStreet && byStreet.id) || routeId || (routes()[0] && routes()[0].id) || '';
  Z.ver = {uid: u.id, user: u, ref: chg ? u.home : (v.status === 'pending' ? v.proposed : null), refTitle: chg ? 'Their current home' : 'Where the citizen placed it',
    lat: pin ? pin[0] : null, lng: pin ? pin[1] : null, routeId, street: u.street || ''};
  delete FIT.verify; delete VIEWS.verify;
  render(true); window.scrollTo({top: 0, behavior: 'smooth'});
}
async function loadCitizens(){
  Z.citizens = null; render(true);
  try { Z.citizens = await DATA.call('staffCitizens', Z.inp.vq || '', Z.vf); } catch (e) { Z.citizens = []; Z.err = (e && e.message) || 'Could not load.'; }
  render(true);
}
async function photoOf(key){ const f = Z.files[key]; return f ? shrink(f) : null; }

document.addEventListener('click', e => {
  if (!Z.on) return;
  const el = e.target.closest('#staff [data-sx]'); if (!el) return;
  const a = el.dataset.sx, id = el.dataset.id, v = el.dataset.v;
  switch (a){
    case 'tab': Z.tab = v; Z.err = ''; Z.msg = ''; try { sessionStorage.setItem('kt-staff-tab', v); } catch (x) {} render(true); window.scrollTo(0, 0); if (v === 'verify' && Z.vf !== 'pending' && !Z.citizens) loadCitizens(); pollFleet(); break;
    case 'cf': Z.cf = v; render(true); break;
    case 'pf': Z.pf = v; render(true); break;
    case 'vf': Z.vf = v; if (v !== 'pending') loadCitizens(); else render(true); break;
    case 'dismiss': Z.err = ''; render(true); break;
    case 'ask': Z.confirm = v; render(true); setTimeout(() => { if (Z.confirm === v){ Z.confirm = ''; render(); } }, 6000); break;
    case 'logout': if (G.on) gpsStop(); DATA.call('staffLogout').catch(() => {}); Z.who = null; Z.snap = null; Z.fleet = null; Z.ver = Z.place = Z.rt = Z.veh = Z.sf = null; stop(); render(true); break;
    case 'owner-role': DATA.call('staffLogin', v).then(r => { Z.who = r.staff; Z.tab = null; render(true); begin(); }).catch(x => { Z.login.err = (x && x.message) || 'Could not open.'; render(true); }); break;
    case 'file-clear': delete Z.files[v]; render(true); break;
    case 'sel': Z.sel = Z.sel === v ? null : v; { const x = vehicles().find(y => y.vehicleNo === v); if (x && x.pos && MAPS.live) MAPS.live.setView([x.pos.lat, x.pos.lng], Math.max(16, MAPS.live.view().zoom)); } render(true); break;
    case 'sim': act('staffSettings', [{sim: !settings().sim}], 'sim', settings().sim ? 'Simulated trucks are off.' : 'Simulated trucks are on.').then(() => pollFleet()); break;
    case 'rep-open': Z.inp['rep-open:' + id] = '1'; render(true); break;
    case 'replace': { const no = Z.inp['rep:' + id]; if (!no){ Z.err = 'Choose the vehicle to send.'; render(true); break; } act('staffReplaceVehicle', [id, no], 'rep:' + id, no + ' now covers the route. Its citizens have been told.').then(() => { delete Z.inp['rep-open:' + id]; pollFleet(); }); break; }
    case 'vbroken': if (el.dataset.ok) act('staffVehicleStatus', [id, 'broken', ''], 'vs:' + id, id + ' is marked broken down. Citizens on its route have been told.').then(() => pollFleet()); break;
    case 'vstatus': act('staffVehicleStatus', [id, v, ''], 'vs:' + id, id + ' is back in service.').then(() => pollFleet()); break;
    case 'ver-open': openReview(id); break;
    case 'ver-close': Z.ver = null; render(true); break;
    case 'ver-ok': {
      const V = Z.ver; if (!V) break;
      const {chg, wait} = askOf(V.user), who = V.user.name || 'The citizen';
      act('staffVerify', [{uid: V.uid, action: 'approve', routeId: V.routeId, street: V.street, lat: V.lat, lng: V.lng}], 'ver',
        chg ? who + "'s home is moved. Their truck follows the new pin." : wait ? who + "'s home is confirmed. They can now track their truck." : 'Saved.')
        .then(r => { if (r){ Z.ver = null; if (Z.vf !== 'pending') loadCitizens(); render(true); } });
      break;
    }
    case 'ver-no': case 'ver-remove': {
      const V = Z.ver, why = (Z.inp['ver-reason'] || '').trim(); if (!V) break;
      if (!why){ Z.err = 'Write the reason, so the citizen can fix it.'; render(true); break; }
      act('staffVerify', [{uid: V.uid, action: a === 'ver-remove' ? 'remove' : 'reject', reason: why}], 'ver', a === 'ver-remove' ? 'The confirmation is taken back. The citizen has been told why.' : 'The citizen has been told why.')
        .then(r => { if (r){ Z.ver = null; delete Z.inp['ver-reason']; if (Z.vf !== 'pending') loadCitizens(); render(true); } });
      break;
    }
    case 'evidence': (async () => {
      Z.ev[id] = {loading: true}; render(true);
      try { const r = await DATA.call('staffEvidence', id); Z.ev[id] = {who: r.who, whoId: r.whoId, video: r.video, url: r.photo || ''}; }
      catch (x){ Z.ev[id] = {err: (x && x.message) || 'Could not open the evidence.'}; }
      render(true);
    })(); break;
    case 'assign': { const sid = Z.inp['as:' + id]; if (!sid){ Z.err = 'Choose who should handle it.'; render(true); break; } act('staffAssign', [id, sid], 'as:' + id, 'Assigned.'); break; }
    case 'step': (async () => { const photo = +v === 3 ? await photoOf('cph:' + id) : null; const r = await act('staffSetStep', [id, +v, Z.inp['note:' + id] || '', photo], 'c:' + id, 'Updated. The citizen has been told.'); if (r){ delete Z.inp['note:' + id]; delete Z.files['cph:' + id]; } })(); break;
    case 'pk-assign': act('staffPickup', [id, 'assign', {vehicleNo: Z.inp['pv:' + id] || ''}], 'p:' + id, 'Vehicle sent. The citizen can track it.'); break;
    case 'pickup': act('staffPickup', [id, v], 'p:' + id); break;
    case 'weigh': { const kg = parseFloat(Z.inp['kg:' + id]); if (!(kg > 0)){ Z.err = 'Enter the weighed kg first.'; render(true); break; } act('staffPickup', [id, 'weigh', {kg}], 'p:' + id + 'w', 'Weight saved. The citizen sees the final price.'); break; }
    case 'pk-cancel': if (el.dataset.ok) act('staffPickup', [id, 'cancel'], 'p:' + id); break;
    case 'sale': act('staffSale', [id, v, v === 'collect' ? (parseFloat(Z.inp['skg:' + id]) || undefined) : undefined], 's:' + id); break;
    case 'callback': act('staffCallback', [id, Z.inp['cbn:' + id] || ''], 'cb:' + id); break;
    case 'sp-clean': (async () => { const photo = await photoOf('clean:' + id); if (!photo && Z.who.role === 'marshal'){ Z.err = 'Add a photo of the cleaned place first.'; render(true); return; } const r = await act('staffSetSpot', [id, 'r', true, photo], 'sp:' + id, 'Marked cleaned.'); if (r) delete Z.files['clean:' + id]; })(); break;
    case 'sp-watch': act('staffSetSpot', [id, 'y', false, null], 'sp:' + id, 'Now under watch.'); break;
    case 'spot-ai': (async () => {
      const s = (Z.snap.spots || []).find(x => x.id === id); if (!s) return;
      Z.ai[id] = {loading: true}; render(true);
      try { const o = await spotAI(s); Z.ai[id] = {pattern: String(o.pattern || ''), cause: String(o.cause || ''), fix: String(o.fix || ''), confidence: ['low', 'medium', 'high'].includes(o.confidence) ? o.confidence : 'medium'}; }
      catch (x){ Z.ai[id] = {err: x && x.code === 'na' ? 'AI is not available here. On the server, add ANTHROPIC_API_KEY to .env.' : 'The AI could not answer. Try again.'}; }
      render(true);
    })(); break;
    case 'pl-new': Z.place = {id: null, k: 'g', lat: null, lng: null, name: {}, note: {}, hours: {}, accepts: {}, facts: ''}; render(true); break;
    case 'pl-edit': editPlace(id); break;
    case 'pl-close': Z.place = null; render(true); break;
    case 'pl-kind': Z.place.k = v; render(true); break;
    case 'pl-save': { const F = Z.place; if (!F) break; act('staffSaveSpot', [{id: F.id || undefined, k: F.k, lat: F.lat, lng: F.lng, name: F.name, note: F.note, hours: F.k === 'g' ? F.hours : null, accepts: F.k === 'g' ? F.accepts : null, facts: F.facts}], 'pl', 'Place saved. Citizens see it on the map now.').then(r => { if (r){ Z.place = null; render(true); } }); break; }
    case 'pl-del': if (el.dataset.ok) act('staffDeleteSpot', [id], 'pl', 'Place deleted.').then(() => { Z.place = null; render(true); }); break;
    case 'rt-new': Z.rt = {id: null, name: '', vehicleNo: '', streets: '', color: COLORS[routes().length % COLORS.length], path: [], drawing: true}; delete FIT.route; render(true); break;
    case 'rt-edit': { const r = routes().find(x => x.id === id); if (!r) break; Z.rt = {id: r.id, name: r.name, vehicleNo: r.vehicleNo || '', streets: (r.streets || []).join(', '), color: r.color, path: (r.path || []).map(p => p.slice()), drawing: false}; delete FIT.route; render(true); break; }
    case 'rt-close': Z.rt = null; render(true); break;
    case 'rt-color': Z.rt.color = v; render(true); break;
    case 'rt-draw': Z.rt.drawing = !Z.rt.drawing; render(true); break;
    case 'rt-undo': Z.rt.path.pop(); fill('route'); { const t = $('#rt-n'); if (t) t.textContent = Z.rt.path.length + ' points'; } break;
    case 'rt-clear': Z.rt.path = []; fill('route'); { const t = $('#rt-n'); if (t) t.textContent = '0 points'; } break;
    case 'rt-trail': act('staffTrailToPath', [Z.rt.id], 'rt', "The route now follows today's GPS trail.").then(r => { if (r){ Z.rt.path = (r.path || []).map(p => p.slice()); delete FIT.route; render(true); } }); break;
    case 'rt-save': { const R = Z.rt; act('staffSaveRoute', [{id: R.id || undefined, name: R.name, vehicleNo: R.vehicleNo || null, streets: R.streets.split(',').map(x => x.trim()).filter(Boolean), color: R.color, path: R.path}], 'rt', 'Route saved.').then(r => { if (r){ Z.rt = null; render(true); pollFleet(); } }); break; }
    case 'rt-del': if (el.dataset.ok) act('staffDeleteRoute', [id], 'rt', 'Route deleted.').then(r => { if (r){ Z.rt = null; render(true); } }); break;
    case 'veh-edit': { const x = vehicles().find(y => y.vehicleNo === id); if (!x) break; Z.veh = {edit: true, vehicleNo: x.vehicleNo, kind: x.kind, driverName: x.driverName || '', driverPhone: x.driverPhone || '', pickups: !!x.pickups, status: x.status}; render(true); break; }
    case 'veh-close': Z.veh = null; render(true); break;
    case 'veh-del': if (el.dataset.ok) act('staffDeleteVehicle', [id], 'vd:' + id, id + ' deleted.'); break;
    case 'sch-save': act('staffSettings', [{dryDays: Z.sched.dryDays, slot: Z.sched.slot}], 'sch', 'Schedule saved.').then(() => { Z.sched = null; }); break;
    case 'sf-edit': { const x = ((Z.snap && Z.snap.staff) || []).find(y => y.id === id); if (!x) break; Z.sf = {edit: true, id: x.id, name: x.name, role: x.role, phone: x.phone || '', vehicleNo: x.vehicleNo || '', active: x.active, pin: ''}; render(true); window.scrollTo({top: 0, behavior: 'smooth'}); break; }
    case 'sf-close': Z.sf = null; render(true); break;
    case 'rates-save': act('staffRates', [Z.rates], 'rates', 'Rates saved. Citizens see them now.').then(() => { Z.rates = null; }); break;
    case 'reset-map': if (el.dataset.ok) act('staffReset', ['map'], 'reset', 'Map reports cleared.'); break;
    case 'reset-all': if (el.dataset.ok) act('staffReset', ['all'], 'reset', 'All activity cleared.'); break;
    case 'run-start': if (!G.on) gpsStart(); act('driverRun', ['start'], 'run', "Collection started. Citizens on your route have been told."); break;
    case 'run-end': act('driverRun', ['end'], 'run', 'Collection ended for today.').then(() => { if (G.on) gpsStop(); }); break;
    case 'gps': if (G.on) gpsStop(); else gpsStart(); break;
    case 'breakdown': if (el.dataset.ok) act('staffVehicleStatus', [id, 'broken', Z.inp['bk-note'] || ''], 'bk', 'Breakdown reported. The ward office has been told.').then(() => { delete Z.inp['bk-note']; }); break;
  }
});
const setDeep = (o, path, v) => { const k = path.split('.'); let x = o; for (let i = 0; i < k.length - 1; i++) x = x[k[i]] || (x[k[i]] = {}); x[k[k.length - 1]] = v; };
document.addEventListener('input', e => {
  const el = e.target; if (!Z.on || !el.closest || !el.closest('#staff')) return;
  const d = el.dataset || {};
  if (d.in) Z.inp[d.in] = el.value;
  if (d.login) Z.login[d.login] = el.value;
  if (d.vr && Z.ver) Z.ver[d.vr] = el.value;
  if (d.pf && Z.place) setDeep(Z.place, d.pf, el.value);
  if (d.rf && Z.rt) Z.rt[d.rf] = el.value;
  if (d.vf){ Z.veh = Z.veh || {}; Z.veh[d.vf] = el.type === 'checkbox' ? el.checked : el.value; }
  if (d.sf){ Z.sf = Z.sf || {role: 'driver'}; Z.sf[d.sf] = el.type === 'checkbox' ? el.checked : el.value; }
  if (d.cf && Z.caller) Z.caller[d.cf] = el.value;
  if (d.sch && Z.sched) Z.sched[d.sch] = el.value;
  if (d.rate && Z.rates) Z.rates[d.rate] = +el.value || 0;
});
document.addEventListener('change', async e => {
  const el = e.target; if (!Z.on || !el.closest || !el.closest('#staff')) return;
  const d = el.dataset || {};
  if (d.file){ const f = el.files && el.files[0]; if (f && /^image\//.test(f.type)){ Z.files[d.file] = f; render(true); } return; }
  if (d.layer){ Z.layers[d.layer] = el.checked; fill('live'); return; }
  if (d.dow != null && Z.sched){ const i = +d.dow; Z.sched.dryDays = el.checked ? Array.from(new Set(Z.sched.dryDays.concat([i]))).sort() : Z.sched.dryDays.filter(x => x !== i); return; }
  if (d.vstatus){ act('staffVehicleStatus', [d.vstatus, el.value, ''], 'vs:' + d.vstatus, d.vstatus + ': ' + (VST[el.value] || el.value)).then(() => pollFleet()); return; }
  if (d.vr === 'routeId' && Z.ver){ Z.ver.routeId = el.value; fill('verify'); render(true); return; }
  if (d.sf === 'role'){ Z.sf = Z.sf || {}; Z.sf.role = el.value; render(true); return; }
});
document.addEventListener('focusout', () => { if (Z.pending) setTimeout(() => { const a = document.activeElement; if (Z.pending && !(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))){ Z.pending = false; render(); } }, 150); });
document.addEventListener('submit', async e => {
  const f = e.target, k = f.dataset && f.dataset.sxform; if (!k || !Z.on) return;
  e.preventDefault();
  if (k === 'login'){
    try { const r = await DATA.call('staffLogin', Z.login.id.trim(), Z.login.pin); Z.who = r.staff; Z.login.err = ''; Z.login.pin = ''; Z.tab = null; render(true); begin(); }
    catch (x){ Z.login.err = (x && x.message) || 'Wrong staff ID or PIN.'; render(true); }
  }
  if (k === 'vsearch') loadCitizens();
  if (k === 'caller'){
    const C = Z.caller;
    const r = await act('staffFileForCaller', [{phone: C.phone, name: C.name, street: C.street, cat: C.cat, place: C.place, details: C.details}], 'caller', 'Complaint filed for the caller.');
    if (r){ Z.caller = null; Z.msg = 'Complaint ' + r.id + ' filed for ' + phone(C.phone) + '.'; render(true); }
  }
  if (k === 'veh'){
    const F = Z.veh || {};
    const r = await act('staffSaveVehicle', [{vehicleNo: F.vehicleNo, kind: F.kind || 'auto', driverName: F.driverName || '', driverPhone: F.driverPhone || '', pickups: !!F.pickups, status: F.status}], 'veh', 'Vehicle saved.');
    if (r){ Z.veh = null; render(true); pollFleet(); }
  }
  if (k === 'staff'){
    const F = Z.sf || {};
    const r = await act('staffSaveStaff', [{id: F.id, name: F.name, role: F.role || 'driver', phone: F.phone || '', vehicleNo: (F.role || 'driver') === 'driver' ? (F.vehicleNo || null) : null, pin: F.pin || '', active: F.edit ? F.active !== false : true}], 'staff', 'Saved. They can log in with their staff ID and PIN.');
    if (r){ Z.sf = null; render(true); }
  }
  if (k === 'notice'){
    const msg = (Z.inp['nt-msg'] || '').trim();
    if (msg.length < 3){ Z.err = 'Write the message first.'; render(true); return; }
    const r = await act('staffNotice', [{routeId: Z.inp['nt-route'] || null, message: msg}], 'notice');
    if (r){ delete Z.inp['nt-msg']; Z.msg = 'Notice sent to ' + r.count + ' citizens.'; render(true); }
  }
  if (k === 'pin'){
    const r = await act('staffChangePin', [Z.inp['pin-cur'] || '', Z.inp['pin-new'] || ''], 'pin', 'Your PIN is changed.');
    if (r){ delete Z.inp['pin-cur']; delete Z.inp['pin-new']; render(true); }
  }
}, true);
window.addEventListener('hashchange', route);
route();
})();
