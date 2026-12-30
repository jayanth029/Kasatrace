/* KasaTrace citizen website. Team Invictus, HackBites 4.0. */
{
'use strict';
const S = window.KT_STR || {en:{}};
const SEED = window.KTSeed, PR = window.KTPrompts, DATA = window.KTData, KM = window.KTMap;
const NATIVE = {en:'English', hi:'हिन्दी', kn:'ಕನ್ನಡ'};
const ENGN = {en:'English', hi:'Hindi', kn:'Kannada'};
const LOC = {en:'en-IN', hi:'hi-IN', kn:'kn-IN'};
const SIZES = ['16px', '18.5px', '21px'];
const KEY = 'kasatrace-site-v3';
const DAY = 86400000;
const $ = (q, r) => (r || document).querySelector(q);
const $$ = (q, r) => Array.from((r || document).querySelectorAll(q));
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const wait = ms => new Promise(r => setTimeout(r, ms));
const sum = a => a.reduce((x, y) => x + y, 0);
const r6 = v => Math.round(v * 1e6) / 1e6;
const staffShown = () => document.body.classList.contains('staff-mode');

/* ---------- state ---------- */
function startOfDay(d){ const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
/* Device settings and a cached copy of this citizen's data. The data itself lives in the backend (see data.js). */
function fresh(){
  return {
    v:3, lang:null, mode:'light', size:0, readAloud:true, logged:false,
    user:{name:'', phone:'', address:'', street:'', verified:false, routeId:null, home:null, verify:{status:'none'}},
    complaints:[], notifs:[], sales:[], missed:{count:0, mine:false, alertedAt:0},
    prefs:Object.assign({}, SEED.DEFAULT_PREFS), spots:[], mapReports:[], missedStreets:[], route:null, pickup:null,
    sched:{dryDays:SEED.WARD.dryDays, slot:SEED.WARD.slot}, rates:SEED.RATES, ward:{center:SEED.WARD.center, zoom:SEED.WARD.zoom}, bkSeen:''
  };
}
let st = fresh();
try {
  const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (raw && raw.v === 3) st = Object.assign(fresh(), raw);
  else {
    const old = JSON.parse(localStorage.getItem('kasatrace-demo-v1') || 'null');   // keep the look settings from the demo build
    if (old) st = Object.assign(fresh(), {lang:old.lang || null, mode:old.mode || 'light', size:old.size || 0, readAloud:old.readAloud !== false});
    try { localStorage.removeItem('kasatrace-demo-v1'); } catch (e) {}
  }
} catch (e) {}
function save(){ try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} }
let skew = 0;
const now = () => Date.now() + skew;
const spots = () => (st.spots && st.spots.length) ? st.spots : SEED.SPOTS;
let trk = null;   // where this citizen's area truck is (from the backend, refreshed every few seconds)

const freshRF = () => ({cat:null, file:null, url:'', video:false, ai:null, placeMode:'home', place:'', spotId:null, who:'unknown', whoId:'', details:'', confirm:false,
  lat:null, lng:null, acc:null, locBusy:false, locMsg:'', errs:{}, sentId:null, sending:false});
const freshBK = () => ({type:null, aiType:null, kg:0, veh:'auto', aiVeh:null, when:'now', addr:st.user.address, phase:'form', file:null, url:'', ai:null, est:null, lat:null, lng:null, locBusy:false, locErr:''});
const freshSell = () => ({q:{}, slot:0, done:null});
const freshVF = () => ({lat:null, lng:null, acc:null, gps:null, method:null, locBusy:false, locMsg:'', address:st.user.address || '', street:st.user.street || '', errs:{}, sending:false, editing:false});
const U = {tab:'home', stack:[], repTab:'new', rf:freshRF(), bk:freshBK(), sell:freshSell(), vf:freshVF(),
  chat:[], chatDraft:'', chatBusy:false, cb:{text:'', phase:'form', result:null, err:''},
  login:{step:'phone', phone:'', otp:'', err:''}, mapFilter:'all', spotAI:{}, sheet:null, call:null,
  speaking:false, lastView:''};

/* ---------- words ---------- */
function raw(k){ const L = S[st.lang] || S.en || {}; if (L[k] != null) return L[k]; if (S.en && S.en[k] != null) return S.en[k]; return k; }
function fill(s, v, enc){ return v ? s.replace(/\{(\w+)\}/g, (m, n) => v[n] == null ? m : (enc ? esc(v[n]) : String(v[n]))) : s; }
const t = (k, v) => fill(raw(k), v, true);
const tt = (k, v) => fill(raw(k), v, false);
const L = o => o ? (o[st.lang] || o.en || '') : '';
const loc = () => LOC[st.lang] || 'en-IN';
function fmt(d, o){ try { return new Intl.DateTimeFormat(loc(), o).format(d); } catch (e) { return new Intl.DateTimeFormat('en-IN', o).format(d); } }
const fTime = ts => fmt(new Date(ts), {hour:'numeric', minute:'2-digit'});
const fDM = d => fmt(new Date(d), {day:'numeric', month:'short'});
const fDow = d => fmt(new Date(d), {weekday:'short'});
const fDay = d => fmt(new Date(d), {weekday:'short', day:'numeric', month:'short'});
const fmtEN = d => new Intl.DateTimeFormat('en-IN', {weekday:'long', day:'numeric', month:'long'}).format(d);
function fWhen(ts){ return startOfDay(new Date(ts)).getTime() === startOfDay(new Date()).getTime() ? fTime(ts) : fDM(ts) + ', ' + fTime(ts); }
function fAgo(ts){ const m = Math.round((now() - ts) / 60000); return m < 1 ? tt('ago_now') : m < 60 ? tt('ago_min', {n:m}) : tt('ago_h', {n:Math.round(m / 60)}); }
const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
const fPhone = p => (p && p.length === 10) ? p.slice(0, 5) + ' ' + p.slice(5) : (p || '');
function firstName(){ return ((st.user.name || '').trim().split(/\s+/)[0]) || ''; }
const slotText = () => !st.sched.slot || st.sched.slot === SEED.WARD.slot ? tt('usual_slot') : st.sched.slot;
const isDry = d => (st.sched.dryDays || []).includes(new Date(d).getDay());
const rates = () => (Array.isArray(st.rates) && st.rates.length ? st.rates : SEED.RATES);

/* ---------- icons and pictures ---------- */
const IC = {
  home:'<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  flag:'<path d="M5 21V4"/><path d="M5 4h12l-2.5 4.5L17 13H5"/>',
  map:'<path d="M9 4 3 6.5V20l6-2.5 6 2.5 6-2.5V4l-6 2.5z"/><path d="M9 4v13.5M15 6.5V20"/>',
  truck:'<path d="M2.5 6.5h11v9h-11z"/><path d="M13.5 9.5h4l3 3.2v2.8h-7"/><circle cx="6.5" cy="17" r="1.9"/><circle cx="17" cy="17" r="1.9"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
  chat:'<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/>',
  recycle:'<path d="M20 12a8 8 0 0 1-13.6 5.7"/><path d="M4 12a8 8 0 0 1 13.6-5.7"/><path d="M17.6 3v3.7h-3.7"/><path d="M6.4 21v-3.7h3.7"/>',
  pin:'<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  bell:'<path d="M6 16v-5a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  gear:'<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.9 1.9M16.6 16.6l1.9 1.9M5.5 18.5l1.9-1.9M16.6 7.4l1.9-1.9"/>',
  speaker:'<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18.2 6.5a7.8 7.8 0 0 1 0 11"/>',
  stop:'<rect x="6.5" y="6.5" width="11" height="11" rx="2"/>',
  mic:'<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21"/>',
  camera:'<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  check:'<path d="M5 12.5 10 17.5 19 7"/>',
  x:'<path d="M6 6l12 12M18 6 6 18"/>',
  left:'<path d="M15 5 8 12l7 7"/>',
  right:'<path d="m9 5 7 7-7 7"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  minus:'<path d="M5 12h14"/>',
  globe:'<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3z"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  moon:'<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  send:'<path d="M4 12 20 4l-5.5 16-3-6.5z"/><path d="M11.5 13.5 20 4"/>',
  alert:'<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.2v.3"/>',
  shield:'<path d="M12 3 4.5 6v6c0 4.4 3.2 7.9 7.5 9 4.3-1.1 7.5-4.6 7.5-9V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
  spark:'<path d="M12 3.5l1.7 4.8 4.8 1.7-4.8 1.7L12 16.5l-1.7-4.8L5.5 10l4.8-1.7z"/><path d="M18.5 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z"/>',
  logout:'<path d="M14.5 4H19v16h-4.5"/><path d="M10 8l-4 4 4 4M6 12h10"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4.5 21a7.5 7.5 0 0 1 15 0"/>',
  phone:'<path d="M5 3.5h3.5L10 8l-2.2 1.6a11 11 0 0 0 6.6 6.6L16 14l4.5 1.5V19a2 2 0 0 1-2 2A16.5 16.5 0 0 1 3 5.5a2 2 0 0 1 2-2z"/>',
  eye:'<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  leaf:'<path d="M5 19c0-8 5.5-13.5 15-15-1 10-6.5 15-15 15z"/><path d="M5 19l7.5-7.5"/>',
  sofa:'<path d="M4 11V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3"/><path d="M3 12a2 2 0 0 1 4 0v2h10v-2a2 2 0 0 1 4 0v5H3z"/><path d="M5 17v2M19 17v2"/>',
  drop:'<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>',
  box:'<path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5 12 12l8.5-4.5M12 12v9"/>',
  staff:'<circle cx="9" cy="7" r="3"/><path d="M3.5 20a5.5 5.5 0 0 1 11 0"/><path d="M17 4v11M14.5 15h5"/>',
  dump:'<path d="M3 20h18"/><path d="M6 20l2-6h8l2 6"/><path d="M9.5 14l1-4h3l1 4"/><path d="M12 3v4"/>',
  bag:'<path d="M6 8h12l-1 12H7z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/>',
  dots:'<circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/>',
  card:'<rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="8.5" cy="11" r="2"/><path d="M5.5 16c.6-1.6 1.7-2.4 3-2.4s2.4.8 3 2.4M14 10h4M14 13h3"/>'
};
const ic = (n, c) => `<svg class="ic ${c || ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n] || ''}</svg>`;
const logo = (s = 36) => `<svg class="logo" width="${s}" height="${s}" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="12" fill="var(--brand)"/><path d="M20 32s-8.5-7.4-8.5-14.2a8.5 8.5 0 0 1 17 0C28.5 24.6 20 32 20 32z" fill="var(--brand-ink)"/><path d="M16.6 20.8c.2-3.6 2.4-5.8 6.6-6.3-.3 4-2.6 6.2-6.6 6.3z" fill="var(--brand)"/></svg>`;
const spin = () => '<span class="spin" aria-hidden="true"></span>';
const heroArt = () => `<svg class="hero-art" viewBox="0 0 120 80" aria-hidden="true"><path d="M4 70C30 70 30 40 60 40s30-28 56-28" fill="none" stroke="currentColor" stroke-width="3" stroke-dasharray="2 7" stroke-linecap="round"/><circle cx="116" cy="12" r="5" fill="currentColor"/><g transform="translate(46 30)"><rect x="0" y="2" width="18" height="12" rx="2" fill="currentColor"/><path d="M18 5h6l4 4v5H18z" fill="currentColor"/><circle cx="5" cy="15" r="2.8" fill="currentColor"/><circle cx="22" cy="15" r="2.8" fill="currentColor"/></g></svg>`;
function artSvg(){
  return `<svg class="art" viewBox="0 0 320 150" aria-hidden="true">
<circle cx="276" cy="34" r="17" fill="var(--sun)"/>
<rect x="0" y="112" width="320" height="38" fill="var(--brand-soft)"/><rect x="0" y="121" width="320" height="15" fill="var(--road-edge)"/>
<path d="M8 128.5h22M50 128.5h22M92 128.5h22M134 128.5h22M176 128.5h22M218 128.5h22M260 128.5h22M302 128.5h18" stroke="var(--road)" stroke-width="3"/>
<rect x="18" y="62" width="58" height="50" rx="4" fill="var(--house1)"/><path d="M12 64 47 38 82 64z" fill="var(--roof)"/><rect x="40" y="88" width="14" height="24" rx="2" fill="var(--door)"/><rect x="25" y="74" width="10" height="10" rx="2" fill="var(--win)"/><rect x="60" y="74" width="10" height="10" rx="2" fill="var(--win)"/>
<rect x="88" y="72" width="46" height="40" rx="4" fill="var(--house2)"/><path d="M83 74 111 52 139 74z" fill="var(--roof)"/><rect x="104" y="92" width="12" height="20" rx="2" fill="var(--door)"/>
<rect x="153" y="92" width="6" height="20" fill="var(--trunk)"/><circle cx="156" cy="80" r="16" fill="var(--tree)"/>
<g transform="translate(196 76)"><path d="M5 6h24v30H5a5 5 0 0 1-5-5V11a5 5 0 0 1 5-5z" fill="var(--bin-wet)"/><path d="M29 6h24a5 5 0 0 1 5 5v20a5 5 0 0 1-5 5H29z" fill="var(--bin-dry)"/><path d="M58 14h20l12 12v12H58z" fill="var(--brand)"/><path d="M66 18h10l7 8H66z" fill="var(--win)"/><circle cx="16" cy="40" r="7" fill="var(--wheel)"/><circle cx="74" cy="40" r="7" fill="var(--wheel)"/></g>
</svg>`;
}

/* ---------- fixed lists ---------- */
const CATS = [{k:'dumping', icon:'dump'}, {k:'person', icon:'eye'}, {k:'staff', icon:'staff'}, {k:'missed', icon:'truck'}, {k:'other', icon:'dots'}];
const CICON = {dumping:'dump', person:'eye', staff:'staff', missed:'truck', other:'dots'};
const WHO = {person:['unknown', 'house', 'vehicle'], staff:['collector', 'sweeper', 'official']};
const SIZE_EST = {s:{kg:3, min:1, max:5}, m:{kg:8, min:6, max:12}, l:{kg:25, min:15, max:50}};
const SCREEN_KEY = {report:'svc_report', track:'tab_track', map:'svc_map', book:'svc_book', kasa:'tab_kasa', sell:'svc_sell', callback:'request_call', settings:'settings', verify:'ver_title'};
const CBKEY = {missed:'cat_missed', dumping:'cat_dumping', staff:'cat_staff', billing:'cbc_billing', app:'cbc_app', other:'cat_other'};

/* ---------- the drawn map (used where street-map tiles cannot load) ---------- */
function drawnBase(){
  const C = [150, 200, 250, 300];
  const tx = (x, y, s, cls, anc, rot) => `<text x="${x}" y="${y}" class="${cls || 'ml'}"${anc ? ` text-anchor="${anc}"` : ''}${rot ? ` transform="rotate(${rot} ${x} ${y})"` : ''}>${esc(s)}</text>`;
  let s = `<svg class="map" viewBox="0 0 360 460" preserveAspectRatio="none" aria-hidden="true"><rect width="360" height="460" fill="var(--land)"/>`;
  s += '<rect x="64" y="324" width="122" height="76" rx="16" fill="var(--park)"/><g fill="var(--tree)">' + [[84, 344], [110, 360], [138, 342], [164, 364], [92, 382], [150, 384]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="7"/>`).join('') + '</g>';
  s += '<rect x="222" y="324" width="112" height="96" rx="14" fill="var(--campus)"/>';
  const bands = [[158, 192], [208, 242], [258, 292]], xs = [[80, 124], [132, 196], [214, 268], [276, 322]];
  s += '<g fill="var(--block)">' + bands.map(([a, b]) => xs.map(([x1, x2]) => `<rect x="${x1}" y="${a}" width="${x2 - x1}" height="${b - a}" rx="5"/>`).join('')).join('') + '</g>';
  const R = [['M-10 74 L370 24', 22, 18], ['M205 46 L205 470', 16, 12], ...C.map(y => [`M64 ${y} L336 ${y}`, 12, 8]), ['M70 140 L70 306', 12, 8], ['M330 140 L330 306', 12, 8]];
  s += R.map(([d, w]) => `<path d="${d}" stroke="var(--road-edge)" stroke-width="${w}" fill="none" stroke-linecap="round"/>`).join('');
  s += R.map(([d, , w]) => `<path d="${d}" stroke="var(--road)" stroke-width="${w}" fill="none" stroke-linecap="round"/>`).join('');
  s += '<path d="M-10 74 L370 24" stroke="var(--metro)" stroke-width="3" stroke-dasharray="9 6" fill="none"/>';
  s += '<g transform="translate(106 59)"><rect x="-9" y="-9" width="18" height="18" rx="5" fill="var(--metro)"/><text y="4" text-anchor="middle" class="mm">M</text></g>';
  s += '<path d="M193 52V42a12 12 0 0 1 24 0v10" stroke="var(--arch)" stroke-width="4" fill="none" stroke-linecap="round"/>';
  s += '<path d="M31 440h18v-8l-9-10-9 10z" fill="var(--temple)"/>';
  s += tx(252, 44, tt('m_mysore'), 'ml strong', null, -7.5) + tx(78, 86, tt('m_metro')) + tx(222, 67, tt('m_arch')) + tx(216, 132, tt('m_ideal'), 'ml strong');
  C.forEach((y, i) => { s += tx(6, y + 3.5, tt('m_c' + (i + 1))); });
  s += tx(278, 366, tt('m_gat1'), 'ml strong', 'middle') + tx(278, 380, tt('m_gat2'), 'ml strong', 'middle') + tx(54, 438, tt('m_temple'));
  return s + '</svg>';
}

window.KTDrawn = drawnBase;   // the staff version draws the same fallback map

/* ---------- maps on the screen ---------- */
const MAPS = {}, MAPVIEW = {}, FITKEY = {};
const REFIT = new Set();   // maps that drop their kept view at the next redraw, to centre on a new location
function unmountMaps(){ for (const k of Object.keys(MAPS)){ try { if (REFIT.has(k)) delete MAPVIEW[k]; else MAPVIEW[k] = MAPS[k].view(); MAPS[k].destroy(); } catch (e) {} delete MAPS[k]; } REFIT.clear(); }
function mountMaps(){
  if (!KM) return;
  $$('[data-map]').forEach(el => {
    const name = el.dataset.map;
    const w = st.ward || {};
    const m = KM.create(el, {center:w.center || SEED.WARD.center, zoom:w.zoom || SEED.WARD.zoom, tiles:DATA.tiles !== false, toXY:SEED.toXY, drawn:drawnBase,
      label:tt('map_alt'), onTap:TAPS[name] || null});
    MAPS[name] = m;
    if (TAPS[name]) m.setPicking(true);
    if (MAPVIEW[name]){ m.setView(MAPVIEW[name].center, MAPVIEW[name].zoom); m.fit([]); }
    fillMap(name);
  });
}
const TAPS = {
  verify: ll => {
    const F = U.vf, g = F.gps; F.lat = ll.lat; F.lng = ll.lng; F.errs.pin = false;
    // a small correction within the phone's accuracy is still the phone's location; a pin moved farther is checked by the ward office
    if (g && g.acc <= SEED.GPS_VERIFY_ACC_M && SEED.dist([g.lat, g.lng], [ll.lat, ll.lng]) <= Math.max(40, g.acc)){ F.method = 'gps'; F.acc = g.acc; F.locMsg = 'got'; }
    else { F.method = 'map'; F.acc = null; F.locMsg = g ? 'moved' : 'pinned'; }
    fillMap('verify');
    const m = $('#vf-locmsg'); if (m) m.innerHTML = vfMsg(F);
    const b = $('#vf-send'); if (b) b.innerHTML = vfBtn(F);
    const e = $('#vf-pin-err'); if (e) e.remove();
  },
  rgps: ll => { const R = U.rf; R.lat = ll.lat; R.lng = ll.lng; R.acc = null; R.locMsg = 'pinned'; R.errs.place = false; fillMap('rgps'); const m = $('#rf-locmsg'); if (m) m.innerHTML = locMsg(R); }
};
/* The waste map: places, citizens' reports, and streets where the pickup was missed. It is on every map; the Map tab can also show one kind of it. */
function wasteLayer(only, o){
  const all = only === 'all';
  return KM.waste({spots:spots().filter(s => all || s.k === only), reports:reportsFor(only), missed:all || only === 'missed' ? st.missedStreets || [] : []},
    Object.assign({label:wasteName, places:spots()}, o));
}
const reportsFor = only => (st.mapReports || []).filter(r => only === 'all' || only === 'rep' || (only === 'missed' && r.cat === 'missed'));
const missedName = m => m.street || (m.id === st.missed.street && st.user.street) || tt('miss_street');
const missedLine = m => [m.r7[6] ? tt('miss_today', {n:m.r7[6]}) : tt('miss_past'), m.step ? tt(SEED.stepKeys('missed')[m.step]) : ''].filter(Boolean).join(' · ');
const wasteName = (kind, x) => kind === 'spot' ? L(x.name) : kind === 'rep' ? tt('rep_title') + ': ' + tt('cat_' + x.cat) : missedName(x) + ' · ' + tt('m_missed') + ' · ' + missedLine(x);
const openWaste = (kind, x) => () => act({spot:'spot', rep:'rep', missed:'miss'}[kind], null, x.id);
/* what the signs of the waste map mean */
function wasteKey(){
  const M = st.missedStreets || [], sign = (dot, key) => `<span><i class="dot ${dot}"></i>${t(key)}</span>`;
  return `<div class="legend">${sign('miss', 'm_missed')}${M.some(m => !m.open) ? sign('miss past', 'miss_past') : ''}${sign('g', 'legend_green')}${sign('r', 'legend_red')}${sign('y', 'legend_yellow')}${(st.mapReports || []).length ? sign('rep', 'legend_reports') : ''}${st.user.home ? sign('you', 'legend_you') : ''}</div>`;
}
function fillMap(name){
  const m = MAPS[name]; if (!m || !KM) return;
  const I = KM.ICON, mk = [], ln = [];
  let fit = [], fixed = false, key = null;
  const home = st.user.home;
  const W = name === 'map' ? wasteLayer(U.mapFilter, {open:openWaste}) : wasteLayer('all', TAPS[name] ? {small:true, dim:true} : {small:true, names:name === 'kasa', open:openWaste});
  if (name === 'kasa'){
    const R = (trk && trk.route) || st.route;
    if (R && Array.isArray(R.path) && R.path.length > 1){ ln.push({path:R.path, xy:R.pathXY, color:R.color || '#0B7A47', width:5}); fit = fit.concat(R.path); }
    if (home){ mk.push({id:'home', lat:home[0], lng:home[1], html:I.home(), title:tt('legend_you'), z:3, solid:true}); fit.push(home); }
    const v = trk && trk.vehicle;
    if (v && v.pos) mk.push({id:'veh', lat:v.pos.lat, lng:v.pos.lng, xy:alongXY(R, v.pos.lat, v.pos.lng), html:I.truck(R && R.color, v.status), anim:true, z:6, title:v.vehicleNo});
  } else if (name === 'map'){
    const F = U.mapFilter; fit = W.points;
    if (home){ mk.push({id:'home', lat:home[0], lng:home[1], html:I.home(), title:tt('legend_you'), z:5, solid:true}); if (fit.length) fit.push(home); }
    // a new report must not move the map while someone looks at it; only a newly missed street does, when just those are shown
    key = [F, F === 'missed' ? (st.missedStreets || []).map(x => x.id).sort() : 0, spots().length, !!home, !!fit.length].join('|');
  } else if (name === 'book'){
    const p = trk && trk.pickup, at = (p && p.home) || (st.pickup && st.pickup.home) || home;
    if (at){ mk.push({id:'home', lat:at[0], lng:at[1], html:I.home(), title:tt('legend_you'), z:3, solid:true}); fit = [at, SEED.DEPOT]; }
    if (p && p.pos) mk.push({id:'veh', lat:p.pos.lat, lng:p.pos.lng, html:I.truck('#0B7A47'), anim:true, z:6, title:p.vehicleNo || ''});
  } else if (name === 'verify'){
    const F = U.vf, pin = F.lat != null ? [F.lat, F.lng] : null;
    if (pin) mk.push({id:'pin', lat:pin[0], lng:pin[1], html:I.pin('#2563EB'), title:tt('legend_you'), z:5});
    fixed = true; fit = pin ? [pin] : [];
  } else if (name === 'rgps'){
    const R = U.rf, pin = R.lat != null ? [R.lat, R.lng] : null;
    if (pin) mk.push({id:'pin', lat:pin[0], lng:pin[1], html:I.pin('#D9412F'), z:5});
    fixed = true; fit = pin ? [pin] : [];
  } else if (name === 'myhome'){
    if (home){ mk.push({id:'home', lat:home[0], lng:home[1], html:I.home(), z:3, solid:true}); fit = [home]; }
    const R = st.route; if (R && R.path && R.path.length > 1){ ln.push({path:R.path, xy:R.pathXY, color:R.color || '#0B7A47', width:4, opacity:.6}); fit = fit.concat(R.path); }
  }
  m.setLines(ln.concat(W.lines)); m.setMarkers(W.markers.concat(mk));
  if (key == null) key = fixed ? 'fixed' : JSON.stringify(fit.length ? [fit[0], fit[fit.length - 1], fit.length] : []);
  if (FITKEY[name] !== key){
    FITKEY[name] = key;
    if (fixed){ if (!MAPVIEW[name]) m.setView(fit[0] || (st.ward && st.ward.center) || SEED.WARD.center, fit[0] ? 17 : 16); }
    else if (fit.length) m.fit(fit, true, name === 'book' ? 17 : 16);
  }
}
const alongXY = (R, lat, lng) => KM ? KM.alongXY(R, lat, lng) : null;
const repLL = r => (r.lat != null && r.lng != null) ? [r.lat, r.lng] : (r.x != null ? SEED.toLL(r.x, r.y) : null);
function dropMapViews(){ Object.keys(MAPVIEW).forEach(k => delete MAPVIEW[k]); Object.keys(FITKEY).forEach(k => delete FITKEY[k]); }

/* ---------- the area truck: what to tell the citizen ---------- */
function trackInfo(){
  const v = st.user.verify || {status:'none'};
  if (!st.user.verified) return {k:v.status === 'pending' ? 'pending' : 'unverified'};
  const T = trk;
  if (!T) return {k:'loading'};
  if (!T.verified) return {k:T.status === 'pending' ? 'pending' : 'unverified'};
  if (!T.route || !T.vehicle) return {k:'none', T};
  const veh = T.vehicle, pos = veh.pos;
  const base = {T, veh, pos};
  if (T.state === 'broken') return Object.assign({k:'broken'}, base);
  if (T.state === 'not_started') return Object.assign({k:'not_started'}, base);
  if (T.state === 'done') return Object.assign({k:'done'}, base);
  if (!pos || pos.source === 'last') return Object.assign({k:'wait'}, base);
  const e = T.eta;
  if (!e) return Object.assign({k:'running'}, base);
  if (e.near) return Object.assign({k:'near', e}, base);
  if (e.ahead && e.min != null) return Object.assign({k:'eta', e, n:Math.max(1, Math.ceil(e.min))}, base);
  return Object.assign({k:'passed', e}, base);
}
const LIVE = ['eta', 'near', 'passed', 'running', 'wait'];
const sigOf = I => [I.k, I.n || '', I.veh ? I.veh.vehicleNo : '', I.veh ? I.veh.replacedFrom || '' : '', I.veh ? I.veh.driverName : '', I.pos ? I.pos.source : '', I.pos && I.pos.source === 'last' ? fAgo(I.pos.at) : ''].join('|');
function vehLine(v){ return tt('veh_' + (v.kind === 'truck' ? 'truck' : 'auto')) + ' ' + v.vehicleNo + (v.driverName ? ' · ' + tt('driver_name', {name:v.driverName}) : ''); }
function srcChip(I){
  const p = I.pos; if (!p) return '';
  if (p.source === 'gps') return `<span class="src live">${t('trk_live')}</span>`;
  if (p.source === 'sim') return `<span class="src">${t('trk_sim')}</span>`;
  return `<span class="src">${t('trk_last', {ago:fAgo(p.at)})}</span>`;
}
function kStatus(I){
  const lv = `<b><i class="livedot"></i>${t('trk_running')}</b>`;
  const repl = I.veh && I.veh.replacedFrom && I.k !== 'broken' ? `<span class="repl">${ic('truck')}${t('trk_replaced', {veh:I.veh.vehicleNo})}</span>` : '';
  switch (I.k){
    case 'loading': return `<span>${spin()}</span>`;
    case 'none': return `<b>${t('trk_none')}</b>`;
    case 'not_started': return `<b>${t('route_not_started')}</b><span>${t('usual_time', {time:slotText()})}</span>${repl}`;
    case 'done': return `<b>${t('route_done')}</b><span>${t('route_done_d')}</span>`;
    case 'broken': return `<b>${ic('alert')}${t('trk_broken_t')}</b><span>${t('trk_broken_b')}</span>`;
    case 'wait': return `${lv}<span>${t('trk_wait')}</span>${repl}`;
    case 'eta': return `${lv}<span>${t('trk_eta', {n:I.n})}</span>${repl}`;
    case 'near': return `${lv}<span>${t('trk_near')}</span>${repl}`;
    case 'passed': return `${lv}<span>${t('trk_passed')}</span>${repl}`;
    default: return `${lv}${repl}`;
  }
}
function kCard(I){
  const R = (I.T && I.T.route) || st.route;
  return `<div class="kh"><span class="kh-ic">${ic('truck')}</span><div class="grow"><b>${t('trk_title')}${R ? ' · ' + esc(R.name) : ''}</b><p class="sub">${I.veh ? esc(vehLine(I.veh)) : I.k === 'loading' ? '' : t('trk_none')}</p></div>${srcChip(I)}</div>
<div class="kstat${LIVE.includes(I.k) ? ' live' : ''}${I.k === 'broken' ? ' bad' : ''}">${kStatus(I)}</div>`;
}
function heroHtml(I){
  const live = LIVE.includes(I.k);
  let big = slotText(), sub = '', btn = `<button class="btn" data-act="tab" data-v="kasa">${ic('truck')}${t('track_truck')}</button>`;
  switch (I.k){
    case 'unverified': sub = tt('trk_verify'); btn = `<button class="btn" data-act="open" data-v="verify">${ic('shield')}${t('ver_btn')}</button>`; break;
    case 'pending': sub = tt('trk_pending'); btn = `<button class="btn" data-act="tab" data-v="kasa">${ic('clock')}${t('tab_kasa')}</button>`; break;
    case 'none': sub = tt('trk_none'); break;
    case 'not_started': sub = tt('route_not_started'); break;
    case 'done': big = tt('hero_done'); sub = tt('route_done'); break;
    case 'broken': big = tt('hero_broken'); sub = tt('trk_broken_b'); break;
    case 'wait': sub = tt('trk_wait'); break;
    case 'eta': big = tt('in_min', {n:I.n}); sub = tt('trk_eta', {n:I.n}); break;
    case 'near': big = tt('here_now'); sub = tt('trk_near'); break;
    case 'passed': big = tt('hero_passed'); sub = tt('trk_passed'); break;
    case 'running': sub = tt('trk_running'); break;
  }
  if (I.veh && I.veh.replacedFrom && I.k !== 'broken') sub = tt('trk_replaced', {veh:I.veh.vehicleNo}) + '. ' + sub;
  const pill = live ? '<i class="livedot"></i>' + t('live') : (I.k === 'unverified' ? t('hero_verify') : t('next_pickup'));
  return `<section class="hero${I.k === 'broken' ? ' bad' : ''}" id="hero"><span class="pill">${pill}</span><p class="hero-k">${t(isDry(now()) ? 'today_dry' : 'today_wet')}</p><p class="big">${esc(big)}</p><p class="hero-s">${esc(sub)}</p>${btn}${heroArt()}</section>`;
}

/* ---------- complaint timing ---------- */
function stepOf(c){ return Math.max(0, Math.min(3, c.step || 0)); }
const stepKeys = c => SEED.stepKeys(c.cat);
function stepTimes(c){ const ts = [c.filedAt]; (c.events || []).forEach(e => { if (e && e.step >= 0 && e.step <= 3) ts[e.step] = e.at; }); return [0, 1, 2, 3].map(i => ts[i] || null); }
const checkDays = c => c.resolvedAt ? Math.max(0, Math.floor((now() - c.resolvedAt) / DAY)) : 0;
function placeName(c, en){ return c.placeKey ? (en ? (S.en[c.placeKey] || c.placeKey) : tt(c.placeKey)) : (c.place || ''); }
const priceFor = SEED.priceFor;

/* ---------- notifications ---------- */
function rv(v){ const o = {}; Object.keys(v || {}).forEach(k => { const x = v[k]; o[k] = (typeof x === 'string' && x.startsWith('@d:')) ? fDay(Number(x.slice(3))) : (typeof x === 'string' && x.startsWith('@')) ? tt(x.slice(1)) : x; }); return o; }
function nText(n){ const v = rv(n.v); return [tt(n.tk, v), tt(n.bk, v)]; }
/* Notifications are made by the backend (staff updates, verification, truck alerts, pickups…). New ones pop up here. */
const shown = new Set(); let booted = false;
function showNotif(n){
  if (n.kind === 'call'){ U.call = {k:n.bk, v:n.v, on:false}; renderOverlay(); return; }
  const [a, b] = nText(n); toast(a, b, n.kind, n.icon);
}
function takeNotifs(list){
  const neu = [];
  (list || []).forEach(n => { if (!shown.has(n.id)){ shown.add(n.id); if (booted && !n.read) neu.push(n); } });
  neu.slice(0, 3).reverse().forEach(showNotif);
}
function errText(e){ const c = e && e.code; return c === 'offline' || c === 'unavailable' ? tt('err_offline') : (e && e.message && !/^[a-z_]+$/.test(e.message) && (st.lang || 'en') === 'en') ? e.message : tt('err_offline'); }
function failToast(e){ console.warn('KasaTrace:', e); toast(tt('save_failed'), errText(e), 'app', 'alert'); }
function toast(title, body, kind, icon){
  const box = $('#toasts'); if (!box) return;
  const el = document.createElement('div');
  el.className = 'toast ' + (kind || ''); el.setAttribute('role', 'status');
  el.innerHTML = `<span class="tic">${ic(kind === 'sms' ? 'chat' : (icon || 'bell'))}</span><div class="tx"><b></b><span></span></div>`;
  el.querySelector('b').textContent = kind === 'sms' ? tt('sms_from') : title;
  el.querySelector('.tx span').textContent = kind === 'sms' ? title + ': ' + body : body;
  el.addEventListener('click', () => el.remove());
  box.appendChild(el);
  while (box.children.length > 3) box.firstElementChild.remove();
  setTimeout(() => el.remove(), 5000);
}
function updateBadge(){
  const n = st.notifs.filter(x => !x.read).length;
  $$('[data-act="notifs"]').forEach(b => { let el = b.querySelector('.badge'); if (!n){ if (el) el.remove(); return; } if (!el){ el = document.createElement('span'); el.className = 'badge'; b.appendChild(el); } el.textContent = n > 9 ? '9+' : String(n); });
}

/* ---------- sync with the backend ---------- */
let unwatch = null, refreshing = false, again = false, rTimer = null, pendingRender = false, profTimer = null;
/* Shared data is untrusted: keep only values the screens know how to show. */
const okId = v => /^[A-Za-z0-9_.:-]{1,40}$/.test(String(v || ''));
const step3 = v => Math.max(0, Math.min(3, Math.round(+v) || 0));
const num = v => v == null || v === '' || !isFinite(+v) ? null : +v;
function cleanBoot(b){
  const cat = c => SEED.CATS.includes(c) ? c : 'other';
  b.complaints = (b.complaints || []).filter(c => okId(c.id)).map(c => Object.assign(c, {cat:cat(c.cat), step:step3(c.step), detailsKey:c.detailsKey === 'missed_auto_detail' ? c.detailsKey : undefined}));
  b.mapReports = (b.mapReports || []).filter(m => okId(m.id)).map(m => Object.assign(m, {cat:cat(m.cat), step:step3(m.step), lat:num(m.lat), lng:num(m.lng), x:num(m.x), y:num(m.y), spotId:okId(m.spotId) ? m.spotId : null})).filter(m => repLL(m));
  const line = a => Array.isArray(a) && a.length > 1 && a.length < 200 && a.every(p => Array.isArray(p) && num(p[0]) != null && num(p[1]) != null) ? a.map(p => [+p[0], +p[1]]) : null;
  b.missedStreets = (Array.isArray(b.missedStreets) ? b.missedStreets : []).filter(m => m && okId(m.id) && line(m.path)).map(m => ({id:String(m.id), street:String(m.street || '').slice(0, 60), step:step3(m.step), open:!!m.open, alertedAt:num(m.alertedAt) || 0,
    r7:[0, 1, 2, 3, 4, 5, 6].map(i => Math.max(0, Math.round(num((m.r7 || [])[i]) || 0))), path:line(m.path), xy:line(m.xy)}));
  b.spots = (b.spots || []).filter(s => okId(s.id) && s.name && typeof s.name === 'object' && num(s.lat) != null && num(s.lng) != null).map(s => Object.assign(s, {k:['g', 'r', 'y'].includes(s.k) ? s.k : 'y', lat:+s.lat, lng:+s.lng,
    r7:(Array.isArray(s.r7) ? s.r7 : []).slice(0, 7).map(n => Math.max(0, +n || 0)), rep:(Array.isArray(s.rep) ? s.rep : []).map(String)}));
  if (b.pickup){ const p = b.pickup; if (!SEED.WASTE_TYPES.includes(p.type)) p.type = 'dry'; if (!['auto', 'truck'].includes(p.veh)) p.veh = 'auto'; if (!SEED.WHEN.includes(p.when)) p.when = 'now'; }
  b.notifs = (b.notifs || []).filter(n => n && n.id).map(n => Object.assign(n, {tk:String(n.tk || ''), bk:String(n.bk || ''), kind:['app', 'sms', 'call'].includes(n.kind) ? n.kind : 'app'}));
  b.streets = Array.isArray(b.streets) ? b.streets.map(String).filter(Boolean).slice(0, 200) : [];
  return b;
}
function applyBoot(b){
  b = cleanBoot(b);
  skew = b.serverNow ? b.serverNow - Date.now() : 0;
  const wasRoute = st.user.routeId, wasVerified = st.user.verified;
  if (!profTimer) st.user = Object.assign({}, st.user, b.user);
  else st.user = Object.assign({}, st.user, {verified:b.user.verified, routeId:b.user.routeId, home:b.user.home, verify:b.user.verify});
  st.prefs = Object.assign({}, SEED.DEFAULT_PREFS, b.user.prefs || {});
  Object.assign(st, {complaints:b.complaints || [], notifs:b.notifs || [], sales:b.sales || [], missed:b.missed || {count:0, mine:false, alertedAt:0},
    spots:b.spots || [], mapReports:b.mapReports || [], missedStreets:b.missedStreets, route:b.route || null, streets:Array.isArray(b.streets) ? b.streets : (st.streets || []), pickup:b.pickup || null, sched:b.sched || st.sched,
    rates:Array.isArray(b.rates) && b.rates.length ? b.rates : st.rates, ward:b.ward || st.ward});
  if (wasRoute !== st.user.routeId || wasVerified !== st.user.verified){ dropMapViews(); pollTrack(true); }
  takeNotifs(st.notifs); booted = true; save();
}
async function refresh(){
  if (!st.logged) return;
  if (refreshing){ again = true; return; }
  refreshing = true;
  try { applyBoot(await DATA.call('bootstrap')); softRender(); }
  catch (e){
    if (e && (e.code === 'auth' || e.status === 401)){ signedOut(); }
    else console.warn('KasaTrace: could not refresh', e);
  }
  refreshing = false;
  if (again){ again = false; refreshSoon(); }
}
function signedOut(){ st.logged = false; trk = null; stopWatch(); save(); render(); }
function refreshSoon(ms){ clearTimeout(rTimer); rTimer = setTimeout(refresh, ms == null ? 250 : ms); }
let tTimer = null;
const pollTrackSoon = () => { clearTimeout(tTimer); tTimer = setTimeout(() => pollTrack(), 200); };
function startWatch(){ stopWatch(); try { unwatch = DATA.api.watch(topic => { if (topic === 'fleet' || topic === 'route') pollTrackSoon(); else refreshSoon(300); }); } catch (e) { unwatch = null; } }
function stopWatch(){ if (unwatch){ try { unwatch(); } catch (e) {} unwatch = null; } }
/* Re-draw after new data, but never while someone is typing. */
function softRender(){
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.closest('#view')){ pendingRender = true; return; }
  if (cur().v === 'help'){ renderOverlay(); updateBadge(); return; }
  render();
}
document.addEventListener('focusout', () => { if (pendingRender) setTimeout(() => { const a = document.activeElement; if (pendingRender && !(a && /^(INPUT|TEXTAREA)$/.test(a.tagName))){ pendingRender = false; render(); } }, 120); });
function saveProfileSoon(){
  clearTimeout(profTimer);
  profTimer = setTimeout(async () => {
    try {
      const p = {name:st.user.name, address:st.user.address, street:st.user.street || ''};
      const u = await DATA.call('saveProfile', p); profTimer = null; st.user = Object.assign({}, st.user, u); save();
    } catch (e){ profTimer = null; failToast(e); }
  }, 700);
}
/* the area truck, every few seconds while it matters */
let trkSig = '', trkBusy = false, lastTrk = 0;
async function pollTrack(force){
  if (!st.logged || trkBusy || staffShown() || (document.hidden && !force)) return;
  trkBusy = true;
  try {
    trk = await DATA.call('track'); lastTrk = Date.now();
    if (trk && !!trk.verified !== !!st.user.verified) refreshSoon(50);
    liveUpdate();
  } catch (e){ if (e && (e.status === 401 || e.code === 'auth')) signedOut(); }
  trkBusy = false;
}
function liveUpdate(){
  const I = trackInfo(), sig = sigOf(I);
  if (sig !== trkSig){
    trkSig = sig;
    const h = $('#hero'); if (h) h.outerHTML = heroHtml(I);
    const k = $('#k-card'); if (k) k.innerHTML = kCard(I);
  }
  fillMap('kasa'); fillMap('book');
  const be = $('#bk-eta'); if (be) be.textContent = bookEta();
}

/* ---------- AI (Claude through the hosted page, or the KasaTrace server with an API key), read-aloud and dictation ---------- */
let SAMPLE = null, IMG_OK = false, TTS = null, DICT = null, dictOn = false, dictTarget = null, dictBase = '', speakTok = 0;
(async () => {
  const C = window.claude; if (!C || typeof C.use !== 'function') return;
  const get = n => Promise.resolve().then(() => C.use(n)).catch(() => null);
  const [s, tts, d] = await Promise.all([get('sample'), get('tts'), get('dictation')]);
  SAMPLE = s || null; TTS = tts || null; DICT = d || null;
  if (SAMPLE && typeof SAMPLE.limits === 'function'){ try { const l = await SAMPLE.limits(); IMG_OK = !!(l && l.images); } catch (e) {} }
  if (DICT){ try { DICT.onPartial(({text}) => dictInto(text, false)); DICT.onFinal(({text}) => dictInto(text, true)); DICT.onState(({state}) => { dictOn = state === 'listening'; refreshMics(); }); } catch (e) { DICT = null; } }
  render();
})();
const aiOn = () => !!SAMPLE || !!DATA.ai;
const aiImg = () => (!!SAMPLE && IMG_OK) || !!DATA.ai;
/** One AI request: Claude in the hosted page, or the KasaTrace server when it has an API key. */
async function aiJSON(kind, args, image){
  if (SAMPLE){
    const P = kind === 'photo' ? PR.photo(st.lang) : kind === 'weigh' ? PR.weigh(args.type, st.lang) : kind === 'spot' ? PR.spot(args.spot, args.spot.rep, st.lang) : PR.callback(args.text, st.user.street, st.lang);
    return askJSON(P, image ? {images:[image]} : undefined);
  }
  if (DATA.ai){
    try { return await DATA.call('ai', kind, Object.assign({lang:st.lang || 'en'}, kind === 'spot' ? {id:args.spot.id} : args, image ? {image} : {})); }
    catch (e){ throw {code:e.code === 'busy' || e.status === 429 ? 'rate_limited' : e.code === 'na' ? 'na' : 'err'}; }
  }
  throw {code:'na'};
}
const canSpeak = () => st.readAloud && (!!TTS || ('speechSynthesis' in window));
async function speak(text, mine){
  stopSpeak();
  text = String(text || '').slice(0, 1950); if (!text) return;
  const my = ++speakTok;
  U.speaking = true; updateSpeakBtn();
  const done = () => { if (my !== speakTok) return; U.speaking = false; updateSpeakBtn(); };
  if (TTS){
    try { await TTS.speak(text, mine ? {language:st.lang} : {}); done(); return; }
    catch (e){ const c = e && e.code; if (my !== speakTok || c === 'viewer_stopped' || c === 'busy'){ done(); return; } if (c === 'not_granted') TTS = null; }
  }
  if ('speechSynthesis' in window){
    try {
      const u = new SpeechSynthesisUtterance(text); u.lang = loc(); u.rate = 0.95;
      const vs = speechSynthesis.getVoices(); const v = vs.find(x => x.lang === u.lang) || vs.find(x => x.lang && x.lang.startsWith(st.lang));
      if (v) u.voice = v; u.onend = done; u.onerror = done; speechSynthesis.speak(u); return;
    } catch (e) {}
  }
  done();
}
function stopSpeak(){ speakTok++; try { if (TTS && TTS.stop) TTS.stop(); } catch (e) {} try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) {} U.speaking = false; }
function updateSpeakBtn(){ const b = $('#readbtn'); if (!b) return; b.classList.toggle('on', U.speaking); b.innerHTML = ic(U.speaking ? 'stop' : 'speaker'); b.setAttribute('aria-label', tt(U.speaking ? 'stop_reading' : 'read_screen')); }
function readScreen(){
  const scr = $('#screen'); if (!scr) return;
  const parts = [], read = new Set();
  $$('h2,h3,p,li,b,small,.big,.st,.lbl,.tag,.mtx,.msg.me', scr).forEach(el => {
    if (el.closest('[data-noread],.sugg,.km')) return;
    for (let a = el.parentElement; a && a !== scr; a = a.parentElement) if (read.has(a)) return;
    if (el.querySelector('h2,h3,p,li,.mtx')) return;
    const s = el.textContent.replace(/\s+/g, ' ').trim();
    if (s){ read.add(el); if (!parts.includes(s)) parts.push(s); }
  });
  const text = parts.join('. ').replace(/([.?!।])\.\s/g, '$1 ');
  if (text) speak(text, true);
}
function micBtn(id){ if (!DICT) return ''; const on = dictOn && dictTarget === id; return `<button type="button" class="ibtn mic ${on ? 'on' : ''}" data-act="mic" data-v="${id}" aria-label="${esc(tt(on ? 'listening' : 'speak'))}" title="${esc(tt('speak'))}">${ic('mic')}</button>`; }
function toggleMic(id){
  if (!DICT) return;
  if (dictOn){ const p = DICT.stop(); if (p && p.catch) p.catch(() => {}); return; }
  const el = document.getElementById(id); if (!el) return;
  dictTarget = id; dictBase = el.value ? el.value.replace(/\s*$/, ' ') : '';
  let p; try { p = DICT.start(); } catch (e) { return; }
  if (p && p.catch) p.catch(err => { dictOn = false; refreshMics(); if (err && err.code === 'not_granted'){ DICT = null; render(); } });
}
function refreshMics(){ $$('.mic').forEach(b => { const on = dictOn && b.dataset.v === dictTarget; b.classList.toggle('on', on); b.setAttribute('aria-label', tt(on ? 'listening' : 'speak')); }); }
function dictInto(text, final){
  const v = final ? (dictBase = (dictBase + text).replace(/\s*$/, ' ')) : dictBase + text;
  const el = document.getElementById(dictTarget);
  if (el){ el.value = v; if (el.dataset.bind) setBind(el.dataset.bind, v); }
}
async function askJSON(prompt, opts){
  if (!SAMPLE) throw {code:'na'};
  if (typeof SAMPLE.json === 'function'){
    try { const v = await SAMPLE.json(prompt, opts || {}); if (v && typeof v === 'object') return v; if (typeof v === 'string') return parseJ(v); }
    catch (e){ if (e && (e.code === 'rate_limited' || e.code === 'not_granted')) throw e; }
  }
  const r = await SAMPLE(prompt, opts || {}); return parseJ(r && r.text);
}
function parseJ(s){ const m = String(s || '').match(/\{[\s\S]*\}/); if (!m) throw {code:'parse'}; return JSON.parse(m[0]); }
async function shrink(file, max, q){
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, (max || 1024) / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(b => r(b || file), 'image/jpeg', q || 0.85));
  } catch (e) { return file; }
}
function normAI(o){
  o = o || {}; const cats = CATS.map(c => c.k);
  return {waste_seen:o.waste_seen !== false, waste_types:Array.isArray(o.waste_types) ? o.waste_types.slice(0, 3).map(String) : [], suggested_category:cats.includes(o.suggested_category) ? o.suggested_category : 'dumping', severity:['low', 'medium', 'high'].includes(o.severity) ? o.severity : 'medium', summary:String(o.summary || ''), likely_source:String(o.likely_source || '')};
}
async function aiPhoto(file){
  if (!aiImg()){ U.rf.ai = 'na'; render(); return; }
  U.rf.ai = 'loading'; render();
  let out;
  try { const img = await shrink(file); out = normAI(await aiJSON('photo', {}, img)); }
  catch (e){ out = (e && e.code === 'rate_limited') ? 'busy' : 'err'; }
  if (U.rf.file !== file) return;
  U.rf.ai = out;
  if (cur().v === 'report' && U.repTab === 'new') render();
}
function clearBkFile(){ const b = U.bk; if (b.url){ try { URL.revokeObjectURL(b.url); } catch (e) {} } b.file = null; b.url = ''; }
function normWeigh(o){
  o = o || {};
  const n = v => { const x = Number(v); return isFinite(x) && x > 0 ? x : 0; };
  let kg = n(o.est_kg), mn = n(o.min_kg), mx = n(o.max_kg);
  if (!kg) kg = (mn && mx) ? (mn + mx) / 2 : 5;
  kg = Math.min(2000, Math.max(1, Math.round(kg)));
  mn = Math.min(kg, Math.max(1, Math.round(mn || kg * 0.8)));
  mx = Math.max(kg, Math.round(mx || kg * 1.25));
  const T = ['dry', 'wet', 'garden', 'bulky'];
  const seen = T.includes(o.seen_type) ? o.seen_type : (T.includes(o.waste_type) ? o.waste_type : null);
  const items = Array.isArray(o.items) ? o.items.slice(0, 5).map(x => typeof x === 'string' ? x : (x && x.name ? String(x.name) + (x.count > 1 ? ' ×' + Math.round(x.count) : '') : '')).filter(Boolean) : [];
  return {waste_seen:o.waste_seen !== false, kg, min:mn, max:mx, seen, items, note:String(o.note || ''), veh:(o.vehicle === 'truck' || seen === 'bulky' || kg > 300) ? 'truck' : 'auto'};
}
async function aiWeigh(file){
  const b = U.bk;
  if (!aiImg()){ b.ai = 'na'; render(); return; }
  b.ai = 'loading'; render();
  let out;
  try { const img = await shrink(file); out = normWeigh(await aiJSON('weigh', {type:b.type}, img)); }
  catch (e){ out = (e && e.code === 'rate_limited') ? 'busy' : 'err'; }
  if (U.bk !== b || b.file !== file) return;
  if (typeof out === 'string') b.ai = out;
  else if (!out.waste_seen) b.ai = 'nowaste';
  else { b.ai = 'done'; b.est = {kg:out.kg, min:out.min, max:out.max, items:out.items, note:out.note, src:'ai'}; b.kg = out.kg; b.aiType = out.seen; b.veh = (b.type === 'bulky' || out.veh === 'truck') ? 'truck' : 'auto'; b.aiVeh = b.veh; }
  if (cur().v === 'book') render();
}
async function spotAI(id){
  const s = spots().find(x => x.id === id); if (!s) return;
  if (!aiOn()){ U.spotAI[id] = {err:'na'}; refreshSpotAI(id); return; }
  U.spotAI[id] = {loading:true}; refreshSpotAI(id);
  try {
    const out = await aiJSON('spot', {spot:s});
    U.spotAI[id] = {pattern:String(out.pattern || ''), cause:String(out.cause || ''), fix:String(out.fix || ''), confidence:['low', 'medium', 'high'].includes(out.confidence) ? out.confidence : 'medium'};
  } catch (e){ U.spotAI[id] = {err:(e && e.code === 'rate_limited') ? 'busy' : (e && e.code === 'na') ? 'na' : 'err'}; }
  refreshSpotAI(id);
}
function refreshSpotAI(id){ const box = $('#spot-ai'); if (box && U.sheet && U.sheet.id === id){ const s = spots().find(x => x.id === id); box.innerHTML = spotAIBox(s); } }
async function cbSend(){
  const C = U.cb, text = C.text.trim();
  if (text.length < 5){ C.err = tt('cb_short'); render(); return; }
  C.err = ''; C.phase = 'loading'; render();
  let r = null;
  if (aiOn()){ try { r = await aiJSON('callback', {text, street:st.user.street}); } catch (e) { r = null; } }
  const ai = r ? {cat:PR.CBMAP[String(r.category || '').toLowerCase()] || 'other', urgency:['low', 'medium', 'high'].includes(r.urgency) ? r.urgency : 'medium', dept:String(r.department || ''), summary:String(r.summary || ''), advice:String(r.advice || '')} : null;
  try {
    const cb = await DATA.call('requestCallback', {text, ai});
    C.result = {id:cb.id, cat:cb.cat, urgency:cb.urgency, dept:cb.dept, summary:cb.summary, advice:cb.advice, ai:cb.ai};
    C.phase = 'done'; render(); refreshSoon(100);
  } catch (e){ C.phase = 'form'; render(); failToast(e); }
}

/* ---------- where am I ---------- */
function getLoc(fresh){
  return new Promise((res, rej) => {
    if (!navigator.geolocation) return rej({code:'na'});
    navigator.geolocation.getCurrentPosition(p => res({lat:r6(p.coords.latitude), lng:r6(p.coords.longitude), acc:p.coords.accuracy}), e => rej(e), {enableHighAccuracy:true, timeout:fresh ? 20000 : 15000, maximumAge:fresh ? 0 : 30000});
  });
}
const canGps = () => !!navigator.geolocation && DATA.gps !== false;
/* confirming a home: the phone's current location, or a pin placed by hand */
function vfMsg(F){
  if (F.locBusy) return spin() + ' ' + t('loc_getting');
  if (F.locMsg === 'got') return ic('check') + ' ' + t('ver_gps_ok', {m:Math.max(1, Math.round(F.acc || 0))});
  if (F.locMsg === 'weak') return `<span class="errc">${ic('alert')} ${t('ver_gps_weak', {m:Math.round((F.gps && F.gps.acc) || 0)})}</span>`;
  if (F.locMsg === 'moved') return ic('pin') + ' ' + t('ver_map_moved');
  if (F.locMsg === 'pinned') return ic('check') + ' ' + t('loc_pinned') + ' ' + t('ver_map_d');
  if (F.locMsg === 'fail') return `<span class="errc">${ic('alert')} ${t('ver_gps_fail')}</span>`;
  return '';
}
const vfBtn = F => F.sending ? spin() + t('sending') : F.method === 'gps' ? ic('check') + t('ver_send_gps') : ic('send') + t('ver_send_map');
async function locateHome(){
  const F = U.vf; if (F.locBusy) return;
  F.locBusy = true; F.locMsg = ''; render();
  try {
    const p = await getLoc(true);
    if (U.vf !== F) return;
    F.gps = {lat:p.lat, lng:p.lng, acc:Math.round(p.acc == null || !isFinite(p.acc) ? 9999 : p.acc)};
    F.lat = p.lat; F.lng = p.lng; F.errs.pin = false;
    if (F.gps.acc <= SEED.GPS_VERIFY_ACC_M){ F.method = 'gps'; F.acc = F.gps.acc; F.locMsg = 'got'; }
    else { F.method = 'map'; F.acc = null; F.locMsg = 'weak'; }
    delete MAPVIEW.verify; delete FITKEY.verify; REFIT.add('verify');
  } catch (e){ F.locMsg = 'fail'; }
  F.locBusy = false;
  if (U.vf === F) render();
}
const allStreets = () => Array.from(new Set([].concat(st.streets || [], (st.route && st.route.streets) || []))).sort();
function locMsg(F){
  if (F.locBusy) return spin() + ' ' + t('loc_getting');
  if (F.locMsg === 'got') return ic('check') + ' ' + t('loc_got', {m:Math.max(1, Math.round(F.acc || 0))});
  if (F.locMsg === 'pinned') return ic('check') + ' ' + t('loc_pinned');
  if (F.locMsg === 'fail') return `<span class="errc">${ic('alert')} ${t('loc_fail')}</span>`;
  return '';
}
async function locate(F, view){
  if (F.locBusy) return;
  F.locBusy = true; F.locMsg = ''; render();
  try { const p = await getLoc(); const k = view === 'verify' ? 'verify' : 'rgps'; F.lat = p.lat; F.lng = p.lng; F.acc = p.acc; F.locMsg = 'got'; if (F.errs) F.errs.place = false; delete MAPVIEW[k]; delete FITKEY[k]; REFIT.add(k); }
  catch (e){ F.locMsg = 'fail'; }
  F.locBusy = false;
  render();
}

/* ---------- chatbot ---------- */
function appData(){
  const I = trackInfo(), base = startOfDay(new Date()), week = [];
  for (let i = 0; i < 7; i++){ const d = new Date(base); d.setDate(d.getDate() + i); week.push(fmtEN(d) + ': ' + (isDry(d) ? 'dry and wet waste' : 'wet waste')); }
  const live = {unverified:'the user has not confirmed their home yet, so live tracking is off (Settings > Home location; no ID is needed, only their location)', pending:'the user sent their home location; tracking starts once the ward office checks the pin',
    loading:'checking', none:'no vehicle is assigned to the user\'s area yet', not_started:'today\'s collection has not started yet', done:'today\'s collection is finished',
    broken:'the area truck has broken down and the ward office is sending another one', wait:'collection is on; waiting for the truck\'s GPS position',
    eta:'the truck is about ' + I.n + ' minutes from the user\'s home', near:'the truck is near the user\'s home now', passed:'the truck has passed the user\'s home', running:'collection is on'}[I.k];
  return {
    today:fmtEN(new Date()),
    user:{name:st.user.name, street:st.user.street, address:st.user.address, home_verified:!!st.user.verified},
    daily_pickup:{usual_time:slotText(), vehicle:I.veh ? I.veh.vehicleNo : 'not known', driver:I.veh ? I.veh.driverName : '', route:st.route ? st.route.name : '',
      dry_waste_days:(st.sched.dryDays || []).map(d => ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d]).join(' and '), reminders:'sent 2 days before each dry-waste day', this_week:week, live_status:live},
    notification_settings:st.prefs,
    missed_pickups_on_the_map:(st.missedStreets || []).map(m => ({street:missedName(m), reports_today:m.r7[6], reports_in_7_days:sum(m.r7), status:S.en[m.step ? SEED.stepKeys('missed')[m.step] : 'st_submitted']})),
    missed_pickup:{reports_from_street_today:st.missed.count, collection_team_alerted:!!st.missed.alertedAt, rule:'3 reports from one street alert the collection team at once; if not fixed in 24 hours it goes to the ward officer'},
    complaints:st.complaints.slice(0, 6).map(c => ({id:c.id, problem:S.en['cat_' + c.cat], place:placeName(c, true), status:S.en[stepKeys(c)[stepOf(c)]]})),
    verification:'To see the area truck live, the citizen sends a photo of an ID or address proof (voter ID, driving licence, masked Aadhaar, ration card or a utility bill). The ward office checks it, pins the home on the map and assigns the street and route.',
    book_pickup:{how:'The citizen first chooses wet or dry waste (or garden waste, or old furniture and mattresses), then takes a photo of the waste. AI identifies the items, estimates the weight and suggests the vehicle, so nobody needs to weigh anything. Without a photo they can pick a size (small, medium or large). The driver weighs it at pickup and the final price follows the real weight.', price_rule:'Under 7 kg: Rs 20 for each kg short of 7 (5 kg costs Rs 40, 1 kg costs Rs 120). 7 kg or more: free.', vehicles:'auto tipper up to 300 kg; mini truck up to 1,000 kg for furniture', waste_types:'dry, wet, garden, old furniture and mattresses'},
    sell_recyclables:{flow:'the citizen gives, the corporation collects, weighs and pays by UPI, then sells to recycling companies', rates_rs_per_kg:Object.fromEntries(rates().map(x => [S.en['rc_' + x.k] || x.k, x.rate]))},
    map_places:spots().map(x => ({name:x.name.en, type:x.k === 'g' ? 'give waste here' : x.k === 'r' ? 'no dumping' : 'watched, many complaints', note:x.note ? x.note.en : '', hours:x.hours ? x.hours.en : undefined})),
    report_types:'garbage dumped in public; someone dumping (a house, shop, vehicle or unknown person, with photo or video proof seen only by officials); staff not doing their work; garbage truck did not come; something else',
    rules:'Never dump on roads, footpaths, empty plots, lakes or drains. Repeat dumpers can be fined Rs 5,000 to 10,000.',
    app_help:'Tabs: Home, Report, Map, Daily Kasa, Help. Settings (gear icon): verify my home, language English, Hindi or Kannada; text size; dark mode; read-aloud buttons. The A+ button makes text bigger. The speaker button reads the screen aloud. The microphone button lets you speak instead of typing. The Citizen/Staff switch at the top opens the version for ward office staff.'
  };
}
const sysPrompt = () => PR.chatSystem(st.lang, appData());
function buildMsgs(){
  const h = U.chat.filter(m => !m.live && m.text).slice(-12).map(m => ({role:m.role, content:m.text}));
  while (h.length && h[0].role !== 'user') h.shift();
  if (!h.length) return [{role:'user', content:sysPrompt()}];
  h[0] = {role:'user', content:sysPrompt() + '\n\nUSER MESSAGE: ' + h[0].content};
  return h;
}
const cleanAI = s => String(s || '').replace(/\[\[open:\w+\]\]/g, '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#{1,6}\s*/gm, '').replace(/^\s*[-*]\s+/gm, '• ').trim();
function offline(q){
  const s = q.toLowerCase(), has = (...w) => w.some(x => s.includes(x));
  if (has('cost', 'price', 'charge', 'pay', '₹', 'कितन', 'शुल्क', 'पैस', 'ಎಷ್ಟು', 'ಶುಲ್ಕ', 'ಹಣ')) return ['fb_price', 'book'];
  if (has('sofa', 'furniture', 'mattress', 'bulky', 'सोफ़', 'सोफा', 'फ़र्नीचर', 'फर्नीचर', 'गद्द', 'ಸೋಫಾ', 'ಹಾಸಿಗೆ', 'ಪೀಠೋಪಕರಣ')) return ['fb_bulky', 'book'];
  if (has('sell', 'paper', 'plastic', 'recycl', 'बेच', 'अख़बार', 'अखबार', 'प्लास्टिक', 'ಮಾರ', 'ಪೇಪರ್', 'ಪ್ಲಾಸ್ಟಿಕ್', 'ಪತ್ರಿಕೆ')) return ['fb_sell', 'sell'];
  if (has('verif', 'id ', 'aadhaar', 'voter', 'पुष्टि', 'आधार', 'ಪರಿಶೀಲ', 'ಆಧಾರ್')) return ['ver_lead', 'verify'];
  if (has('report', 'complain', 'dump', 'शिकायत', 'फेंक', 'ದೂರು', 'ಎಸೆ')) return ['fb_report', 'report'];
  if (has('when', 'time', 'auto', 'truck', 'schedule', 'come', 'कब', 'गाड़ी', 'गाडी', 'समय', 'ಯಾವಾಗ', 'ವಾಹನ', 'ಸಮಯ', 'ಬರು')) return ['fb_sched', 'kasa'];
  return ['fb_generic', 'callback'];
}
async function chatSend(text){
  text = String(text || '').trim(); if (!text || U.chatBusy) return;
  if (dictOn && DICT){ const p = DICT.stop(); if (p && p.catch) p.catch(() => {}); }
  U.chat.push({role:'user', text}); U.chatDraft = '';
  const bot = {role:'assistant', text:'', live:true}; U.chat.push(bot); U.chatBusy = true;
  if (cur().v !== 'help'){ U.tab = 'help'; U.stack = []; render(); } else renderChat();
  if (!aiOn()){
    await wait(600);
    const [k, open] = offline(text); bot.text = tt(k); bot.open = open;
  } else {
    try {
      if (SAMPLE){
        const res = await SAMPLE(buildMsgs(), {cache:false, onText:({text:x}) => { bot.text = x; updateLive(bot); }});
        bot.text = (res && res.text) || bot.text;
      } else {
        const hist = U.chat.filter(m => !m.live && m.text).slice(-12).map(m => ({role:m.role, content:m.text}));
        bot.text = (await DATA.call('ai', 'chat', {lang:st.lang || 'en', appData:appData(), messages:hist})).text || '';
      }
    } catch (e){
      const code = e && e.code;
      if (code === 'not_granted' || code === 'na'){ SAMPLE = null; DATA.ai = false; const [k, open] = offline(text); bot.text = tt(k); bot.open = open; }
      else if (code === 'rate_limited' || code === 'busy' || (e && e.status === 429)) bot.text = tt('busy');
      else bot.text = (e && e.text) ? e.text : tt('chat_err');
    }
    const m = /\[\[open:(\w+)\]\]/.exec(bot.text || ''); if (m && SCREEN_KEY[m[1]]) bot.open = m[1];
  }
  bot.text = cleanAI(bot.text); bot.live = false; U.chatBusy = false;
  if (cur().v === 'help') renderChat();
}
function helloHtml(){ return `<div class="msg bot"><span class="mtx">${t('chat_hello')}</span>${canSpeak() ? `<div class="msg-acts"><button class="mini" data-act="say-hello">${ic('speaker')}${t('listen')}</button></div>` : ''}</div>`; }
function msgHtml(m, i){
  if (m.role === 'user') return `<div class="msg me">${esc(m.text)}</div>`;
  const txt = cleanAI(m.text);
  const acts = m.live ? '' : `<div class="msg-acts">${canSpeak() ? `<button class="mini" data-act="say" data-v="${i}">${ic('speaker')}${t('listen')}</button>` : ''}${m.open ? `<button class="mini go" data-act="open" data-v="${esc(m.open)}">${t('open_x', {x:tt(SCREEN_KEY[m.open] || 'tab_home')})}${ic('right')}</button>` : ''}</div>`;
  return `<div class="msg bot"${m.live ? ' id="m-live"' : ''}><span class="mtx">${txt ? esc(txt) : `<i class="typing">${t('thinking')}</i>`}</span>${acts}</div>`;
}
const sugg = () => `<div class="sugg">${[1, 2, 3, 4].map(i => `<button class="chip" data-act="chat-q" data-v="${i}">${t('q' + i)}</button>`).join('')}</div>`;
const chatHtml = () => `<div class="msgs-in">${helloHtml()}${U.chat.map(msgHtml).join('')}${U.chat.length ? '' : sugg()}</div>`;
function renderChat(){
  const box = $('#msgs'); if (!box) return;
  box.innerHTML = chatHtml();
  box.scrollTop = box.scrollHeight;
  const sb = $('.composer .send'); if (sb) sb.disabled = U.chatBusy;
  const ta = $('#chat-in'); if (ta && ta.value !== U.chatDraft){ ta.value = U.chatDraft; autosize(ta); }
}
function updateLive(m){ const el = $('#m-live .mtx'); if (!el) return; el.textContent = cleanAI(m.text) || tt('thinking'); const box = $('#msgs'); if (box) box.scrollTop = box.scrollHeight; }
const autosize = el => { el.style.height = 'auto'; el.style.height = Math.min(130, el.scrollHeight) + 'px'; };

/* ---------- views ---------- */
const cur = () => U.stack.length ? U.stack[U.stack.length - 1] : {v:U.tab};
function brandRow(globe){ return `<div class="brandrow">${logo(42)}<span>KasaTrace</span><span class="sp"></span><button class="ibtn aa" data-act="size" aria-label="${esc(tt('text_size'))}">A<sup>+</sup></button>${globe ? `<button class="ibtn" data-act="lang-reset" aria-label="${esc(tt('language'))}">${ic('globe')}</button>` : ''}</div>`; }
const staffLink = () => `<a class="card staff-link" href="#staff"><span class="ti">${ic('staff')}</span><span class="grow"><b>${t('staff_link_t')}</b><small>${t('staff_link_b')}</small></span>${ic('right')}</a>`;
function vLang(){
  return `<div class="welcome" id="screen"><div class="wcol">${brandRow(false)}${artSvg()}
<h2 class="t">Choose your language<span class="alt">भाषा चुनें · ಭಾಷೆ ಆಯ್ಕೆಮಾಡಿ</span></h2>
<div class="langs">${['en', 'hi', 'kn'].map(l => `<button class="lang" data-act="lang" data-v="${l}" lang="${l}">${NATIVE[l]}<small>${ENGN[l]}</small></button>`).join('')}</div>
<p class="note">You can change this anytime in Settings.</p>${staffLink()}</div></div>`;
}
function vLogin(){
  const G = U.login; let b;
  if (G.step === 'phone') b = `<h2 class="t">${t('login_title')}</h2><p class="sub">${t('login_lead')}</p>
<div><label class="lbl" for="ph">${t('phone_label')}</label><div class="phone-in"><span>+91</span><input id="ph" class="field" inputmode="numeric" autocomplete="tel-national" maxlength="10" data-bind="login.phone" value="${esc(G.phone)}" placeholder="98450 12345"></div>${G.err ? `<p class="err">${esc(G.err)}</p>` : ''}</div>
<button class="btn" data-act="login-send">${t('send_otp')}${ic('right')}</button>`;
  else if (G.step === 'otp') b = `<h2 class="t">${t('otp_title')}</h2><p class="sub">${t('otp_sent', {phone:fPhone(G.phone)})}</p>
<input id="otp" class="field otp" inputmode="numeric" autocomplete="one-time-code" maxlength="4" data-bind="login.otp" value="${esc(G.otp)}" aria-label="${esc(tt('otp_title'))}">
<p class="hint">${t('demo_code')}<button class="linkbtn" data-act="login-fill-code">${t('fill_code')}</button></p>${G.err ? `<p class="err">${esc(G.err)}</p>` : ''}
<button class="btn" data-act="login-verify">${t('verify')}</button><button class="btn ghost" data-act="login-back">${t('change_number')}</button>`;
  else b = `<h2 class="t">${t('profile_title')}</h2>
<div><label class="lbl" for="pn">${t('name_label')}</label><input id="pn" class="field" data-bind="st.user.name" value="${esc(st.user.name)}" autocomplete="name"></div>
<div><label class="lbl" for="pa">${t('address_label')}</label><textarea id="pa" class="field" rows="3" data-bind="st.user.address" autocomplete="street-address">${esc(st.user.address)}</textarea></div>
${st.user.verified ? '' : `<div><label class="lbl" for="ps">${t('street_opt')}</label><input id="ps" class="field" data-bind="st.user.street" value="${esc(st.user.street)}"><p class="note mt">${t('profile_lead')}</p></div>`}
<button class="btn" data-act="login-save">${t('continue')}${ic('right')}</button>`;
  return `<div class="welcome" id="screen"><div class="wcol">${brandRow(true)}${b}<p class="note">${t('login_note')}</p>${G.step === 'phone' ? staffLink() : ''}</div></div>`;
}
function topbar(c){
  const sub = U.stack.length > 0;
  const titles = {home:tt('tab_home'), report:tt('svc_report'), map:tt('map_title'), kasa:tt('tab_kasa'), help:tt('chat_title'), book:tt('svc_book'), sell:tt('svc_sell'), settings:tt('settings'), callback:tt('cb_title'), verify:tt('ver_title'), complaint:c.id || ''};
  return `<header class="topbar">${sub ? `<button class="ibtn" data-act="back" aria-label="${esc(tt('back'))}">${ic('left')}</button>` : `<span class="tb-logo">${logo(32)}</span>`}<h1>${esc(titles[c.v] || 'KasaTrace')}</h1>
<button class="ibtn aa" data-act="size" aria-label="${esc(tt('text_size'))}" title="${esc(tt('text_size'))}">A<sup>+</sup></button>
${canSpeak() ? `<button class="ibtn ${U.speaking ? 'on' : ''}" id="readbtn" data-act="read" aria-label="${esc(tt(U.speaking ? 'stop_reading' : 'read_screen'))}" title="${esc(tt('read_screen'))}">${ic(U.speaking ? 'stop' : 'speaker')}</button>` : ''}
<button class="ibtn" data-act="notifs" aria-label="${esc(tt('notifications'))}" title="${esc(tt('notifications'))}">${ic('bell')}</button>
${c.v === 'settings' ? '' : `<button class="ibtn" data-act="open" data-v="settings" aria-label="${esc(tt('settings'))}" title="${esc(tt('settings'))}">${ic('gear')}</button>`}</header>`;
}
function tabbar(){
  const T = [['home', 'home', 'tab_home'], ['report', 'flag', 'tab_report'], ['map', 'map', 'tab_map'], ['kasa', 'clock', 'tab_kasa'], ['help', 'chat', 'tab_help']];
  return `<nav class="tabbar" aria-label="Main">${T.map(([v, i, k]) => `<button class="tab ${U.tab === v ? 'on' : ''}" data-act="tab" data-v="${v}"${U.tab === v ? ' aria-current="page"' : ''}><span class="tab-ic">${ic(i)}</span><span>${t(k)}</span></button>`).join('')}</nav>`;
}
const tile = (v, i, k, d, cls) => `<button class="tile ${cls || ''}" data-act="open" data-v="${v}"><span class="ti">${ic(i)}</span><b>${t(k)}</b><small>${t(d)}</small></button>`;
function vHome(){
  const fn = firstName();
  return `<section class="hello"><h2 class="t">${fn ? t('greet', {name:fn}) : t('greet_plain')}</h2><p class="sub">${ic('pin')}${st.user.street ? esc(st.user.street) + ', ' : ''}${t('area_short')}</p></section>
${heroHtml(trackInfo())}
${!st.user.verified && (st.user.verify || {}).status === 'rejected' ? verifyBanner() : ''}
${missedCard(true)}
<section><h3 class="sec">${t('services')}</h3><div class="tiles mt">${tile('report', 'flag', 'svc_report', 'svc_report_d')}${tile('map', 'map', 'svc_map', 'svc_map_d')}${tile('book', 'truck', 'svc_book', 'svc_book_d')}${tile('kasa', 'clock', 'tab_kasa', 'svc_kasa_d')}${tile('sell', 'recycle', 'svc_sell', 'svc_sell_d')}${tile('help', 'chat', 'ask_mitra', 'ask_mitra_d', 'ai')}</div></section>
<section><div class="sec-row"><h3 class="sec">${t('my_complaints')}</h3><button class="linkbtn" data-act="open" data-v="track">${t('see_all')}</button></div><div class="col mt">${st.complaints.slice(0, 2).map(cRow).join('') || `<p class="sub">${t('no_complaints')}</p>`}</div></section>`;
}
function verifyBanner(){
  const v = st.user.verify || {};
  if (v.status === 'pending') return `<section class="card vban pend"><div class="row">${ic('clock')}<div class="grow"><b>${t('ver_pending_t')}</b><p class="sub">${t('ver_pending_b', {date:fDay(v.submittedAt || now())})}</p></div></div></section>`;
  if (v.status === 'rejected') return `<section class="card vban no"><div class="row">${ic('alert')}<div class="grow"><b>${t('ver_no_t')}</b><p class="sub">${t('ver_no_b', {reason:v.reason || '-'})}</p></div></div><button class="btn amber" data-act="open" data-v="verify">${ic('shield')}${t('ver_again')}</button></section>`;
  return `<section class="card vban"><div class="row">${ic('shield')}<div class="grow"><b>${t('ver_banner_t')}</b><p class="sub">${t('ver_banner_b')}</p></div></div><button class="btn" data-act="open" data-v="verify">${ic('shield')}${t('ver_btn')}</button></section>`;
}
/* link: a way to the map, for the screens that are not the map */
function missedCard(link){
  const m = st.missed, on = (st.missedStreets || []).some(x => x.id === m.street);
  const see = m.street == null || !(m.mine || m.alertedAt) ? '' : !on ? `<p class="note">${t('miss_nomap')}</p>` : link ? `<button class="linkbtn" data-act="see-missed">${t('see_on_map')}</button>` : '';
  if (m.alertedAt) return `<section class="card amberc"><div class="row">${ic('alert')}<div class="grow"><b>${t('st_alerted')}</b><p class="sub">${t('missed_alerted', {time:fTime(m.alertedAt)})}</p></div></div>${see}</section>`;
  if (!m.mine) return `<section class="card missed"><div class="row">${ic('truck')}<div class="grow"><b>${t('auto_missed_q')}</b><p class="sub">${t('missed_explain')}</p>${st.user.street ? '' : `<p class="sub mt">${t('missed_need_street')}</p>`}</div></div><button class="btn amber" data-act="${st.user.street ? 'missed' : 'open'}" data-v="settings">${t('missed_report')}</button></section>`;
  return `<section class="card missed"><b>${t('missed_you')}</b><div class="meter" role="progressbar" aria-valuemin="0" aria-valuemax="3" aria-valuenow="${m.count}"><span style="width:${Math.min(100, m.count / 3 * 100)}%"></span></div><p class="sub">${t('missed_count', {n:m.count, street:st.user.street})}</p>${see}</section>`;
}
function cRow(c){ const s = stepOf(c); return `<button class="crow" data-act="open-c" data-id="${esc(c.id)}"><span class="crow-ic">${ic(CICON[c.cat] || 'flag')}</span><span class="grow"><b>${t('cat_' + c.cat)}</b><small>${esc(placeName(c))} · ${esc(fWhen(c.filedAt))}</small></span><span class="st s${s}">${t(stepKeys(c)[s])}</span></button>`; }
const cbCard = () => `<section class="card"><b>${t('cant_solve')}</b><p class="sub">${t('cant_solve_d')}</p><button class="btn ghost sm" data-act="open" data-v="callback">${ic('phone')}${t('request_call')}</button></section>`;
function vReport(){
  return `<div class="seg">${['new', 'track'].map(v => `<button class="${U.repTab === v ? 'on' : ''}" data-act="rep-tab" data-v="${v}" aria-pressed="${U.repTab === v}">${t(v === 'new' ? 'tab_new' : 'tab_track')}</button>`).join('')}</div>${U.repTab === 'new' ? vReportNew() : vTracker()}`;
}
function aiBox(){
  const R = U.rf, a = R.ai, head = `<h4>${ic('spark')}${t('ai_check_title')}</h4>`;
  if (R.video) return `<p class="note mt">${t('ai_video_note')}</p>`;
  if (!a) return '';
  if (a === 'loading') return `<div class="ai"><h4>${spin()}${t('ai_checking')}</h4></div>`;
  if (typeof a === 'string') return `<div class="ai">${head}<p>${t(a === 'na' ? 'ai_unavailable' : a === 'busy' ? 'busy' : 'ai_failed')}</p></div>`;
  if (!a.waste_seen) return `<div class="ai">${head}<p>${t('ai_no_waste')}</p></div>`;
  return `<div class="ai">${head}<p>${esc(a.summary)}</p>${a.waste_types.length ? `<div class="tags">${a.waste_types.map(w => `<span class="tag">${esc(w)}</span>`).join('')}</div>` : ''}<p class="sub">${t('severity')}: <b>${t('sev_' + a.severity)}</b>${a.likely_source ? ` · ${t('likely_source')}: ${esc(a.likely_source)}` : ''}</p>${a.suggested_category !== R.cat ? `<button class="btn soft sm mt" data-act="rf-ai-use">${ic('check')}${t('ai_use_cat')}: ${t('cat_' + a.suggested_category)}</button>` : ''}</div>`;
}
function whoSection(R){
  if (!WHO[R.cat]) return '';
  return `<section><p class="lbl">${t(R.cat === 'person' ? 'who_label' : 'who_staff_label')}</p><div class="chips">${WHO[R.cat].map(w => `<button class="chip ${R.who === w ? 'on' : ''}" data-act="rf-who" data-v="${w}" aria-pressed="${R.who === w}">${t('who_' + w)}</button>`).join('')}</div>${R.who !== 'unknown' ? `<input class="field mt" data-bind="rf.whoId" value="${esc(R.whoId)}" placeholder="${esc(tt(R.cat === 'person' ? 'house_ph' : 'staff_ph'))}" aria-label="${esc(tt(R.cat === 'person' ? 'house_ph' : 'staff_ph'))}">` : ''}</section>`;
}
function vReportNew(){
  const R = U.rf, E = R.errs || {};
  if (R.sentId) return `<section class="card done-card"><div class="done-ic">${ic('check')}</div><h2 class="t">${t('report_sent')}</h2><p>${t('report_sent_d', {id:R.sentId})}</p><button class="btn" data-act="open-c" data-id="${esc(R.sentId)}">${t('view_tracker')}</button><button class="btn ghost" data-act="rf-another">${t('report_another')}</button></section>`;
  const proof = R.url
    ? `<div class="preview">${R.video ? `<video src="${R.url}" controls playsinline></video>` : `<img src="${R.url}" alt="${esc(tt('proof_alt'))}">`}<button class="ibtn" data-act="rf-clear" aria-label="${esc(tt('remove_proof'))}">${ic('x')}</button></div>${aiBox()}`
    : `<label class="drop"><input type="file" accept="image/*,video/*" data-change="rf-file" aria-label="${esc(tt('add_proof'))}"><span class="oi">${ic('camera')}</span><span><b>${t('add_proof')}</b><small>${t('add_proof_d')}</small></span></label>`;
  let where;
  if (R.placeMode === 'home') where = `<p class="addr">${ic('pin')}<span>${esc(st.user.address || st.user.street || tt('legend_you'))}</span></p>`;
  else if (R.placeMode === 'gps') where = `<div class="locrow"><button class="btn ghost sm" data-act="rf-loc">${ic('pin')}${t('use_my_loc')}</button><p class="sub" id="rf-locmsg">${locMsg(R)}</p></div><div class="mapbox kmap pick mt" data-map="rgps"></div>${wasteKey()}`;
  else where = `<input class="field mt" data-bind="rf.place" value="${esc(R.place)}" placeholder="${esc(tt('landmark_ph'))}" aria-label="${esc(tt('landmark_ph'))}">`;
  return `<section><p class="lbl">1 · ${t('step_what')}</p><div class="col">${CATS.map(c => `<button class="opt ${R.cat === c.k ? 'on' : ''}" data-act="rf-cat" data-v="${c.k}" aria-pressed="${R.cat === c.k}"><span class="oi">${ic(c.icon)}</span><span><b>${t('cat_' + c.k)}</b><small>${t('cat_' + c.k + '_d')}</small></span></button>`).join('')}</div>${E.cat ? `<p class="err">${t('pick_category')}</p>` : ''}</section>
<section><p class="lbl">2 · ${t('add_proof')}${R.cat === 'person' ? ' <span class="req">*</span>' : ''}</p>${proof}<p class="privacy">${ic('shield')}<span>${t('proof_private')}</span></p>${E.proof ? `<p class="err">${t('proof_needed')}</p>` : ''}</section>
<section><p class="lbl">3 · ${t('where_label')}</p><div class="seg">${['home', 'gps', 'other'].map(v => `<button class="${R.placeMode === v ? 'on' : ''}" data-act="rf-place" data-v="${v}" aria-pressed="${R.placeMode === v}">${t(v === 'gps' ? 'loc_gps' : 'loc_' + v)}</button>`).join('')}</div>${where}${E.place ? `<p class="err">${t(R.placeMode === 'gps' ? 'loc_fail' : 'place_needed')}</p>` : ''}</section>
${whoSection(R)}
<section><label class="lbl" for="rf-details">4 · ${t('details_label')}</label><div class="ta-wrap"><textarea id="rf-details" class="field" rows="4" data-bind="rf.details" placeholder="${esc(tt('details_ph'))}">${esc(R.details)}</textarea>${micBtn('rf-details')}</div></section>
<label class="check"><input type="checkbox" data-change="rf-confirm"${R.confirm ? ' checked' : ''}><span>${t('confirm_true')}</span></label>${E.confirm ? `<p class="err">${t('confirm_needed')}</p>` : ''}
<button class="btn" data-act="rf-submit"${R.sending ? ' disabled' : ''}>${R.sending ? spin() + t('sending') : ic('send') + t('submit_report')}</button>
${cbCard()}`;
}
function vTracker(){ return `<p class="note">${t('demo_speed')}</p><div class="col">${st.complaints.map(cRow).join('') || `<p class="sub">${t('no_complaints')}</p>`}</div>${cbCard()}`; }
function vComplaint(id){
  const c = st.complaints.find(x => x.id === id);
  if (!c) return `<p class="sub">${t('no_complaints')}</p>`;
  const s = stepOf(c), ks = stepKeys(c), ts = stepTimes(c), cd = checkDays(c);
  const who = c.assigneeName ? t('handled_by', {name:c.assigneeName}) : t(c.cat === 'missed' ? 'contractor_line' : 'officer_line');
  return `<section class="card"><div class="sec-row"><span class="st s${s}">${t(ks[s])}</span><span class="note">${esc(c.id)}</span></div><h2 class="t">${t('cat_' + c.cat)}</h2><p class="addr">${ic('pin')}<span>${esc(placeName(c))}</span></p>${c.detailsKey ? `<p>${t(c.detailsKey, c.detailsV || {})}</p>` : c.details ? `<p>${esc(c.details)}</p>` : ''}${c.whoId ? `<p class="sub">${t('who_label_short')}: ${esc(c.whoId)}</p>` : ''}${c.proof ? `<p class="sub">${ic('camera')} ${t(c.proof === 'video' ? 'video_attached' : 'photo_attached')} · ${t('officials_only')}</p>` : ''}${c.ai && c.ai.summary ? `<div class="ai"><h4>${ic('spark')}${t('ai_check_title')}</h4><p>${esc(c.ai.summary)}</p></div>` : ''}<p class="note">${t('filed_on')}: ${esc(fWhen(c.filedAt))}</p></section>
<section class="card"><h3 class="sec">${t('progress_title')}</h3><ol class="tl">${ks.map((k, i) => `<li class="${i < s || (i === 3 && s === 3) ? 'done' : i === s ? 'now' : ''}"><b>${t(k)}</b><small>${i <= s ? (ts[i] ? esc(fWhen(ts[i])) : '') : t('waiting')}</small>${i === 1 && s >= 1 ? `<small>${who}</small>` : ''}</li>`).join('')}${s === 3 ? `<li class="${cd >= 7 ? 'done' : 'now'}"><b>${t('st_check')}</b><small>${t('check_line', {n:Math.min(7, cd)})}</small></li>` : ''}</ol>${s < 3 ? `<p class="note">${t('demo_speed')}</p>` : ''}</section>`;
}
function spotLine(s){ return s.k === 'g' ? L(s.hours) : tt('reports_7d', {n:sum(s.r7 || [])}); }
function repPlace(r){ const sp = r.spotId && spots().find(x => x.id === r.spotId); return r.placeKey ? tt(r.placeKey) : sp ? L(sp.name) : r.place; }
function vMap(){
  const F = U.mapFilter, all = F === 'all', M = st.missedStreets || [];
  const fl = [['all', 'filter_all'], ['missed', 'm_missed', 'miss'], ['g', 'legend_green', 'g'], ['r', 'legend_red', 'r'], ['y', 'legend_yellow', 'y'], ['rep', 'legend_reports', 'rep']];
  const row = (a, id, dot, name, sub) => `<button class="place" data-act="${a}" data-id="${esc(id)}"><span class="dot ${dot}"></span><span class="grow"><b>${esc(name)}</b><small>${esc(sub)}</small></span>${ic('right')}</button>`;
  const list = (title, rows, none) => rows.length || none ? `<section><h3 class="sec">${t(title)}</h3><div class="col mt">${rows.join('') || `<p class="sub">${t(none)}</p>`}</div></section>` : '';
  const missed = M.map(m => row('miss', m.id, m.open ? 'miss' : 'miss past', missedName(m), missedLine(m)));
  const reports = reportsFor(F).slice().sort((a, b) => b.at - a.at).map(r => row('rep', r.id, r.cat === 'missed' ? 'rep m' : 'rep', tt('cat_' + r.cat), [repPlace(r), fWhen(r.at), tt(SEED.stepKeys(r.cat)[r.step])].filter(Boolean).join(' · ')));
  const places = spots().filter(s => all || s.k === F).map(s => row('spot', s.id, s.k, L(s.name), spotLine(s)));
  return `<div class="chips filt">${fl.map(([k, key, dot]) => `<button class="chip ${F === k ? 'on' : ''}" data-act="filter" data-v="${k}" aria-pressed="${F === k}">${dot ? `<span class="dot ${dot}"></span>` : ''}${t(key)}</button>`).join('')}</div>
<div class="mapbox kmap tall" data-map="map"></div>
${wasteKey()}
<p class="note">${t('map_note')}</p>
${F === 'missed' ? list('m_missed', missed, 'miss_none') + missedCard(false) + list('legend_reports', reports) : F === 'rep' ? list('legend_reports', reports, 'rep_none')
    : `${all ? list('m_missed', missed) : ''}<section class="card caution"><b>${ic('alert')}${t('caution_title')}</b><p class="sub">${t('caution_body')}</p></section>${list('places_title', places)}`}`;
}
function bars(r7, k){
  r7 = r7 || [0, 0, 0, 0, 0, 0, 0];
  const mx = Math.max(1, ...r7), d0 = startOfDay(new Date());
  return `<div class="bars ${k}" role="img" aria-label="${esc(tt('reports_7d', {n:sum(r7)}))}">${r7.map(v => `<span style="height:${Math.max(5, v / mx * 100)}%" data-v="${v}"></span>`).join('')}</div><div class="bars-l">${r7.map((v, i) => { const d = new Date(d0); d.setDate(d.getDate() - 6 + i); return `<span>${esc(fDow(d))}</span>`; }).join('')}</div>`;
}
function spotAIBox(s){
  const a = U.spotAI[s.id]; if (!a) return '';
  if (a.loading) return `<div class="ai"><h4>${spin()}${t('ai_analyzing')}</h4></div>`;
  if (a.err) return `<div class="ai"><p>${t(a.err === 'na' ? 'ai_unavailable' : a.err === 'busy' ? 'busy' : 'ai_failed_short')}</p></div>`;
  return `<div class="ai"><h4>${ic('spark')}${t('ai_result_t')}</h4><dl class="facts ai-f"><dt>${t('ai_pattern')}</dt><dd>${esc(a.pattern)}</dd><dt>${t('ai_cause')}</dt><dd>${esc(a.cause)}</dd><dt>${t('ai_fix')}</dt><dd>${esc(a.fix)}</dd></dl><p class="note mt">${t('ai_conf')}: ${t('sev_' + a.confidence)}</p></div>`;
}
function sheetSpot(id){
  const s = spots().find(x => x.id === id); if (!s) return '';
  const KIND = {g:'legend_green', r:'legend_red', y:'legend_yellow'};
  let body = `<p>${esc(L(s.note))}</p>`;
  if (s.k === 'g') body += `<dl class="facts">${s.hours ? `<dt>${t('open_hours')}</dt><dd>${esc(L(s.hours))}</dd>` : ''}${s.accepts ? `<dt>${t('accepts')}</dt><dd>${esc(L(s.accepts))}</dd>` : ''}</dl><button class="btn soft" data-act="open" data-v="book">${ic('truck')}${t('svc_book')}</button>`;
  else body += `<div><p class="lbl">${t('reports_7d', {n:sum(s.r7 || [])})}</p>${bars(s.r7, s.k)}</div><div id="spot-ai">${spotAIBox(s)}</div>${(s.rep || []).length ? `<button class="btn" data-act="spot-ai" data-id="${esc(s.id)}">${ic('spark')}${t('analyze_ai')}</button>` : ''}<button class="btn ghost" data-act="spot-report" data-id="${esc(s.id)}">${ic('flag')}${t('report_here')}</button>`;
  return `<div class="grab"></div><div class="sh-head"><span class="dot lg ${s.k}"></span><div class="grow"><h3>${esc(L(s.name))}</h3><span class="kind ${s.k}">${t(KIND[s.k])}</span></div><button class="ibtn" data-act="close" aria-label="${esc(tt('close'))}">${ic('x')}</button></div>${body}`;
}
function sheetReport(id){
  const m = (st.mapReports || []).find(x => x.id === id); if (!m) return '';
  const ks = SEED.stepKeys(m.cat), sp = m.spotId && spots().find(x => x.id === m.spotId), place = repPlace(m);
  return `<div class="grab"></div><div class="sh-head"><span class="dot lg rep${m.cat === 'missed' ? ' m' : ''}"></span><div class="grow"><h3>${t('cat_' + m.cat)}</h3><span class="kind">${t('rep_title')}</span></div><button class="ibtn" data-act="close" aria-label="${esc(tt('close'))}">${ic('x')}</button></div>
${place ? `<p class="addr">${ic('pin')}<span>${esc(place)}</span></p>` : ''}${m.summary ? `<div class="ai"><h4>${ic('spark')}${t('ai_check_title')}</h4><p>${esc(m.summary)}</p></div>` : ''}
<dl class="facts"><dt>${t('filed_on')}</dt><dd>${esc(fWhen(m.at))}</dd></dl><p><span class="st s${m.step}">${t(ks[m.step] || ks[0])}</span></p>
<p class="privacy">${ic('shield')}<span>${t('rep_private')}</span></p>${sp ? `<button class="btn soft" data-act="spot" data-id="${esc(sp.id)}">${ic('map')}${esc(L(sp.name))}</button>` : ''}`;
}
function sheetMissed(id){
  const m = (st.missedStreets || []).find(x => x.id === id); if (!m) return '';
  const own = m.id === st.missed.street, today = m.r7[6];
  return `<div class="grab"></div><div class="sh-head"><span class="dot lg miss${m.open ? '' : ' past'}"></span><div class="grow"><h3>${esc(missedName(m))}</h3><span class="kind m">${t(m.open ? 'm_missed' : 'miss_past')}</span></div><button class="ibtn" data-act="close" aria-label="${esc(tt('close'))}">${ic('x')}</button></div>
${m.step ? `<p><span class="st s${m.step}">${t(SEED.stepKeys('missed')[m.step])}</span> <span class="note">${m.step > 1 ? t('st_alerted') + ': ' : ''}${esc(fWhen(m.alertedAt))}</span></p>`
    : today ? `<div><div class="meter" role="progressbar" aria-valuemin="0" aria-valuemax="${SEED.MISSED_ALERT_AT}" aria-valuenow="${today}"><span style="width:${Math.min(100, today / SEED.MISSED_ALERT_AT * 100)}%"></span></div><p class="sub">${t('missed_count', {n:today, street:missedName(m)})}</p></div>` : ''}
<div><p class="lbl">${t('reports_7d', {n:sum(m.r7)})}</p>${bars(m.r7, 'm')}</div>
${own && !st.missed.mine && !st.missed.alertedAt ? `<button class="btn amber" data-act="missed">${ic('truck')}${t('missed_report')}</button>` : ''}
<p class="privacy">${ic('shield')}<span>${t('miss_private')}</span></p>`;
}
function sheetNotifs(){
  const list = st.notifs.slice().sort((a, b) => b.at - a.at).map(n => { const [a, b] = nText(n); return `<li class="nt ${n.read ? '' : 'unread'}"><span class="tic">${ic(n.kind === 'sms' ? 'chat' : (n.icon || 'bell'))}</span><div><b>${esc(a)}</b><span>${esc(b)}</span><small>${esc(fWhen(n.at))}${n.kind === 'sms' ? ' · SMS' : ''}</small></div></li>`; }).join('');
  return `<div class="grab"></div><div class="sec-row"><h3 class="sh-t">${t('notifications')}</h3><button class="ibtn" data-act="close" aria-label="${esc(tt('close'))}">${ic('x')}</button></div><ul class="ntl">${list || `<li class="sub">${t('no_notifs')}</li>`}</ul>`;
}
function weekRows(){
  const base = startOfDay(new Date()); let h = '';
  for (let i = 0; i < 7; i++){
    const d = new Date(base); d.setDate(d.getDate() + i);
    const dry = isDry(d), rem = new Date(d); rem.setDate(rem.getDate() - 2);
    h += `<div class="wk${i === 0 ? ' today' : ''}"><div class="wk-d"><b>${esc(fDow(d))}</b><small>${esc(fDM(d))}</small></div><div class="grow"><b>${t(dry ? 'sched_dry' : 'sched_wet')}</b><small>${esc(slotText())}</small></div>${dry ? `<span class="st s3">${ic('bell')}${i >= 2 ? t('rem_on', {date:fDM(rem)}) : t('rem_sent')}</span>` : ''}</div>`;
  }
  return h;
}
function swRow(k, on, a, v, sk){ return `<div class="sw"><div class="grow"><b>${t(k)}</b>${sk ? `<small>${t(sk)}</small>` : ''}</div><button class="tog ${on ? 'on' : ''}" role="switch" aria-checked="${on ? 'true' : 'false'}" aria-label="${esc(tt(k))}" data-act="${a}"${v ? ` data-v="${v}"` : ''}></button></div>`; }
function routeStreets(){
  const R = st.route; if (!R || !(R.streets || []).length) return '';
  const mine = SEED.norm(st.user.street);
  return `<section class="card"><h3 class="sec">${t('stops_title')}</h3><div class="chips mt">${R.streets.map(s => `<span class="chip ro${SEED.norm(s) === mine ? ' on' : ''}">${SEED.norm(s) === mine ? ic('home') : ''}${esc(s)}${SEED.norm(s) === mine ? ' · ' + t('your_street') : ''}</span>`).join('')}</div></section>`;
}
function vKasa(){
  const I = trackInfo();
  const top = st.user.verified
    ? `<section class="card" id="k-card">${kCard(I)}</section><div class="mapbox kmap" data-map="kasa"></div>${wasteKey()}${routeStreets()}`
    : verifyBanner();
  return `${top}
${missedCard(true)}
<section class="card"><h3 class="sec">${t('schedule')}</h3><div>${weekRows()}</div><p class="note">${t('sched_note')}</p></section>
<section class="card"><h3 class="sec">${t('notify_title')}</h3><div>${swRow('n_two_days', st.prefs.two, 'pref', 'two')}${swRow('n_start', st.prefs.start, 'pref', 'start')}${swRow('n_5min', st.prefs.five, 'pref', 'five')}</div><p class="lbl">${t('via')}</p><div class="seg">${['app', 'sms', 'call'].map(v => `<button class="${st.prefs.via === v ? 'on' : ''}" data-act="via" data-v="${v}" aria-pressed="${st.prefs.via === v}">${t('via_' + v)}</button>`).join('')}</div><p class="note">${t('n_sim_note')}</p></section>`;
}
function bkFacts(b){ return `<dl class="facts"><dt>${t('waste_type')}</dt><dd>${t('wt_' + b.type)} · ${t('bk_about_kg', {n:b.kg})}</dd><dt>${t('price')}</dt><dd>${b.price ? inr(b.price) : t('free')}</dd>${b.addr ? `<dt>${t('pickup_from')}</dt><dd>${esc(b.addr)}</dd>` : ''}</dl>`; }
/* A booking as the tracker shows it: the backend record, with the driver's weight once known. */
function bkTrack(p){
  const kg = p.finalKg != null ? p.finalKg : (p.est ? p.est.kg : 0), price = p.finalPrice != null ? p.finalPrice : p.price;
  return {phase:p.status, when:p.when, veh:p.veh, otp:p.otp, type:p.type, kg, price, addr:p.addr, driver:p.driver || null};
}
const curPickup = () => { const p = st.pickup; return p && p.status !== 'cancelled' && p.id !== st.bkSeen ? p : null; };
function bookEta(){
  const p = trk && trk.pickup, home = (p && p.home) || (st.pickup && st.pickup.home) || st.user.home;
  if (!p || !p.pos || !home || p.status !== 'onway') return '';
  const n = Math.max(1, Math.ceil(SEED.dist([p.pos.lat, p.pos.lng], home) / (18000 / 60)));
  return tt('bk_away', {n});
}
function vBookTrack(){
  const b = bkTrack(curPickup()), dv = b.driver;
  if (b.phase === 'scheduled') return `<section class="card done-card"><div class="done-ic">${ic('check')}</div><h2 class="t">${t('bk_sched_t')}</h2><p>${t('bk_sched_b', {slot:tt('when_' + b.when)})}</p></section><section class="card">${bkFacts(b)}${b.price ? `<p class="note">${t('pay_note', {amt:inr(b.price)})}</p>` : ''}</section><button class="btn ghost" data-act="bk-cancel">${t('cancel')}</button>`;
  const head = {finding:t('finding'), onway:t('on_way', {name:dv && dv.name ? dv.name : (dv && dv.vehicleNo) || ''}), arrived:t('arrived'), done:t('picked')}[b.phase] || '';
  const showMap = b.phase === 'onway' || b.phase === 'arrived';
  return `<section class="card"><div class="sec-row"><h3 class="sec">${head}</h3>${b.phase === 'finding' ? spin() : ''}</div>${b.phase === 'onway' ? `<p class="eta" id="bk-eta">${esc(bookEta())}</p>` : ''}${showMap ? `<div class="mapbox kmap" data-map="book"></div>${wasteKey()}` : ''}${dv && b.phase !== 'finding' ? `<div class="driver"><span class="dav">${ic(dv.name ? 'user' : 'truck')}</span><div class="grow"><b>${dv.name ? esc(dv.name) : t('veh_' + (dv.kind || b.veh))}</b><small>${dv.name ? t('veh_' + (dv.kind || b.veh)) + ' · ' : ''}${esc(dv.vehicleNo)}</small></div>${dv.phone ? `<a class="ibtn callb" href="tel:+91${esc(dv.phone)}" aria-label="${esc(tt('call_driver'))}" title="${esc(tt('call_driver'))}">${ic('phone')}</a>` : ''}</div>` : ''}${b.phase === 'arrived' ? `<div class="otpbox">${t('share_otp')}<b>${esc(b.otp)}</b></div><button class="btn" data-act="bk-handover">${ic('check')}${t('handed_over')}</button>` : ''}${b.phase === 'done' ? `<div class="done-ic">${ic('check')}</div>` : ''}</section>
<section class="card">${bkFacts(b)}${b.price && b.phase !== 'done' ? `<p class="note">${t('pay_note', {amt:inr(b.price)})}</p>` : ''}</section>
${b.phase === 'done' ? `<button class="btn" data-act="bk-new">${t('book_again')}</button>` : `<button class="btn ghost" data-act="bk-cancel">${t('cancel')}</button>`}`;
}
function sizePicker(b, msgKey){
  return `<div class="ai"><p>${t(msgKey)}</p><div class="col mt">${['s', 'm', 'l'].map(k => `<button class="opt ${b.est && b.est.size === k ? 'on' : ''}" data-act="bk-size" data-v="${k}" aria-pressed="${!!(b.est && b.est.size === k)}"><span class="oi">${ic(k === 'l' ? 'sofa' : 'bag')}</span><span><b>${t('bsz_' + k)}</b><small>${t('bk_about_kg', {n:SIZE_EST[k].kg})}</small></span></button>`).join('')}</div></div>`;
}
function vBook(){
  if (curPickup()) return vBookTrack();
  const b = U.bk;
  const e = b.est, p = e ? priceFor(e.kg) : 0;
  const photo = b.url
    ? `<div class="preview"><img src="${b.url}" alt="${esc(tt('bk_photo_t'))}"><button class="ibtn" data-act="bk-clear" aria-label="${esc(tt('bk_retake'))}">${ic('x')}</button></div>`
    : `<label class="drop tall"><input type="file" accept="image/*" data-change="bk-file" aria-label="${esc(tt('bk_photo_btn'))}"><span class="oi">${ic('camera')}</span><span><b>${t('bk_photo_btn')}</b><small>${t('bk_photo_d')}</small></span></label>${b.ai === 'manual' || (e && e.src === 'size') ? '' : `<button class="linkbtn" data-act="bk-manual">${t('bk_nophoto')}</button>`}`;
  let mid = '';
  if (b.ai === 'loading') mid = `<div class="ai"><h4>${spin()}${t('bk_estimating')}</h4></div>`;
  else if (b.ai === 'nowaste') mid = `<div class="ai"><h4>${ic('spark')}${t('bk_ai_t')}</h4><p>${t('bk_no_waste')}</p></div>`;
  else if (b.ai === 'na' || b.ai === 'err' || b.ai === 'busy') mid = sizePicker(b, b.ai === 'busy' ? 'busy' : 'bk_noai_t');
  else if (b.ai === 'manual') mid = sizePicker(b, 'bk_size_t');
  const kind = `<section><p class="lbl">1 · ${t('bk_kind_t')}</p><div class="bt">${['wet', 'dry'].map(k => `<button class="opt ${b.type === k ? 'on' : ''}" data-act="bk-type" data-v="${k}" aria-pressed="${b.type === k}"><span class="oi">${ic(k === 'wet' ? 'drop' : 'box')}</span><span><b>${t('wt_' + k)}</b><small>${t('wt_' + k + '_d')}</small></span></button>`).join('')}</div><p class="lbl0 mt">${t('bk_other_kind')}</p><div class="chips mt">${['garden', 'bulky'].map(k => `<button class="chip ${b.type === k ? 'on' : ''}" data-act="bk-type" data-v="${k}" aria-pressed="${b.type === k}">${ic(k === 'garden' ? 'leaf' : 'sofa')}${t('wt_' + k)}</button>`).join('')}</div></section>`;
  const hint = (e && b.aiType && b.type && b.aiType !== b.type) ? `<div class="hintbox"><p>${t('bk_ai_type', {type:tt('wt_' + b.aiType)})}</p><button class="btn soft sm" data-act="bk-type" data-v="${b.aiType}">${ic('check')}${t('bk_use_type', {type:tt('wt_' + b.aiType)})}</button></div>` : '';
  const estHtml = !e ? '' : `<section class="card"><h4 class="aih">${e.src === 'ai' ? ic('spark') + t('bk_ai_t') : ic('box') + t('bk_size_est')}</h4><div><p class="lbl0">${t('bk_est_w')}</p><p class="est-big">${t('bk_about_kg', {n:e.kg})}</p><p class="sub">${t('bk_range', {a:e.min, b:e.max})}</p></div>${e.items.length ? `<div><p class="lbl0">${t('bk_detected')}</p><div class="tags">${e.items.map(x => `<span class="tag">${esc(x)}</span>`).join('')}</div></div>` : ''}${e.note ? `<p class="sub">${esc(e.note)}</p>` : ''}${hint}</section>
<div class="price ${p ? '' : 'free'}"><div class="price-top"><span>${t('price')}</span><b>${p ? inr(p) : t('free')}</b></div>${p ? `<p class="calc">${t('price_calc', {short:7 - e.kg, amt:inr(p)})}</p><p class="tip">${t('price_tip', {n:7 - e.kg})}</p>` : ''}<p>${t('price_rule')}</p><p class="note">${t('bk_weigh_note')}</p></div>
<section><p class="lbl">${t('vehicle')}</p><div class="col">${['auto', 'truck'].map(v => `<button class="opt ${b.veh === v ? 'on' : ''}" data-act="bk-veh" data-v="${v}" aria-pressed="${b.veh === v}"><span class="oi">${ic(v === 'auto' ? 'truck' : 'box')}</span><span><b>${t('veh_' + v)}${b.aiVeh === v ? `<span class="aibadge">${ic('spark')}${t('bk_vehicle_ai')}</span>` : ''}</b><small>${t('veh_' + v + '_d')}</small></span></button>`).join('')}</div></section>`;
  const where = st.user.home ? `<p class="addr">${ic('shield')}<span>${t('bk_loc_home')}</span></p>`
    : b.lat != null ? `<p class="addr">${ic('check')}<span>${t('bk_loc_ok')}</span></p>`
    : `<button class="btn ghost sm" data-act="bk-loc">${b.locBusy ? spin() + t('loc_getting') : ic('pin') + t('bk_loc_add')}</button>${b.locErr ? `<p class="err">${t('loc_fail')}</p>` : ''}`;
  return `${kind}
${b.type ? `<section><p class="lbl">2 · ${t('bk_photo_t')}</p>${photo}${mid}</section>${estHtml}` : `<p class="note">${t('bk_kind_first')}</p>`}
<section><p class="lbl">${t('when')}</p><div class="chips">${['now', 'eve', 'tmr'].map(w => `<button class="chip ${b.when === w ? 'on' : ''}" data-act="bk-when" data-v="${w}">${t('when_' + w)}</button>`).join('')}</div></section>
<section><label class="lbl" for="bk-addr">${t('pickup_from')}</label><textarea id="bk-addr" class="field" rows="2" data-bind="bk.addr">${esc(b.addr)}</textarea><div class="mt">${where}</div></section>
${b.type && !e ? `<p class="note">${t('bk_need_photo')}</p>` : ''}<button class="btn" data-act="bk-confirm"${e && b.type && !b.busy ? '' : ' disabled'}>${ic('check')}${t('confirm_booking')}${e ? ' · ' + (p ? inr(p) : t('free')) : ''}</button>`;
}
function sellSlots(){ const a = []; for (let i = 1; i <= 3; i++){ const d = startOfDay(new Date()); d.setDate(d.getDate() + i); d.setHours(9, 0, 0, 0); a.push(d.getTime()); } return a; }
function vSell(){
  const s = U.sell, RC = rates(), q = k => s.q[k] || 0;
  if (s.done) return `<section class="card done-card"><div class="done-ic">${ic('check')}</div><h2 class="t">${t('sell_done')}</h2><p>${t('sell_done_l', {date:fDay(s.done.slot), time:tt('slot_time')})}</p><p class="amt">${inr(s.done.amt)}</p><p class="sub">${t('total_kg', {n:s.done.kg})} · ${t('sell_done_d')}</p><button class="btn" data-act="sell-new">${t('done')}</button></section>`;
  const kg = sum(RC.map(r => q(r.k))), amt = sum(RC.map(r => q(r.k) * r.rate)), sold = sum(st.sales.filter(x => x.status === 'paid').map(x => x.finalKg != null ? x.finalKg : x.kg));
  return `<section class="card"><div class="flow"><div><span class="fi">${ic('user')}</span>${t('how_1')}</div>${ic('right')}<div><span class="fi">${ic('truck')}</span>${t('how_2')}</div>${ic('right')}<div><span class="fi">${ic('recycle')}</span>${t('how_3')}</div></div><p class="sub">${t('sell_lead')}</p></section>
<section class="card"><div class="sec-row"><h3 class="sec">${t('rates_title')}</h3><span class="note">${t('sample_rates')}</span></div><div>${RC.map(r => `<div class="rc"><div class="grow"><b>${t('rc_' + r.k)}</b><small>${inr(r.rate)}${t('per_kg')}</small></div><div class="ms"><button data-act="sell-q" data-k="${esc(r.k)}" data-v="-1" aria-label="${esc(tt('less'))}">${ic('minus')}</button><span>${q(r.k)} ${t('kg')}</span><button data-act="sell-q" data-k="${esc(r.k)}" data-v="1" aria-label="${esc(tt('more'))}">${ic('plus')}</button></div></div>`).join('')}</div></section>
<div class="est"><div><span>${t('you_get')}</span><small>${t('total_kg', {n:kg})}</small></div><b>${inr(amt)}</b></div>
<section><p class="lbl">${t('sell_slot')}</p><div class="chips">${sellSlots().map((ts, i) => `<button class="chip ${s.slot === i ? 'on' : ''}" data-act="sell-slot" data-v="${i}">${esc(fDay(ts))}, ${t('slot_time')}</button>`).join('')}</div></section>
<button class="btn" data-act="sell-confirm"${kg && !s.busy ? '' : ' disabled'}>${ic('check')}${t('schedule_pickup')}</button>${kg ? '' : `<p class="note">${t('add_items')}</p>`}
${st.sales.length ? `<section class="card"><h3 class="sec">${t('past_sales')}</h3><div>${st.sales.map(x => `<div class="sale"><span>${esc(fDM(x.slot || x.createdAt))} · ${x.finalKg != null ? x.finalKg : x.kg} ${t('kg')}</span><b>${inr(x.finalAmt != null ? x.finalAmt : x.amt)} · ${t(x.status === 'paid' ? 'paid' : 'booked')}</b></div>`).join('')}</div><p class="note">${t('diverted', {n:sold})}</p></section>` : ''}`;
}
function verRow(){
  const v = st.user.verify || {status:'none'};
  const s = st.user.verified ? t('ver_ok_t') + (v.next ? ' · ' + t('ver_pending_t') : '') : v.status === 'pending' ? t('ver_pending_t') : v.status === 'rejected' ? t('ver_no_t') : t('ver_none');
  return `<button class="place" data-act="open" data-v="verify"><span class="ti sm${st.user.verified ? '' : ' warn'}">${ic(st.user.verified ? 'home' : 'alert')}</span><span class="grow"><b>${t('ver_status')}</b><small>${s}</small></span>${ic('right')}</button>`;
}
function vSettings(){
  return `<section class="card"><h3 class="sec">${t('profile')}</h3><div><label class="lbl" for="s-name">${t('name_label')}</label><input id="s-name" class="field" data-bind="st.user.name" value="${esc(st.user.name)}" autocomplete="name"></div><div><label class="lbl" for="s-addr">${t('address_label')}</label><textarea id="s-addr" class="field" rows="3" data-bind="st.user.address">${esc(st.user.address)}</textarea></div>
<div><label class="lbl" for="s-street">${t('street_opt')}</label><input id="s-street" class="field" data-bind="st.user.street" value="${esc(st.user.street)}" list="s-streets" autocomplete="off"><datalist id="s-streets">${allStreets().map(x => `<option value="${esc(x)}">`).join('')}</datalist><p class="note mt">${t('profile_lead')}</p></div><p class="sub">${t('phone_label')}: +91 ${esc(fPhone(st.user.phone))}</p></section>
${verRow()}
<section class="card"><h3 class="sec">${t('language')}</h3><div class="langs">${['en', 'hi', 'kn'].map(l => `<button class="lang ${st.lang === l ? 'on' : ''}" data-act="lang" data-v="${l}" lang="${l}" aria-pressed="${st.lang === l}">${NATIVE[l]}<small>${ENGN[l]}</small></button>`).join('')}</div></section>
<section class="card"><h3 class="sec">${t('text_size')}</h3><div class="seg">${[0, 1, 2].map(i => `<button class="${st.size === i ? 'on' : ''}" data-act="size-set" data-v="${i}" aria-pressed="${st.size === i}" style="font-size:${[15, 18, 21][i]}px">A${'+'.repeat(i)}</button>`).join('')}</div><p class="sub">${t('size_' + st.size)}</p></section>
<section class="card"><h3 class="sec">${t('appearance')}</h3><div class="seg"><button class="${st.mode === 'light' ? 'on' : ''}" data-act="mode" data-v="light" aria-pressed="${st.mode === 'light'}">${ic('sun')}${t('light')}</button><button class="${st.mode === 'dark' ? 'on' : ''}" data-act="mode" data-v="dark" aria-pressed="${st.mode === 'dark'}">${ic('moon')}${t('dark')}</button></div></section>
<section class="card">${swRow('read_aloud_setting', st.readAloud, 'read-toggle', '', 'read_aloud_d')}</section>
<a class="place" href="#staff"><span class="ti sm">${ic('staff')}</span><span class="grow"><b>${t('staff_version')}</b><small>${t('staff_version_d')}</small></span>${ic('right')}</a>
<button class="btn ghost" data-act="logout">${ic('logout')}${t('logout')}</button>
<p class="note center">${t('about')}</p>`;
}
function vVerify(){
  const v = st.user.verify || {status:'none'}, F = U.vf, E = F.errs || {};
  if (st.user.verified && !F.editing) return `<section class="card done-card"><div class="done-ic">${ic('check')}</div><h2 class="t">${t('ver_ok_t')}</h2><p>${t('ver_ok_b', {route:(st.route && st.route.name) || '-'})}</p><p class="sub">${v.by === 'gps' ? t('ver_by_gps') : t('ver_by_office')}</p></section>
${st.user.home ? `<div class="mapbox kmap sm" data-map="myhome"></div>${wasteKey()}` : ''}
${v.next ? `<section class="card vban pend"><div class="row">${ic('clock')}<div class="grow"><p class="sub">${t('ver_next_wait')}</p></div></div></section>` : v.nextReason ? `<section class="card vban no"><div class="row">${ic('alert')}<div class="grow"><p class="sub">${t('ver_next_no', {reason:v.nextReason})}</p></div></div></section>` : ''}
<button class="btn ghost" data-act="vf-edit">${ic('home')}${t('ver_change')}</button>
<p class="note">${t('ver_private')}</p>`;
  if (v.status === 'pending' && !F.editing) return `<section class="card done-card"><div class="done-ic wait">${ic('clock')}</div><h2 class="t">${t('ver_pending_t')}</h2><p>${t('ver_pending_b', {date:fDay(v.submittedAt || now())})}</p></section><button class="btn ghost" data-act="vf-edit">${ic('pin')}${t('ver_again')}</button>`;
  const gps = canGps();
  return `${v.status === 'rejected' ? `<section class="card vban no"><div class="row">${ic('alert')}<div class="grow"><b>${t('ver_no_t')}</b><p class="sub">${t('ver_no_b', {reason:v.reason || '-'})}</p></div></div></section>` : ''}
<section class="card"><div class="kh"><span class="kh-ic">${ic('home')}</span><div class="grow"><b>${t('ver_title')}</b><p class="sub">${t('ver_lead')}</p></div></div></section>
<section><p class="lbl">1 · ${t('ver_step_loc')}</p>
${gps ? `<button class="btn soft" data-act="vf-loc"${F.locBusy ? ' disabled' : ''}>${ic('pin')}${t('ver_gps_btn')}</button><p class="sub mt">${t('ver_gps_d')}</p>` : `<div class="hintbox"><p>${t('ver_gps_na')}</p></div>`}
<p class="sub mt" id="vf-locmsg" aria-live="polite">${vfMsg(F)}</p>${E.pin ? `<p class="err" id="vf-pin-err">${t('ver_need_pin')}</p>` : ''}
${gps ? `<p class="lbl0 mt">${t('ver_map_t')}</p>` : ''}<div class="mapbox kmap pick mt" data-map="verify"></div>${wasteKey()}${gps ? `<p class="note">${t('ver_map_d')}</p>` : ''}</section>
<section><label class="lbl" for="vf-addr">2 · ${t('ver_addr_t')}</label><textarea id="vf-addr" class="field" rows="2" data-bind="vf.address">${esc(F.address)}</textarea>
<label class="lbl mt" for="vf-street">${t('ver_street_t')}</label><input id="vf-street" class="field" data-bind="vf.street" value="${esc(F.street)}" list="vf-streets" autocomplete="off"><datalist id="vf-streets">${allStreets().map(x => `<option value="${esc(x)}">`).join('')}</datalist></section>
<p class="privacy">${ic('shield')}<span>${t('ver_private')}</span></p>
<button class="btn" id="vf-send" data-act="vf-send"${F.sending ? ' disabled' : ''}>${vfBtn(F)}</button>
${F.editing ? `<button class="btn ghost" data-act="vf-cancel">${t('cancel')}</button>` : ''}`;
}
function vCallback(){
  const C = U.cb;
  if (C.phase === 'done'){
    const r = C.result;
    return `<section class="card done-card"><div class="done-ic">${ic('phone')}</div><h2 class="t">${t('cb_done')}</h2><p>${t('cb_done_d', {phone:fPhone(st.user.phone)})}</p><p class="note">${esc(r.id)}</p></section>
<section class="card"><h3 class="sec">${t('cb_summary')}</h3>${r.summary ? `<p>${esc(r.summary)}</p>` : ''}<dl class="facts"><dt>${t('cb_cat')}</dt><dd>${t(CBKEY[r.cat] || 'cat_other')}</dd><dt>${t('urgency')}</dt><dd>${t('sev_' + r.urgency)}</dd>${r.dept ? `<dt>${t('department')}</dt><dd>${esc(r.dept)}</dd>` : ''}</dl>${r.advice ? `<div class="ai"><h4>${ic('spark')}${t('cb_advice')}</h4><p>${esc(r.advice)}</p></div>` : ''}</section>
<button class="btn ghost" data-act="cb-new">${t('cb_new')}</button>`;
  }
  const busy = C.phase === 'loading';
  return `<section class="card"><div class="kh"><span class="kh-ic">${ic('phone')}</span><div class="grow"><b>${t('cb_title')}</b><p class="sub">${t('cb_lead')}</p></div></div></section>
<section><label class="lbl" for="cb-text">${t('cb_label')}</label><div class="ta-wrap"><textarea id="cb-text" class="field" rows="5" data-bind="cb.text" placeholder="${esc(tt('cb_ph'))}">${esc(C.text)}</textarea>${micBtn('cb-text')}</div>${C.err ? `<p class="err">${esc(C.err)}</p>` : ''}</section>
<button class="btn" data-act="cb-send"${busy ? ' disabled' : ''}>${busy ? spin() + t('cb_analyzing') : ic('send') + t('cb_send')}</button>
<p class="note">${t('cb_note')}</p>`;
}
function vHelp(){
  return `<main class="chat" id="screen"><div class="chat-strip${aiOn() ? '' : ' off'}" data-noread>${aiOn() ? ic('spark') + t('chat_sub') : ic('alert') + t('ai_offline')}</div>
<div class="msgs" id="msgs" aria-live="polite">${chatHtml()}</div>
<div class="cb-link"><button class="linkbtn" data-act="open" data-v="callback">${ic('phone')}${t('chat_callback')}</button></div>
<form class="composer" data-form="chat">${micBtn('chat-in')}<textarea id="chat-in" rows="1" data-bind="chatDraft" placeholder="${esc(tt('chat_ph'))}" aria-label="${esc(tt('chat_ph'))}">${esc(U.chatDraft)}</textarea><button class="ibtn send" type="submit" aria-label="${esc(tt('send'))}"${U.chatBusy ? ' disabled' : ''}>${ic('send')}</button></form></main>`;
}
function vBody(c){
  switch (c.v){
    case 'report': return vReport();
    case 'map': return vMap();
    case 'kasa': return vKasa();
    case 'help': return vHelp();
    case 'book': return vBook();
    case 'sell': return vSell();
    case 'settings': return vSettings();
    case 'callback': return vCallback();
    case 'verify': return vVerify();
    case 'complaint': return vComplaint(c.id);
    default: return vHome();
  }
}
function callHtml(){
  const c = U.call;
  return `<div class="call" role="dialog" aria-label="${esc(tt('incoming_call'))}"><div><p class="call-k">${t('incoming_call')}</p><div class="ring">${logo(64)}</div><h2>KasaTrace</h2><p class="call-s">${t(c.on ? 'call_connected' : 'call_sub')}</p>${c.on ? `<p class="call-msg">${esc(tt(c.k, rv(c.v)))}</p>` : ''}</div><div class="call-acts">${c.on ? `<button class="call-btn no" data-act="call-no" aria-label="${esc(tt('call_end'))}">${ic('x')}</button>` : `<button class="call-btn no" data-act="call-no" aria-label="${esc(tt('decline'))}">${ic('x')}</button><button class="call-btn yes" data-act="call-yes" aria-label="${esc(tt('answer'))}">${ic('phone')}</button>`}</div></div>`;
}
function renderOverlay(){
  const o = $('#ovl'); if (!o) return;
  let h = '';
  if (U.sheet && st.logged) h += `<div class="scrim" data-scrim="1"><div class="sheet" role="dialog" aria-modal="true">${U.sheet.type === 'spot' ? sheetSpot(U.sheet.id) : U.sheet.type === 'rep' ? sheetReport(U.sheet.id) : U.sheet.type === 'miss' ? sheetMissed(U.sheet.id) : sheetNotifs()}</div></div>`;
  if (U.call) h += callHtml();
  o.innerHTML = h;
}
function siteLabels(){
  const a = $('#sw-cit'), b = $('#sw-staff');
  if (a) a.textContent = st.lang ? tt('site_citizen') : 'Citizen';
  if (b) b.textContent = st.lang ? tt('site_staff') : 'Staff';
}
function render(){
  const root = document.documentElement;
  root.lang = st.lang || 'en'; root.dataset.mode = st.mode; root.style.setProperty('--fs', SIZES[st.size] || SIZES[0]);
  siteLabels();
  const view = $('#view'); if (!view) return;
  unmountMaps();
  const c = cur(), key = [st.lang, st.logged, c.v, c.id || '', U.repTab].join(':');
  const old = $('#screen'), keep = (old && U.lastView === key) ? old.scrollTop : 0;
  let h;
  if (!st.lang) h = vLang();
  else if (!st.logged) h = vLogin();
  else { const body = vBody(c); h = `<div class="shell">${tabbar()}${topbar(c)}${c.v === 'help' ? body : `<main class="screen" id="screen"><div class="wrap">${body}</div></main>`}</div>`; }
  view.innerHTML = h;
  U.lastView = key;
  const scr = $('#screen'); if (scr && c.v !== 'help') scr.scrollTop = keep;
  if (c.v === 'help'){ const m = $('#msgs'); if (m) m.scrollTop = m.scrollHeight; const ta = $('#chat-in'); if (ta) autosize(ta); }
  if (st.logged) mountMaps();
  trkSig = sigOf(trackInfo());
  renderOverlay(); updateBadge();
}
const toTop = () => { const s = $('#screen'); if (s) s.scrollTop = 0; };
const focusSoon = sel => setTimeout(() => { const e = $(sel); if (e) e.focus(); }, 60);

/* ---------- actions ---------- */
function setPath(o, p, v){ const ks = p.split('.'); let x = o; for (let i = 0; i < ks.length - 1; i++) x = x[ks[i]]; x[ks[ks.length - 1]] = v; }
function setBind(p, v){
  if (p.startsWith('st.')){ setPath(st, p.slice(3), v); save(); if (p === 'st.user.address' && U.bk.phase === 'form') U.bk.addr = v; if (st.logged && p.startsWith('st.user.')) saveProfileSoon(); }
  else setPath(U, p, v);
}
function openTarget(v){
  U.sheet = null;
  if (['home', 'report', 'map', 'kasa', 'help'].includes(v)){ U.tab = v; U.stack = []; }
  else if (v === 'track'){ U.tab = 'report'; U.repTab = 'track'; U.stack = []; }
  else {
    if (v === 'book' && U.bk.phase === 'form') U.bk.addr = st.user.address;
    if (v === 'verify' && U.vf.lat == null && !U.vf.editing){ U.vf = freshVF(); delete MAPVIEW.verify; delete FITKEY.verify; }
    if (cur().v !== v) U.stack.push({v});
  }
  render(); toTop();
}
function clearFile(){ const R = U.rf; if (R.url){ try { URL.revokeObjectURL(R.url); } catch (e) {} } R.file = null; R.url = ''; R.video = false; R.ai = null; }
async function submitReport(){
  const R = U.rf; if (R.sending) return;
  R.errs = {cat:!R.cat, proof:R.cat === 'person' && !R.file, confirm:!R.confirm, place:(R.placeMode === 'other' && !R.place.trim()) || (R.placeMode === 'gps' && R.lat == null)};
  if (Object.values(R.errs).some(Boolean)){ render(); setTimeout(() => { const e = $('.err'); if (e) e.scrollIntoView({block:'center', behavior:'smooth'}); }, 40); return; }
  const ai = (R.ai && typeof R.ai === 'object') ? {summary:R.ai.summary, types:R.ai.waste_types, severity:R.ai.severity} : null;
  R.sending = true; render();
  try {
    const photo = R.file && !R.video ? await shrink(R.file) : null;
    const c = await DATA.call('fileComplaint', {cat:R.cat, placeMode:R.placeMode, place:R.placeMode === 'other' ? R.place.trim() : '', spotId:R.spotId, lat:R.placeMode === 'gps' ? R.lat : null, lng:R.placeMode === 'gps' ? R.lng : null,
      details:R.details.trim(), who:WHO[R.cat] ? R.who : '', whoId:R.whoId.trim(), proof:R.file ? (R.video ? 'video' : 'photo') : null, ai, photo});
    st.complaints = [c].concat(st.complaints.filter(x => x.id !== c.id));
    clearFile(); U.rf = freshRF(); U.rf.sentId = c.id; save(); render(); toTop();
    toast(tt('report_sent'), tt('report_sent_d', {id:c.id}), 'app', 'check');
    refreshSoon();
  } catch (e){ if (U.rf === R){ R.sending = false; render(); } failToast(e); }
}
async function submitVerify(){
  const F = U.vf; if (F.sending) return;
  if (F.lat == null){ F.errs = {pin:true}; render(); setTimeout(() => { const e = $('.err'); if (e) e.scrollIntoView({block:'center', behavior:'smooth'}); }, 40); return; }
  const method = F.method === 'gps' ? 'gps' : 'map';
  F.sending = true; render();
  try {
    const u = await DATA.call('submitVerification', {method, lat:F.lat, lng:F.lng, acc:method === 'gps' ? F.acc : null, address:F.address.trim(), street:F.street.trim()});
    const routeName = u.routeName || ''; delete u.routeName;
    st.user = Object.assign({}, st.user, u); save();
    U.vf = freshVF(); dropMapViews(); render(); toTop();
    const v = u.verify || {};
    if (u.verified && v.by === 'gps' && !v.next) toast(tt('ver_done_t'), tt('ver_done_b', {route:routeName || '-', tab:tt('tab_kasa')}), 'app', 'check');
    else if (u.verified && v.next) toast(tt('ver_sent_t'), tt('ver_change_sent_b'), 'app', 'check');
    else toast(tt('ver_sent_t'), method === 'gps' ? tt('ver_far_b') : tt('ver_sent_b'), 'app', 'check');
    refreshSoon(50); pollTrack(true);
  } catch (e){
    if (U.vf === F){ F.sending = false; render(); }
    if (e && e.code === 'outside') toast(tt('save_failed'), tt('ver_outside'), 'app', 'alert'); else failToast(e);
  }
}
async function reportMissed(){
  try {
    const was = st.missed.alertedAt;
    st.missed = await DATA.call('reportMissed');
    save(); render();
    if (!st.missed.alertedAt) toast(tt('missed_you'), tt('missed_count', {n:st.missed.count, street:st.user.street}), 'app', 'check');
    if (!was && st.missed.alertedAt) refreshSoon(50); else refreshSoon();
  } catch (e){ failToast(e); }
}
async function bookConfirm(){
  const b = U.bk; if (!b.est || !b.type || b.busy) return;
  b.busy = true; render();
  try {
    const photo = b.file ? await shrink(b.file) : null;
    const p = await DATA.call('bookPickup', {type:b.type, aiType:b.aiType, est:b.est, veh:b.veh, aiVeh:b.aiVeh, when:b.when, addr:b.addr, photo, lat:b.lat, lng:b.lng});
    st.pickup = p; st.bkSeen = ''; clearBkFile(); U.bk = freshBK(); delete MAPVIEW.book; delete FITKEY.book; save(); render(); toTop(); refreshSoon(); pollTrack(true);
  } catch (e){ b.busy = false; render(); failToast(e); }
}
async function pickupAct(op){
  const p = st.pickup; if (!p) return;
  try { const r = await DATA.call(op, p.id); st.pickup = op === 'cancelPickup' ? null : r; clearBkFile(); U.bk = freshBK(); save(); render(); toTop(); refreshSoon(); }
  catch (e){ failToast(e); refreshSoon(); }
}
async function sellConfirm(){
  const s = U.sell, kg = sum(rates().map(r => s.q[r.k] || 0)); if (!kg || s.busy) return;
  s.busy = true; render();
  try {
    const r = await DATA.call('bookSale', {q:s.q, slot:sellSlots()[s.slot]});
    s.done = {kg:r.kg, amt:r.amt, slot:r.slot}; s.busy = false;
    st.sales = [r].concat(st.sales.filter(x => x.id !== r.id)); save(); render(); toTop(); refreshSoon();
  } catch (e){ s.busy = false; render(); failToast(e); }
}
function act(a, v, id, el){
  const R = U.rf;
  switch (a){
    case 'lang': st.lang = v; save(); render(); break;
    case 'lang-reset': st.lang = null; save(); render(); break;
    case 'size': st.size = (st.size + 1) % 3; save(); render(); toast(tt('text_size'), tt('size_' + st.size), 'app', 'eye'); break;
    case 'size-set': st.size = +v; save(); render(); break;
    case 'mode': st.mode = v; save(); render(); break;
    case 'read-toggle': st.readAloud = !st.readAloud; if (!st.readAloud) stopSpeak(); save(); render(); break;
    case 'login-send': {
      const p = (U.login.phone || '').replace(/\D/g, '');
      if (p.length !== 10){ U.login.err = tt('phone_invalid'); render(); focusSoon('#ph'); break; }
      U.login.err = ''; U.login.phone = p;
      DATA.call('requestOtp', p).then(() => { U.login.step = 'otp'; U.login.otp = ''; render(); focusSoon('#otp'); }).catch(e => { U.login.err = errText(e); render(); });
      break;
    }
    case 'login-fill-code': U.login.otp = '1234'; U.login.err = ''; render(); break;
    case 'login-verify': {
      if (U.login.busy) break;
      U.login.busy = true;
      DATA.call('verifyOtp', U.login.phone, (U.login.otp || '').trim()).then(r => {
        U.login.busy = false; U.login.err = '';
        st.user = Object.assign({}, fresh().user, r.user);
        if (!r.isNew && st.user.name){ finishLogin(); return; }   // a returning citizen goes straight in
        U.login.step = 'profile'; render();
      }).catch(e => { U.login.busy = false; U.login.err = /otp/.test((e && e.code) || '') ? tt('wrong_otp') : errText(e); render(); });
      break;
    }
    case 'login-back': U.login.step = 'phone'; U.login.err = ''; render(); break;
    case 'login-save': {
      if (U.login.busy) break;
      st.user.phone = U.login.phone || st.user.phone;
      U.login.busy = true;
      const p = {name:st.user.name.trim(), address:st.user.address.trim(), street:(st.user.street || '').trim()};
      DATA.call('saveProfile', p).then(u => { U.login.busy = false; st.user = Object.assign({}, st.user, u); finishLogin(true); }).catch(e => { U.login.busy = false; failToast(e); });
      break;
    }
    case 'tab': U.tab = v; U.stack = []; U.sheet = null; render(); toTop(); if (v === 'kasa' || v === 'home') pollTrack(true); break;
    case 'open': openTarget(v); break;
    case 'back': U.stack.pop(); render(); break;
    case 'read': if (U.speaking) stopSpeak(); else readScreen(); updateSpeakBtn(); break;
    case 'notifs': {
      U.sheet = {type:'notifs'}; renderOverlay();
      const had = st.notifs.some(n => !n.read);
      st.notifs.forEach(n => { n.read = true; }); save(); updateBadge();
      if (had) DATA.call('markNotifsRead').catch(() => {});
      break;
    }
    case 'close': U.sheet = null; renderOverlay(); break;
    case 'rep-tab': U.repTab = v; if (v === 'new' && R.sentId) U.rf = freshRF(); render(); toTop(); break;
    case 'open-c': U.stack.push({v:'complaint', id}); render(); toTop(); break;
    case 'rf-cat': R.cat = v; R.errs.cat = false; if (WHO[v] && !WHO[v].includes(R.who)) R.who = WHO[v][0]; render(); break;
    case 'rf-place': R.placeMode = v; R.errs.place = false; render(); if (v === 'gps' && R.lat == null) locate(R, 'rgps'); break;
    case 'rf-loc': locate(R, 'rgps'); break;
    case 'rf-who': R.who = v; render(); break;
    case 'rf-clear': clearFile(); render(); break;
    case 'rf-ai-use': if (R.ai && R.ai.suggested_category){ R.cat = R.ai.suggested_category; if (WHO[R.cat] && !WHO[R.cat].includes(R.who)) R.who = WHO[R.cat][0]; } render(); break;
    case 'rf-submit': submitReport(); break;
    case 'rf-another': U.rf = freshRF(); render(); toTop(); break;
    case 'missed': reportMissed(); break;
    case 'pref': st.prefs[v] = !st.prefs[v]; save(); render(); DATA.call('savePrefs', st.prefs).catch(failToast); break;
    case 'via': st.prefs.via = v; save(); render(); DATA.call('savePrefs', st.prefs).catch(failToast); break;
    case 'filter': U.mapFilter = v; render(); break;
    case 'spot': U.sheet = {type:'spot', id}; renderOverlay(); break;
    case 'rep': U.sheet = {type:'rep', id}; renderOverlay(); break;
    case 'miss': U.sheet = {type:'miss', id}; renderOverlay(); break;
    case 'see-missed': U.mapFilter = 'missed'; U.tab = 'map'; U.stack = []; U.sheet = null; render(); toTop(); break;
    case 'spot-ai': spotAI(id); break;
    case 'spot-report': { const s = spots().find(x => x.id === id); U.sheet = null; U.tab = 'report'; U.stack = []; U.repTab = 'new'; U.rf = freshRF(); U.rf.cat = 'dumping'; U.rf.placeMode = 'other'; U.rf.place = s ? L(s.name) : ''; U.rf.spotId = s ? s.id : null; render(); toTop(); break; }
    case 'vf-loc': locateHome(); break;
    case 'vf-edit': U.vf = freshVF(); U.vf.editing = true; delete MAPVIEW.verify; delete FITKEY.verify; render(); toTop(); break;
    case 'vf-cancel': U.vf = freshVF(); delete MAPVIEW.verify; delete FITKEY.verify; render(); toTop(); break;
    case 'vf-send': submitVerify(); break;
    case 'bk-type': U.bk.type = v; U.bk.veh = (v === 'bulky' || (U.bk.est && U.bk.est.kg > 300) || U.bk.aiVeh === 'truck') ? 'truck' : 'auto'; render(); break;
    case 'bk-size': { const z = SIZE_EST[v]; if (!z) break; U.bk.est = {kg:z.kg, min:z.min, max:z.max, items:[], note:'', src:'size', size:v}; U.bk.kg = z.kg; U.bk.aiVeh = null; if (v === 'l' && U.bk.type === 'bulky') U.bk.veh = 'truck'; render(); break; }
    case 'bk-manual': U.bk.ai = 'manual'; render(); break;
    case 'bk-clear': clearBkFile(); U.bk.ai = null; U.bk.est = null; U.bk.aiVeh = null; render(); break;
    case 'bk-veh': U.bk.veh = v; render(); break;
    case 'bk-when': U.bk.when = v; render(); break;
    case 'bk-loc': { const b = U.bk; if (b.locBusy) break; b.locBusy = true; b.locErr = ''; render(); getLoc().then(p => { b.lat = p.lat; b.lng = p.lng; }).catch(() => { b.locErr = 'fail'; }).then(() => { b.locBusy = false; if (cur().v === 'book') render(); }); break; }
    case 'bk-confirm': bookConfirm(); break;
    case 'bk-handover': pickupAct('handoverPickup'); break;
    case 'bk-cancel': pickupAct('cancelPickup'); break;
    case 'bk-new': if (st.pickup) st.bkSeen = st.pickup.id; clearBkFile(); U.bk = freshBK(); save(); render(); toTop(); break;
    case 'sell-q': { const k = el.dataset.k; U.sell.q[k] = Math.max(0, Math.min(200, (U.sell.q[k] || 0) + (+v))); render(); break; }
    case 'sell-slot': U.sell.slot = +v; render(); break;
    case 'sell-confirm': sellConfirm(); break;
    case 'sell-new': U.sell = freshSell(); render(); toTop(); break;
    case 'chat-q': chatSend(tt('q' + v)); break;
    case 'say': { const m = U.chat[+v]; if (m) speak(cleanAI(m.text), false); break; }
    case 'say-hello': speak(tt('chat_hello'), true); break;
    case 'mic': toggleMic(v); break;
    case 'cb-send': cbSend(); break;
    case 'cb-new': U.cb = {text:'', phase:'form', result:null, err:''}; render(); break;
    case 'call-yes': if (U.call){ U.call.on = true; renderOverlay(); speak(tt(U.call.k, rv(U.call.v)), true); } break;
    case 'call-no': U.call = null; stopSpeak(); renderOverlay(); break;
    case 'logout': {
      DATA.call('logout').catch(() => {}); stopWatch();
      st = Object.assign(fresh(), {lang:st.lang, mode:st.mode, size:st.size, readAloud:st.readAloud});
      booted = false; shown.clear(); trk = null; dropMapViews();
      U.login = {step:'phone', phone:'', otp:'', err:''}; U.stack = []; U.tab = 'home'; U.sheet = null; U.chat = []; U.rf = freshRF(); U.bk = freshBK(); U.vf = freshVF(); U.sell = freshSell();
      save(); render(); break;
    }
  }
}
function finishLogin(fromProfile){
  st.logged = true; booted = false; shown.clear(); trk = null; dropMapViews();
  U.login = {step:'phone', phone:'', otp:'', err:''};
  U.tab = 'home'; U.stack = []; U.bk = freshBK(); U.vf = freshVF(); save(); render();
  const fn = firstName();
  toast(fn ? tt('welcome_t', {name:fn}) : tt('greet_plain'), tt('welcome_b'), 'app', 'check');
  refresh(); startWatch(); pollTrack(true);
  void fromProfile;
}

/* ---------- events ---------- */
document.addEventListener('click', e => {
  if (staffShown()) return;
  const sc = e.target.closest('[data-scrim]');
  if (sc && e.target === sc){ U.sheet = null; renderOverlay(); return; }
  const el = e.target.closest('[data-act]'); if (!el || !el.closest('#app')) return;
  act(el.dataset.act, el.dataset.v, el.dataset.id, el);
});
document.addEventListener('change', e => {
  const el = e.target, n = el.dataset && el.dataset.change; if (!n || !el.closest('#app')) return;
  if (n === 'rf-file'){ const f = el.files && el.files[0]; if (!f) return; clearFile(); const R = U.rf; R.file = f; R.video = /^video\//.test(f.type); R.url = URL.createObjectURL(f); R.errs.proof = false; render(); if (!R.video) aiPhoto(f); }
  if (n === 'rf-confirm'){ U.rf.confirm = el.checked; U.rf.errs.confirm = false; }
  if (n === 'bk-file'){ const f = el.files && el.files[0]; if (!f) return; clearBkFile(); const b = U.bk; b.file = f; b.url = URL.createObjectURL(f); b.est = null; b.aiVeh = null; b.ai = null; render(); aiWeigh(f); }
});
document.addEventListener('input', e => {
  const el = e.target; if (!el.closest || !el.closest('#app')) return;
  if (el.id === 'ph'){ const v = el.value.replace(/\D/g, '').slice(0, 10); if (v !== el.value) el.value = v; }
  if (el.id === 'otp'){ const v = el.value.replace(/\D/g, '').slice(0, 4); if (v !== el.value) el.value = v; }
  if (el.dataset && el.dataset.bind) setBind(el.dataset.bind, el.value);
  if (el.id === 'chat-in') autosize(el);
});
document.addEventListener('keydown', e => {
  if (staffShown()) return;
  const el = e.target;
  if (e.key === 'Escape'){ if (U.call){ U.call = null; stopSpeak(); renderOverlay(); } else if (U.sheet){ U.sheet = null; renderOverlay(); } return; }
  if (e.key === 'Enter'){
    if (el.id === 'chat-in' && !e.shiftKey){ e.preventDefault(); chatSend(U.chatDraft); return; }
    if (el.id === 'ph'){ e.preventDefault(); act('login-send'); return; }
    if (el.id === 'otp'){ e.preventDefault(); act('login-verify'); return; }
  }
});
document.addEventListener('submit', e => { if (!e.target.closest('#app')) return; e.preventDefault(); if (e.target.dataset.form === 'chat') chatSend(U.chatDraft); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && st.logged){ refreshSoon(100); pollTrack(true); } });
window.addEventListener('hashchange', () => { setTimeout(() => { if (!staffShown()){ render(); if (st.logged){ refreshSoon(100); pollTrack(true); } } }, 0); });
let ticking = false, lastTick = 0;
setInterval(() => {
  if (!st.logged || staffShown()) return;
  const v = cur().v, fast = v === 'kasa' || v === 'home' || (v === 'book' && curPickup());
  if (fast ? Date.now() - lastTrk > 2800 : Date.now() - lastTrk > 20000) pollTrack();
  // In the Claude-hosted page and in browser-only mode this page runs the clock for its own pickups and truck alerts.
  // (The KasaTrace server runs it for everyone.)
  if (DATA.mode !== 'server' && DATA.mode !== 'starting' && !ticking && Date.now() - lastTick > 2000){
    ticking = true; lastTick = Date.now();
    DATA.call('tick').then(ch => { ticking = false; if (ch) refreshSoon(50); }).catch(() => { ticking = false; });
  }
}, 1000);

/* ---------- start ---------- */
render();
DATA.ready.then(mode => {
  document.documentElement.dataset.backend = mode;
  if (st.logged){
    if (!DATA.api.hasSession()) signedOut();
    else { refresh(); startWatch(); pollTrack(true); }
  }
  else DATA.call('publicMap').then(m => { m = cleanBoot(m); st.spots = m.spots; st.mapReports = m.mapReports; st.missedStreets = m.missedStreets; if (m.ward) st.ward = m.ward; }).catch(() => {});
  // someone may already be typing their number: don't pull the field out from under them
  const a = document.activeElement;
  if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.closest('#view')) pendingRender = true; else render();
});
}
