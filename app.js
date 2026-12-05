/* KasaTrace citizen app demo. Team Invictus, HackBites 4.0. */
{
'use strict';
const S = window.KT_STR || {en:{}};
const NATIVE = {en:'English', hi:'हिन्दी', kn:'ಕನ್ನಡ'};
const ENGN = {en:'English', hi:'Hindi', kn:'Kannada'};
const LOC = {en:'en-IN', hi:'hi-IN', kn:'kn-IN'};
const LNAME = {en:'English', hi:'Hindi (in Devanagari script)', kn:'Kannada (in Kannada script)'};
const SIZES = ['16px', '18.5px', '21px'];
const KEY = 'kasatrace-demo-v1';
const DAY = 86400000;
const $ = (q, r) => (r || document).querySelector(q);
const $$ = (q, r) => Array.from((r || document).querySelectorAll(q));
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const wait = ms => new Promise(r => setTimeout(r, ms));
const sum = a => a.reduce((x, y) => x + y, 0);

/* ---------- state ---------- */
function startOfDay(d){ const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function idFor(ts, n){ const d = new Date(ts); return 'KT-' + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') + '-' + String(n).padStart(4, '0'); }
function lastDry(){ const d = startOfDay(new Date()); for (let i = 0; i < 7 && ![2, 5].includes(d.getDay()); i++) d.setDate(d.getDate() - 1); return d; }
function fresh(){
  const now = Date.now();
  const a = now - 3 * DAY - 4 * 3600000, b = now - 5 * 3600000;
  const dry = lastDry(), rem = new Date(dry); rem.setDate(rem.getDate() - 2); rem.setHours(18, 0, 0, 0);
  return {
    lang:null, mode:'light', size:0, readAloud:true, logged:false,
    user:{name:'', phone:'', address:'No. 24, 3rd Cross, Ideal Homes Township, RR Nagar, Bengaluru 560098', street:'3rd Cross'},
    complaints:[
      {id:idFor(b, 431), cat:'staff', placeKey:'m_c2', place:'', details:'', proof:null, filedAt:b, fixed:1, notified:1},
      {id:idFor(a, 387), cat:'dumping', placeKey:'m_c4', place:'', details:'', proof:'photo', filedAt:a, fixed:3, notified:3}
    ],
    notifs:[
      {tk:'nt_status_t', bk:'nt_status_b', v:{id:idFor(b, 431), status:'@st_assigned'}, at:b + 3600000, kind:'app', icon:'flag', read:true},
      {tk:'nt_status_t', bk:'nt_status_b', v:{id:idFor(a, 387), status:'@st_resolved'}, at:a + 7 * 3600000, kind:'app', icon:'check', read:true},
      {tk:'nt_2days_t', bk:'nt_2days_b', v:{day:'@d:' + dry.getTime()}, at:rem.getTime(), kind:'app', icon:'clock', read:true}
    ],
    sales:[{at:now - 12 * DAY, kg:9, amt:118, paid:true}],
    missed:{count:0, mine:false, alertedAt:0},
    prefs:{two:true, start:true, five:true, via:'app'},
    seq:452
  };
}
let st = fresh();
try { const raw = localStorage.getItem(KEY); if (raw) st = Object.assign(fresh(), JSON.parse(raw)); } catch (e) {}
function save(){ try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {} }

const freshRF = () => ({cat:null, file:null, url:'', video:false, ai:null, placeMode:'home', place:'', who:'unknown', whoId:'', details:'', confirm:false, errs:{}, sentId:null});
const freshBK = () => ({type:null, aiType:null, kg:0, veh:'auto', aiVeh:null, when:'now', addr:st.user.address, phase:'form', t1:0, otp:'', price:0, file:null, url:'', ai:null, est:null});
const freshSell = () => ({q:{news:0, card:0, pet:0, hard:0, alu:0, books:0}, slot:0, done:null});
const U = {tab:'home', stack:[], repTab:'new', rf:freshRF(), bk:freshBK(), sell:freshSell(),
  chat:[], chatDraft:'', chatBusy:false, cb:{text:'', phase:'form', result:null, err:''},
  login:{step:'phone', phone:'', otp:'', err:''}, mapFilter:'all', spotAI:{}, sheet:null, call:null,
  route:{run:false, done:false, t0:0, n5:false}, speaking:false, lastView:''};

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
const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
const fPhone = p => (p && p.length === 10) ? p.slice(0, 5) + ' ' + p.slice(5) : (p || '');
function fSim(mins){ const d = new Date(); d.setHours(0, Math.round(mins), 0, 0); return fTime(d.getTime()); }
function firstName(){ return ((st.user.name || '').trim().split(/\s+/)[0]) || tt('demo_name'); }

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
  dots:'<circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/>'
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

/* ---------- sample data ---------- */
const CATS = [{k:'dumping', icon:'dump'}, {k:'person', icon:'eye'}, {k:'staff', icon:'staff'}, {k:'missed', icon:'truck'}, {k:'other', icon:'dots'}];
const CICON = {dumping:'dump', person:'eye', staff:'staff', missed:'truck', other:'dots'};
const WHO = {person:['unknown', 'house', 'vehicle'], staff:['collector', 'sweeper', 'official']};
const BTYPES = [['dry', 'box'], ['wet', 'drop'], ['garden', 'leaf'], ['bulky', 'sofa']];
const SIZE_EST = {s:{kg:3, min:1, max:5}, m:{kg:8, min:6, max:12}, l:{kg:25, min:15, max:50}};
const RC = [{k:'news', rate:14}, {k:'card', rate:8}, {k:'pet', rate:12}, {k:'hard', rate:9}, {k:'alu', rate:90}, {k:'books', rate:10}];
const VEH = 'KA 02 HF 2290', DRIVER = 'Ravi K.';
const SCREEN_KEY = {report:'svc_report', track:'tab_track', map:'svc_map', book:'svc_book', kasa:'tab_kasa', sell:'svc_sell', callback:'request_call', settings:'settings'};
const CBMAP = {'missed pickup':'missed', 'illegal dumping':'dumping', 'staff behaviour':'staff', 'billing or payment':'billing', 'app problem':'app', 'other':'other'};
const CBKEY = {missed:'cat_missed', dumping:'cat_dumping', staff:'cat_staff', billing:'cbc_billing', app:'cbc_app', other:'cat_other'};
const SPOTS = [
  {id:'g1', k:'g', x:300, y:100,
    name:{en:'Dry Waste Collection Centre', hi:'सूखा कचरा संग्रह केंद्र', kn:'ಒಣ ಕಸ ಸಂಗ್ರಹ ಕೇಂದ್ರ'},
    note:{en:'Give clean, dry paper, cardboard, plastic, metal and glass here.', hi:'साफ़ और सूखा कागज़, गत्ता, प्लास्टिक, धातु और काँच यहाँ दें।', kn:'ಸ್ವಚ್ಛ ಮತ್ತು ಒಣ ಪೇಪರ್, ರಟ್ಟು, ಪ್ಲಾಸ್ಟಿಕ್, ಲೋಹ ಮತ್ತು ಗಾಜನ್ನು ಇಲ್ಲಿ ಕೊಡಿ.'},
    hours:{en:'8 AM to 5 PM, Monday to Saturday', hi:'सुबह 8 से शाम 5, सोमवार से शनिवार', kn:'ಬೆಳಿಗ್ಗೆ 8 ರಿಂದ ಸಂಜೆ 5, ಸೋಮವಾರದಿಂದ ಶನಿವಾರ'},
    accepts:{en:'Dry waste and recyclables', hi:'सूखा कचरा और रीसायकल सामान', kn:'ಒಣ ಕಸ ಮತ್ತು ಮರುಬಳಕೆ ವಸ್ತುಗಳು'}},
  {id:'g2', k:'g', x:238, y:86,
    name:{en:'Ward office (complaints desk)', hi:'वार्ड कार्यालय (शिकायत डेस्क)', kn:'ವಾರ್ಡ್ ಕಚೇರಿ (ದೂರು ಕೌಂಟರ್)'},
    note:{en:'The corporation office for your ward. Bring problems the app could not solve.', hi:'आपके वार्ड का निगम कार्यालय। ऐप में हल न हुई समस्याएँ यहाँ लाएँ।', kn:'ನಿಮ್ಮ ವಾರ್ಡ್‌ನ ಪಾಲಿಕೆ ಕಚೇರಿ. ಆ್ಯಪ್‌ನಲ್ಲಿ ಪರಿಹಾರವಾಗದ ಸಮಸ್ಯೆಗಳನ್ನು ಇಲ್ಲಿಗೆ ತನ್ನಿ.'},
    hours:{en:'10 AM to 5:30 PM, Monday to Saturday', hi:'सुबह 10 से शाम 5:30, सोमवार से शनिवार', kn:'ಬೆಳಿಗ್ಗೆ 10 ರಿಂದ ಸಂಜೆ 5:30, ಸೋಮವಾರದಿಂದ ಶನಿವಾರ'},
    accepts:{en:'Complaints, bulk-waste registration', hi:'शिकायतें, बल्क कचरा पंजीकरण', kn:'ದೂರುಗಳು, ಬೃಹತ್ ಕಸ ನೋಂದಣಿ'}},
  {id:'g3', k:'g', x:300, y:444,
    name:{en:'Bulky and e-waste drop point', hi:'भारी सामान और ई-कचरा केंद्र', kn:'ದೊಡ್ಡ ವಸ್ತು ಮತ್ತು ಇ-ತ್ಯಾಜ್ಯ ಕೇಂದ್ರ'},
    note:{en:'Old furniture, mattresses and electronics. Or book a pickup from home.', hi:'पुराना फ़र्नीचर, गद्दे और इलेक्ट्रॉनिक सामान। या घर से पिकअप बुक करें।', kn:'ಹಳೆಯ ಪೀಠೋಪಕರಣ, ಹಾಸಿಗೆ ಮತ್ತು ಎಲೆಕ್ಟ್ರಾನಿಕ್ ವಸ್ತುಗಳು. ಅಥವಾ ಮನೆಯಿಂದಲೇ ಪಿಕಪ್ ಬುಕ್ ಮಾಡಿ.'},
    hours:{en:'Saturdays, 9 AM to 1 PM', hi:'हर शनिवार, सुबह 9 से दोपहर 1', kn:'ಪ್ರತಿ ಶನಿವಾರ, ಬೆಳಿಗ್ಗೆ 9 ರಿಂದ ಮಧ್ಯಾಹ್ನ 1'},
    accepts:{en:'Furniture, mattresses, e-waste', hi:'फ़र्नीचर, गद्दे, ई-कचरा', kn:'ಪೀಠೋಪಕರಣ, ಹಾಸಿಗೆ, ಇ-ತ್ಯಾಜ್ಯ'}},
  {id:'r1', k:'r', x:150, y:312, r7:[0, 0, 1, 0, 0, 0, 0],
    name:{en:'Empty plot, 4th Cross', hi:'खाली प्लॉट, चौथा क्रॉस', kn:'ಖಾಲಿ ನಿವೇಶನ, 4ನೇ ಕ್ರಾಸ್'},
    note:{en:'Cleaned 3 days ago. Checked every day for 7 days.', hi:'3 दिन पहले साफ़ किया गया। 7 दिन तक रोज़ जाँच होगी।', kn:'3 ದಿನಗಳ ಹಿಂದೆ ಸ್ವಚ್ಛಗೊಳಿಸಲಾಗಿದೆ. 7 ದಿನ ಪ್ರತಿದಿನ ಪರಿಶೀಲನೆ.'},
    rep:['Early morning: two sacks of cement and brick debris'], facts:'A house is being built on 4th Cross. The builder has not booked any debris pickup.'},
  {id:'r2', k:'r', x:172, y:50, r7:[1, 0, 1, 0, 1, 0, 0],
    name:{en:'Footpath near RR Nagar Arch', hi:'आरआर नगर आर्च के पास फुटपाथ', kn:'ಆರ್‌ಆರ್ ನಗರ ಕಮಾನು ಬಳಿಯ ಪಾದಚಾರಿ ಮಾರ್ಗ'},
    note:{en:'Cleaned and painted last week. Do not dump here.', hi:'पिछले हफ़्ते साफ़ करके रंगा गया। यहाँ कचरा न फेंकें।', kn:'ಕಳೆದ ವಾರ ಸ್ವಚ್ಛಗೊಳಿಸಿ ಬಣ್ಣ ಹಚ್ಚಲಾಗಿದೆ. ಇಲ್ಲಿ ಕಸ ಎಸೆಯಬೇಡಿ.'},
    rep:['7 PM: tender coconut shells', '8 PM: coconut shells and plastic cups', '7:30 PM: coconut shells'], facts:'A tender coconut seller works near the arch every evening. There is no bin near the stall.'},
  {id:'r3', k:'r', x:70, y:178, r7:[0, 1, 0, 1, 0, 1, 1],
    name:{en:'Storm-water drain, 1st Main', hi:'बरसाती नाला, पहला मेन', kn:'ಮಳೆನೀರು ಚರಂಡಿ, 1ನೇ ಮೇನ್'},
    note:{en:'Waste here blocks the drain and floods the road when it rains.', hi:'यहाँ का कचरा नाला बंद कर देता है और बारिश में सड़क पर पानी भर जाता है।', kn:'ಇಲ್ಲಿನ ಕಸ ಚರಂಡಿಯನ್ನು ಕಟ್ಟಿಸುತ್ತದೆ, ಮಳೆ ಬಂದಾಗ ರಸ್ತೆಯಲ್ಲಿ ನೀರು ನಿಲ್ಲುತ್ತದೆ.'},
    rep:['9 AM: plastic bags of kitchen waste in the drain', '9:30 AM: bags in the drain', '10 AM: bags thrown into the drain', '9 AM: bags in the drain'], facts:'1st Main is a narrow lane. The garbage auto does not enter it, so residents must carry waste to the main road before 7:30 AM. Many of them are elderly.'},
  {id:'y1', k:'y', x:140, y:106, r7:[1, 2, 2, 3, 1, 3, 2],
    name:{en:'Corner near RR Nagar Metro', hi:'आरआर नगर मेट्रो के पास का कोना', kn:'ಆರ್‌ಆರ್ ನಗರ ಮೆಟ್ರೋ ಬಳಿಯ ಮೂಲೆ'},
    note:{en:'14 reports this week, mostly late at night. Marshal patrol 9 PM to 12 AM.', hi:'इस हफ़्ते 14 शिकायतें, ज़्यादातर देर रात। मार्शल गश्त रात 9 से 12।', kn:'ಈ ವಾರ 14 ದೂರುಗಳು, ಹೆಚ್ಚಾಗಿ ತಡರಾತ್ರಿ. ಮಾರ್ಷಲ್ ಗಸ್ತು ರಾತ್ರಿ 9 ರಿಂದ 12.'},
    rep:['11:40 PM: four household bags, mixed waste', '12:15 AM: bags dropped from a two-wheeler', '10:50 PM: food waste and paper plates', '11 PM: household bags', '11:30 PM: food waste', '12:30 AM: household bags'], facts:'Eateries near the metro close at 11 PM, but their waste is collected at 7 AM. Many rented rooms nearby; tenants leave for work before the auto comes at 7:30 AM and have nowhere to give waste.'},
  {id:'y2', k:'y', x:330, y:226, r7:[1, 1, 2, 1, 1, 2, 1],
    name:{en:'Lane behind the market, 2nd Main', hi:'बाज़ार के पीछे की गली, दूसरा मेन', kn:'ಮಾರುಕಟ್ಟೆ ಹಿಂದಿನ ಓಣಿ, 2ನೇ ಮೇನ್'},
    note:{en:'9 reports this week, mostly after the shops close.', hi:'इस हफ़्ते 9 शिकायतें, ज़्यादातर दुकानें बंद होने के बाद।', kn:'ಈ ವಾರ 9 ದೂರುಗಳು, ಹೆಚ್ಚಾಗಿ ಅಂಗಡಿಗಳು ಮುಚ್ಚಿದ ನಂತರ.'},
    rep:['9:40 PM: cardboard boxes', '10 PM: vegetable waste', '10:15 PM: cardboard and plastic wrap', '9:30 PM: vegetable waste'], facts:'Shops close at 9:30 PM but shop waste is collected only at 8 AM. There is no night pickup on 2nd Main.'}
];

/* ---------- map geometry ---------- */
function poly(pts){
  const seg = []; let tot = 0;
  for (let i = 1; i < pts.length; i++){ const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(l); tot += l; }
  return {pts, seg, tot,
    at(p){ let d = Math.max(0, Math.min(1, p)) * tot; for (let i = 0; i < seg.length; i++){ if (d <= seg[i] || i === seg.length - 1){ const f = seg[i] ? Math.min(1, d / seg[i]) : 0; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f]; } d -= seg[i]; } return pts[pts.length - 1]; },
    pAt(idx){ return sum(seg.slice(0, idx)) / tot; }};
}
const RT = poly([[70, 150], [330, 150], [330, 200], [70, 200], [70, 250], [330, 250], [330, 300], [70, 300]]);
const HOME = [160, 250];
const HOME_P = (sum(RT.seg.slice(0, 4)) + (HOME[0] - 70)) / RT.tot;
const BK = poly([[300, 100], [330, 140], [330, 150], [205, 150], [205, 250], [160, 250]]);
const SIM0 = 425, SIMN = 45, RDUR = 90000, BKDUR = 30000;

function mapSvg(o){
  o = o || {};
  const C = [150, 200, 250, 300];
  const tx = (x, y, s, cls, anc, rot) => `<text x="${x}" y="${y}" class="${cls || 'ml'}"${anc ? ` text-anchor="${anc}"` : ''}${rot ? ` transform="rotate(${rot} ${x} ${y})"` : ''}>${esc(s)}</text>`;
  let s = `<svg class="map" viewBox="0 0 360 460" role="img" aria-label="${esc(tt('map_alt'))}"><rect width="360" height="460" fill="var(--land)"/>`;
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
  if (o.amber) s += `<path d="M64 250 L336 250" stroke="var(--amber-pin)" stroke-width="8" stroke-linecap="round"/><g transform="translate(262 232)"><rect x="-48" y="-10" width="96" height="20" rx="10" fill="var(--amber-pin)"/><text y="3.5" text-anchor="middle" class="mtag">${esc(tt('m_missed'))}</text></g>`;
  s += tx(252, 44, tt('m_mysore'), 'ml strong', null, -7.5) + tx(78, 86, tt('m_metro')) + tx(222, 67, tt('m_arch')) + tx(216, 132, tt('m_ideal'), 'ml strong');
  C.forEach((y, i) => { s += tx(6, y + 3.5, tt('m_c' + (i + 1))); });
  s += tx(278, 366, tt('m_gat1'), 'ml strong', 'middle') + tx(278, 380, tt('m_gat2'), 'ml strong', 'middle') + tx(54, 438, tt('m_temple'));
  if (o.route){
    s += `<polyline points="${RT.pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="var(--brand)" stroke-width="3.5" stroke-dasharray="1 7" stroke-linecap="round"/>`;
    s += [RT.pts[0], RT.pts[2], RT.pts[6], RT.pts[7]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.5" fill="var(--surface)" stroke="var(--brand)" stroke-width="2.5"/>`).join('');
  }
  if (o.book) s += `<polyline points="${BK.pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="var(--brand)" stroke-width="3.5" stroke-dasharray="1 7" stroke-linecap="round"/>`;
  if (o.pins){
    SPOTS.filter(p => !o.filter || o.filter === 'all' || p.k === o.filter).forEach(p => {
      const col = p.k === 'g' ? 'var(--green-pin)' : p.k === 'r' ? 'var(--red-pin)' : 'var(--amber-pin)';
      const g = p.k === 'g' ? 'M-4.2 .2l2.8 2.8 5.4-5.8' : p.k === 'r' ? 'M-3.6-3.6l7.2 7.2M3.6-3.6l-7.2 7.2' : 'M0-5v5.2M0 4.2v.4';
      s += `<g class="pin" data-act="spot" data-id="${p.id}" tabindex="0" role="button" aria-label="${esc(L(p.name))}" transform="translate(${p.x} ${p.y})">${p.k === 'y' ? `<circle r="15" fill="none" stroke="${col}" stroke-width="2.5" class="pulse"/>` : ''}<circle r="20" fill="transparent"/><circle class="pc" r="11.5" fill="${col}" stroke="var(--pin-ring)" stroke-width="2.5"/><path d="${g}" stroke="#fff" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>`;
    });
  }
  s += `<g transform="translate(${HOME[0]} ${HOME[1]})"><circle r="16" fill="var(--blue)" opacity=".18"/><circle r="8" fill="var(--blue)" stroke="var(--pin-ring)" stroke-width="3"/></g>` + tx(HOME[0], HOME[1] - 19, tt('m_you'), 'ml you', 'middle');
  const veh = (attr, x, y) => `<g ${attr} transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><circle r="13" fill="var(--brand)" stroke="var(--pin-ring)" stroke-width="3"/><path d="M-7-3.5h7.5v7h-7.5zM.5-1H4l2.5 2.5v3h-6z" fill="var(--brand-ink)"/></g>`;
  if (o.route){ const r = routeInfo(); s += veh('data-veh', r.x, r.y); }
  if (o.book){ const [x, y] = BK.at(bkP()); s += veh('data-bkveh', x, y); }
  return s + '</svg>';
}

/* ---------- route, booking and complaint timing ---------- */
function routeInfo(){
  const R = U.route;
  const p = R.run ? Math.min(1, (Date.now() - R.t0) / RDUR) : (R.done ? 1 : 0);
  const [x, y] = RT.at(p);
  return {run:R.run, done:!R.run && R.done, started:R.run || R.done, p, x, y, eta:Math.max(0, (HOME_P - p) * SIMN), near:Math.abs(p - HOME_P) < 0.02};
}
const STOPS = () => [{k:'m_c1', p:0}, {k:'m_c2', p:RT.pAt(2)}, {k:'m_c3', p:HOME_P, you:true}, {k:'m_c4', p:RT.pAt(6)}, {k:'stop_end', p:1}];
function bkP(){ const b = U.bk; return b.phase === 'onway' ? Math.min(1, (Date.now() - b.t1) / BKDUR) : (b.phase === 'arrived' || b.phase === 'done') ? 1 : 0; }
const TH = [0, 8000, 20000, 40000];
function stepOf(c){ if (c.fixed != null) return c.fixed; const e = Date.now() - c.filedAt; let s = 0; TH.forEach((x, i) => { if (e >= x) s = i; }); return s; }
const stepKeys = c => c.cat === 'missed' ? ['st_submitted', 'st_alerted', 'st_auto_coming', 'st_resolved'] : ['st_submitted', 'st_assigned', 'st_progress', 'st_resolved'];
const stepTimes = c => (c.fixed != null ? [0, 3600000, 3 * 3600000, 7 * 3600000] : TH).map(x => c.filedAt + x);
const checkDays = c => Math.max(0, Math.floor((Date.now() - stepTimes(c)[3]) / DAY));
function placeName(c, en){ return c.placeKey ? (en ? (S.en[c.placeKey] || c.placeKey) : tt(c.placeKey)) : (c.place || ''); }
const priceFor = kg => kg >= 7 ? 0 : Math.round((7 - kg) * 20);

/* ---------- notifications ---------- */
function rv(v){ const o = {}; Object.keys(v || {}).forEach(k => { const x = v[k]; o[k] = (typeof x === 'string' && x.startsWith('@d:')) ? fDay(Number(x.slice(3))) : (typeof x === 'string' && x.startsWith('@')) ? tt(x.slice(1)) : x; }); return o; }
function nText(n){ const v = rv(n.v); return [tt(n.tk, v), tt(n.bk, v)]; }
function notify(tk, bk, v, kind, icon, silent){
  const n = {tk, bk, v, at:Date.now(), kind:kind || 'app', icon:icon || 'bell', read:false};
  st.notifs.unshift(n); st.notifs = st.notifs.slice(0, 30); save();
  if (!silent){ const [a, b] = nText(n); toast(a, b, n.kind, n.icon); }
  updateBadge();
}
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
  setTimeout(() => el.remove(), 4500);
}
function updateBadge(){
  const n = st.notifs.filter(x => !x.read).length;
  $$('[data-act="notifs"]').forEach(b => { let el = b.querySelector('.badge'); if (!n){ if (el) el.remove(); return; } if (!el){ el = document.createElement('span'); el.className = 'badge'; b.appendChild(el); } el.textContent = n > 9 ? '9+' : String(n); });
}
const notifyStep = (c, s) => notify('nt_status_t', 'nt_status_b', {id:c.id, status:'@' + stepKeys(c)[s]}, 'app', s === 3 ? 'check' : 'flag');
function fiveAlert(){
  const v = {street:st.user.street}, via = st.prefs.via;
  notify('nt_5_t', 'nt_5_b', v, via === 'sms' ? 'sms' : 'app', 'truck', via === 'call');
  if (via === 'call'){ U.call = {k:'nt_5_b', v, on:false}; renderOverlay(); }
}

/* ---------- AI (Claude through the artifact), read-aloud and dictation ---------- */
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
    if (el.closest('[data-noread],.sugg')) return;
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
async function shrink(file){
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(b => r(b || file), 'image/jpeg', 0.85));
  } catch (e) { return file; }
}
function photoPrompt(){
  const Ln = LNAME[st.lang] || 'English';
  return `You check photos sent as proof in KasaTrace, a waste-complaint app in Bengaluru, India.
Reply ONLY with JSON, no other text, in this shape:
{"waste_seen": true or false, "waste_types": ["up to 3 short labels in ${Ln}"], "suggested_category": "dumping" | "person" | "staff" | "missed" | "other", "severity": "low" | "medium" | "high", "summary": "one short sentence in ${Ln} about what is seen", "likely_source": "a short phrase in ${Ln} for the likely kind of source, such as nearby houses, shops or a building site"}
Categories: dumping = waste dumped in a public place; person = a person or vehicle caught in the act of dumping; staff = collection staff not doing their work; missed = bins or bags left uncollected outside homes; other = anything else.
Do not identify or describe any person.`;
}
function normAI(o){
  o = o || {}; const cats = CATS.map(c => c.k);
  return {waste_seen:o.waste_seen !== false, waste_types:Array.isArray(o.waste_types) ? o.waste_types.slice(0, 3).map(String) : [], suggested_category:cats.includes(o.suggested_category) ? o.suggested_category : 'dumping', severity:['low', 'medium', 'high'].includes(o.severity) ? o.severity : 'medium', summary:String(o.summary || ''), likely_source:String(o.likely_source || '')};
}
async function aiPhoto(file){
  if (!SAMPLE || !IMG_OK){ U.rf.ai = 'na'; render(); return; }
  U.rf.ai = 'loading'; render();
  let out;
  try { const img = await shrink(file); out = normAI(await askJSON(photoPrompt(), {images:[img]})); }
  catch (e){ out = (e && e.code === 'rate_limited') ? 'busy' : 'err'; }
  if (U.rf.file !== file) return;
  U.rf.ai = out;
  if (cur().v === 'report' && U.repTab === 'new') render();
}
function clearBkFile(){ const b = U.bk; if (b.url){ try { URL.revokeObjectURL(b.url); } catch (e) {} } b.file = null; b.url = ''; }
const TYPE_EN = {wet:'wet waste (kitchen and food waste)', dry:'dry waste (paper, plastic, cardboard, metal, glass)', garden:'garden waste', bulky:'old furniture or mattresses'};
function weighPrompt(type){
  const Ln = LNAME[st.lang] || 'English';
  return `You estimate waste for a home pickup booking in KasaTrace, a waste app in Bengaluru, India. The citizen does not know the weight, so estimate it from the photo.
The citizen says this is ${TYPE_EN[type] || 'mixed waste'}. Use that to judge how heavy it is: wet waste is much heavier than dry waste of the same size.
Reply ONLY with JSON, no other text:
{"waste_seen": true or false, "items": ["up to 5 short labels in ${Ln}, with a count where useful, such as 3 kitchen waste bags"], "seen_type": "dry" | "wet" | "garden" | "bulky" (what the photo mostly shows), "est_kg": best estimate of the total weight in kg as a number, "min_kg": number, "max_kg": number, "vehicle": "auto" | "truck", "note": "one short sentence in ${Ln} on how you estimated it"}
Rough weights to guide you: a full bag of wet kitchen waste 3 to 5 kg; a full bag of dry waste such as plastic and packaging 1 to 2 kg; a bundle of newspapers 5 to 8 kg; an empty cardboard box 0.5 to 1 kg; a sack of garden waste 5 to 10 kg; a plastic chair 3 kg; a wooden chair 7 to 10 kg; a mattress 15 to 25 kg; a sofa 30 to 60 kg.
Types: dry = paper, cardboard, plastic, metal, glass; wet = kitchen and food waste; garden = leaves, branches, grass; bulky = furniture, mattresses and other large items. Choose "truck" for furniture, mattresses or loads over 300 kg, otherwise "auto". Do not identify or describe any person.`;
}
function normWeigh(o){
  o = o || {};
  const num = v => { const n = Number(v); return isFinite(n) && n > 0 ? n : 0; };
  let kg = num(o.est_kg), mn = num(o.min_kg), mx = num(o.max_kg);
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
  if (!SAMPLE || !IMG_OK){ b.ai = 'na'; render(); return; }
  b.ai = 'loading'; render();
  let out;
  try { const img = await shrink(file); out = normWeigh(await askJSON(weighPrompt(b.type), {images:[img]})); }
  catch (e){ out = (e && e.code === 'rate_limited') ? 'busy' : 'err'; }
  if (U.bk !== b || b.file !== file) return;
  if (typeof out === 'string') b.ai = out;
  else if (!out.waste_seen) b.ai = 'nowaste';
  else { b.ai = 'done'; b.est = {kg:out.kg, min:out.min, max:out.max, items:out.items, note:out.note, src:'ai'}; b.kg = out.kg; b.aiType = out.seen; b.veh = (b.type === 'bulky' || out.veh === 'truck') ? 'truck' : 'auto'; b.aiVeh = b.veh; }
  if (cur().v === 'book') render();
}
async function spotAI(id){
  const s = SPOTS.find(x => x.id === id); if (!s) return;
  if (!SAMPLE){ U.spotAI[id] = {err:'na'}; refreshSpotAI(id); return; }
  U.spotAI[id] = {loading:true}; refreshSpotAI(id);
  const Ln = LNAME[st.lang] || 'English';
  const prompt = `You analyse citizen reports about one garbage spot in Ideal Homes Township, RR Nagar, Bengaluru, for the KasaTrace app. The goal is to find why the spot keeps coming back (the cause, not the culprit) and the practical fix. Do not blame or identify individuals.
Spot: ${s.name.en} (${s.k === 'r' ? 'cleaned spot, no dumping allowed' : 'watched spot with many complaints'})
Reports in the last 7 days: ${JSON.stringify(s.rep)}
Known local facts: ${s.facts}
Reply ONLY with JSON, written in ${Ln}: {"pattern":"when and what is dumped, one sentence","cause":"the most likely reason, one sentence","fix":"the practical fix and which service should do it, one sentence","confidence":"low" | "medium" | "high"}`;
  try {
    const out = await askJSON(prompt);
    U.spotAI[id] = {pattern:String(out.pattern || ''), cause:String(out.cause || ''), fix:String(out.fix || ''), confidence:['low', 'medium', 'high'].includes(out.confidence) ? out.confidence : 'medium'};
  } catch (e){ U.spotAI[id] = {err:(e && e.code === 'rate_limited') ? 'busy' : 'err'}; }
  refreshSpotAI(id);
}
function refreshSpotAI(id){ const box = $('#spot-ai'); if (box && U.sheet && U.sheet.id === id){ const s = SPOTS.find(x => x.id === id); box.innerHTML = spotAIBox(s); } }
function cbPrompt(text){
  const Ln = LNAME[st.lang] || 'English';
  return `A citizen using KasaTrace, a waste-management app in RR Nagar, Bengaluru, asked for a call back from the KasaTrace team. Read their message and reply ONLY with JSON:
{"category": "missed pickup" | "illegal dumping" | "staff behaviour" | "billing or payment" | "app problem" | "other", "urgency": "low" | "medium" | "high", "department": "the team that should handle it, in ${Ln} (for example ward health inspector, collection contractor, KasaTrace support)", "summary": "one or two short sentences in ${Ln}", "advice": "one short sentence in ${Ln} with something the citizen can do now"}
The citizen's street: ${st.user.street}.
Message: """${text.slice(0, 1500)}"""`;
}
async function cbSend(){
  const C = U.cb, text = C.text.trim();
  if (text.length < 5){ C.err = tt('cb_short'); render(); return; }
  C.err = ''; C.phase = 'loading'; render();
  let r = null;
  if (SAMPLE){ try { r = await askJSON(cbPrompt(text)); } catch (e) { r = null; } }
  const id = 'KT-CB-' + String(++st.seq).padStart(4, '0');
  C.result = r ? {id, cat:CBMAP[String(r.category || '').toLowerCase()] || 'other', urgency:['low', 'medium', 'high'].includes(r.urgency) ? r.urgency : 'medium', dept:String(r.department || ''), summary:String(r.summary || ''), advice:String(r.advice || ''), ai:true}
    : {id, cat:'other', urgency:'medium', dept:'', summary:text, advice:'', ai:false};
  C.phase = 'done'; save(); render();
  notify('nt_cb_t', 'nt_cb_b', {id, phone:fPhone(st.user.phone)}, 'app', 'phone');
}

/* ---------- chatbot ---------- */
function appData(){
  const r = routeInfo(), base = startOfDay(new Date()), week = [];
  for (let i = 0; i < 7; i++){ const d = new Date(base); d.setDate(d.getDate() + i); week.push(fmtEN(d) + ': ' + ([2, 5].includes(d.getDay()) ? 'dry and wet waste' : 'wet waste')); }
  return {
    today:fmtEN(new Date()),
    user:{name:st.user.name, street:st.user.street, address:st.user.address},
    daily_pickup:{usual_time:'7:30 to 7:50 AM', vehicle:VEH, driver:DRIVER, dry_waste_days:'Tuesday and Friday', reminders:'sent 2 days before each dry-waste day', this_week:week,
      live_status:r.run ? (r.p < HOME_P ? 'the auto is running, about ' + Math.ceil(r.eta) + ' minutes from the user\'s street' : 'the auto has passed the user\'s street') : (r.done ? 'today\'s route is finished' : 'not started yet today')},
    notification_settings:st.prefs,
    missed_pickup:{reports_from_street_today:st.missed.count, contractor_alerted:!!st.missed.alertedAt, rule:'3 reports from one street alert the contractor at once; if not fixed in 24 hours it goes to the ward officer'},
    complaints:st.complaints.slice(0, 6).map(c => ({id:c.id, problem:S.en['cat_' + c.cat], place:placeName(c, true), status:S.en[stepKeys(c)[stepOf(c)]]})),
    book_pickup:{how:'The citizen first chooses wet or dry waste (or garden waste, or old furniture and mattresses), then takes a photo of the waste. AI identifies the items, estimates the weight and suggests the vehicle, so nobody needs to weigh anything. Without a photo they can pick a size (small, medium or large). The driver weighs it at pickup and the final price follows the real weight.', price_rule:'Under 7 kg: Rs 20 for each kg short of 7 (5 kg costs Rs 40, 1 kg costs Rs 120). 7 kg or more: free.', vehicles:'auto tipper up to 300 kg; mini truck up to 1,000 kg for furniture', waste_types:'dry, wet, garden, old furniture and mattresses'},
    sell_recyclables:{flow:'the citizen gives, the corporation collects, weighs and pays by UPI, then sells to recycling companies', sample_rates_rs_per_kg:Object.fromEntries(RC.map(x => [S.en['rc_' + x.k], x.rate]))},
    map_places:SPOTS.map(x => ({name:x.name.en, type:x.k === 'g' ? 'give waste here' : x.k === 'r' ? 'no dumping' : 'watched, many complaints', note:x.note.en, hours:x.hours ? x.hours.en : undefined})),
    report_types:'garbage dumped in public; someone dumping (a house, shop, vehicle or unknown person, with photo or video proof seen only by officials); staff not doing their work; garbage auto did not come; something else',
    rules:'Never dump on roads, footpaths, empty plots, lakes or drains. Repeat dumpers can be fined Rs 5,000 to 10,000.',
    app_help:'Bottom tabs: Home, Report, Map, Daily Kasa, Help. Settings (gear icon): language English, Hindi or Kannada; text size; dark mode; read-aloud buttons. The A+ button makes text bigger. The speaker button reads the screen aloud. The microphone button lets you speak instead of typing.'
  };
}
function sysPrompt(){
  return `You are KasaMitra, the friendly helper inside KasaTrace, a waste-management app that connects Bengaluru citizens with the city corporation, waste collectors and recyclers. This demo covers Ideal Homes Township in RR Nagar, Bengaluru.
Reply in ${LNAME[st.lang] || 'English'} unless the user's latest message is clearly in another language; then reply in that language.
Users are 18 to 75 years old and many are elderly: use short sentences and simple everyday words, be warm and respectful, and keep replies under 80 words. For how-to questions give at most 4 numbered steps.
Use only APP DATA for facts about this user, schedules, prices, places and complaints. If something is not in APP DATA, say you are not sure and suggest a call back from the KasaTrace team. Never invent phone numbers. For danger such as fire, injury or medical waste, tell them to call 112.
If the user wants to do something in the app, end your reply with exactly one tag on its own line, chosen from: [[open:report]] [[open:track]] [[open:map]] [[open:book]] [[open:kasa]] [[open:sell]] [[open:callback]] [[open:settings]]
Write plain text only: no markdown, no asterisks, no headings.
APP DATA: ${JSON.stringify(appData())}`;
}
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
  if (has('report', 'complain', 'dump', 'शिकायत', 'फेंक', 'ದೂರು', 'ಎಸೆ')) return ['fb_report', 'report'];
  if (has('when', 'time', 'auto', 'schedule', 'come', 'कब', 'गाड़ी', 'गाडी', 'समय', 'ಯಾವಾಗ', 'ವಾಹನ', 'ಸಮಯ', 'ಬರು')) return ['fb_sched', 'kasa'];
  return ['fb_generic', 'callback'];
}
async function chatSend(text){
  text = String(text || '').trim(); if (!text || U.chatBusy) return;
  if (dictOn && DICT){ const p = DICT.stop(); if (p && p.catch) p.catch(() => {}); }
  U.chat.push({role:'user', text}); U.chatDraft = '';
  const bot = {role:'assistant', text:'', live:true}; U.chat.push(bot); U.chatBusy = true;
  if (cur().v !== 'help'){ U.tab = 'help'; U.stack = []; render(); } else renderChat();
  if (!SAMPLE){
    await wait(600);
    const [k, open] = offline(text); bot.text = tt(k); bot.open = open;
  } else {
    try {
      const res = await SAMPLE(buildMsgs(), {cache:false, onText:({text:x}) => { bot.text = x; updateLive(bot); }});
      bot.text = (res && res.text) || bot.text;
    } catch (e){
      const code = e && e.code;
      if (code === 'not_granted'){ SAMPLE = null; const [k, open] = offline(text); bot.text = tt(k); bot.open = open; }
      else if (code === 'rate_limited') bot.text = tt('busy');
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
function renderChat(){
  const box = $('#msgs'); if (!box) return;
  box.innerHTML = helloHtml() + U.chat.map(msgHtml).join('') + (U.chat.length ? '' : sugg());
  box.scrollTop = box.scrollHeight;
  const sb = $('.composer .send'); if (sb) sb.disabled = U.chatBusy;
  const ta = $('#chat-in'); if (ta && ta.value !== U.chatDraft){ ta.value = U.chatDraft; autosize(ta); }
}
function updateLive(m){ const el = $('#m-live .mtx'); if (!el) return; el.textContent = cleanAI(m.text) || tt('thinking'); const box = $('#msgs'); if (box) box.scrollTop = box.scrollHeight; }
const autosize = el => { el.style.height = 'auto'; el.style.height = Math.min(130, el.scrollHeight) + 'px'; };

/* ---------- views ---------- */
const cur = () => U.stack.length ? U.stack[U.stack.length - 1] : {v:U.tab};
function brandRow(globe){ return `<div class="brandrow">${logo(42)}<span>KasaTrace</span><span class="sp"></span><button class="ibtn aa" data-act="size" aria-label="${esc(tt('text_size'))}">A<sup>+</sup></button>${globe ? `<button class="ibtn" data-act="lang-reset" aria-label="${esc(tt('language'))}">${ic('globe')}</button>` : ''}</div>`; }
function vLang(){
  return `<div class="welcome" id="screen">${brandRow(false)}${artSvg()}
<h2 class="t">Choose your language<span class="alt">भाषा चुनें · ಭಾಷೆ ಆಯ್ಕೆಮಾಡಿ</span></h2>
<div class="langs">${['en', 'hi', 'kn'].map(l => `<button class="lang" data-act="lang" data-v="${l}" lang="${l}">${NATIVE[l]}<small>${ENGN[l]}</small></button>`).join('')}</div>
<p class="note">You can change this anytime in Settings.</p></div>`;
}
function vLogin(){
  const G = U.login; let b;
  if (G.step === 'phone') b = `<h2 class="t">${t('login_title')}</h2><p class="sub">${t('login_lead')}</p>
<div><label class="lbl" for="ph">${t('phone_label')}</label><div class="phone-in"><span>+91</span><input id="ph" class="field" inputmode="numeric" autocomplete="tel-national" maxlength="10" data-bind="login.phone" value="${esc(G.phone)}" placeholder="98450 12345"></div>${G.err ? `<p class="err">${esc(G.err)}</p>` : ''}</div>
<button class="btn" data-act="login-send">${t('send_otp')}${ic('right')}</button>`;
  else if (G.step === 'otp') b = `<h2 class="t">${t('otp_title')}</h2><p class="sub">${t('otp_sent', {phone:fPhone(G.phone)})}</p>
<input id="otp" class="field otp" inputmode="numeric" autocomplete="one-time-code" maxlength="4" data-bind="login.otp" value="${esc(G.otp)}" aria-label="${esc(tt('otp_title'))}">
<p class="hint">${t('demo_code')}<button class="linkbtn" data-act="login-demo-code">${t('fill_code')}</button></p>${G.err ? `<p class="err">${esc(G.err)}</p>` : ''}
<button class="btn" data-act="login-verify">${t('verify')}</button><button class="btn ghost" data-act="login-back">${t('change_number')}</button>`;
  else b = `<h2 class="t">${t('profile_title')}</h2>
<div><label class="lbl" for="pn">${t('name_label')}</label><input id="pn" class="field" data-bind="st.user.name" value="${esc(st.user.name)}" autocomplete="name"></div>
<div><label class="lbl" for="pa">${t('address_label')}</label><textarea id="pa" class="field" rows="3" data-bind="st.user.address">${esc(st.user.address)}</textarea></div>
<div><label class="lbl" for="ps">${t('street_label')}</label><input id="ps" class="field" data-bind="st.user.street" value="${esc(st.user.street)}"></div>
<button class="btn" data-act="login-save">${t('continue')}${ic('right')}</button>`;
  return `<div class="welcome" id="screen">${brandRow(true)}${b}<p class="note">${t('login_note')}</p></div>`;
}
function topbar(c){
  const sub = U.stack.length > 0;
  const titles = {home:'KasaTrace', report:tt('svc_report'), map:tt('map_title'), kasa:tt('tab_kasa'), help:tt('chat_title'), book:tt('svc_book'), sell:tt('svc_sell'), settings:tt('settings'), callback:tt('cb_title'), complaint:c.id || ''};
  return `<header class="topbar">${sub ? `<button class="ibtn" data-act="back" aria-label="${esc(tt('back'))}">${ic('left')}</button>` : `<span class="tb-logo">${logo(32)}</span>`}<h1>${esc(titles[c.v] || 'KasaTrace')}</h1>
<button class="ibtn aa" data-act="size" aria-label="${esc(tt('text_size'))}" title="${esc(tt('text_size'))}">A<sup>+</sup></button>
${canSpeak() ? `<button class="ibtn ${U.speaking ? 'on' : ''}" id="readbtn" data-act="read" aria-label="${esc(tt(U.speaking ? 'stop_reading' : 'read_screen'))}" title="${esc(tt('read_screen'))}">${ic(U.speaking ? 'stop' : 'speaker')}</button>` : ''}
<button class="ibtn" data-act="notifs" aria-label="${esc(tt('notifications'))}" title="${esc(tt('notifications'))}">${ic('bell')}</button>
${sub ? '' : `<button class="ibtn" data-act="open" data-v="settings" aria-label="${esc(tt('settings'))}" title="${esc(tt('settings'))}">${ic('gear')}</button>`}</header>`;
}
function tabbar(){
  const T = [['home', 'home', 'tab_home'], ['report', 'flag', 'tab_report'], ['map', 'map', 'tab_map'], ['kasa', 'clock', 'tab_kasa'], ['help', 'chat', 'tab_help']];
  return `<nav class="tabbar" aria-label="Main">${T.map(([v, i, k]) => `<button class="tab ${U.tab === v ? 'on' : ''}" data-act="tab" data-v="${v}"${U.tab === v ? ' aria-current="page"' : ''}><span class="tab-ic">${ic(i)}</span><span>${t(k)}</span></button>`).join('')}</nav>`;
}
const tile = (v, i, k, d, cls) => `<button class="tile ${cls || ''}" data-act="open" data-v="${v}"><span class="ti">${ic(i)}</span><b>${t(k)}</b><small>${t(d)}</small></button>`;
function heroBig(r){ if (r.run && r.near) return tt('here_now'); if (r.run && r.p < HOME_P) return tt('in_min', {n:Math.max(1, Math.ceil(r.eta))}); return tt('usual_slot'); }
function heroSub(r){ if (r.run) return r.p <= HOME_P + 0.02 ? tt('route_live', {time:fSim(SIM0)}) : tt('passed'); if (r.done) return tt('route_done'); return tt('not_started'); }
function vHome(){
  const r = routeInfo();
  return `<section class="hello"><h2 class="t">${t('greet', {name:firstName()})}</h2><p class="sub">${ic('pin')}${esc(st.user.street)}, ${t('area_short')}</p></section>
<section class="hero"><span class="pill">${r.run ? '<i class="livedot"></i>' + t('live') : t('next_pickup')}</span><p class="hero-k">${t('today_wet')}</p><p class="big" id="hero-big">${esc(heroBig(r))}</p><p class="hero-s" id="hero-s">${esc(heroSub(r))}</p><button class="btn" data-act="tab" data-v="kasa">${ic('truck')}${t('track_live')}</button>${heroArt()}</section>
${missedCard(true)}
<section><h3 class="sec">${t('services')}</h3><div class="tiles mt">${tile('report', 'flag', 'svc_report', 'svc_report_d')}${tile('map', 'map', 'svc_map', 'svc_map_d')}${tile('book', 'truck', 'svc_book', 'svc_book_d')}${tile('kasa', 'clock', 'tab_kasa', 'svc_kasa_d')}${tile('sell', 'recycle', 'svc_sell', 'svc_sell_d')}${tile('help', 'chat', 'ask_mitra', 'ask_mitra_d', 'ai')}</div></section>
<section><div class="sec-row"><h3 class="sec">${t('my_complaints')}</h3><button class="linkbtn" data-act="open" data-v="track">${t('see_all')}</button></div><div class="col mt">${st.complaints.slice(0, 2).map(cRow).join('') || `<p class="sub">${t('no_complaints')}</p>`}</div></section>
<p class="note">${t('sample_note')}</p>`;
}
function missedCard(home){
  const m = st.missed;
  if (m.alertedAt) return `<section class="card amberc"><div class="row">${ic('alert')}<div class="grow"><b>${t('st_alerted')}</b><p class="sub">${t('missed_alerted', {time:fTime(m.alertedAt)})}</p></div></div>${home ? `<button class="linkbtn" data-act="tab" data-v="map">${t('see_on_map')}</button>` : ''}</section>`;
  if (!m.mine) return `<section class="card missed"><div class="row">${ic('truck')}<div class="grow"><b>${t('auto_missed_q')}</b><p class="sub">${t('missed_explain')}</p></div></div><button class="btn amber" data-act="missed">${t('missed_report')}</button></section>`;
  return `<section class="card missed"><b>${t('missed_you')}</b><div class="meter" role="progressbar" aria-valuemin="0" aria-valuemax="3" aria-valuenow="${m.count}"><span style="width:${Math.min(100, m.count / 3 * 100)}%"></span></div><p class="sub">${t('missed_count', {n:m.count, street:st.user.street})}</p><button class="btn soft sm" data-act="missed-add">${ic('plus')}${t('missed_add')}</button></section>`;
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
  return `<section><p class="lbl">1 · ${t('step_what')}</p><div class="col">${CATS.map(c => `<button class="opt ${R.cat === c.k ? 'on' : ''}" data-act="rf-cat" data-v="${c.k}" aria-pressed="${R.cat === c.k}"><span class="oi">${ic(c.icon)}</span><span><b>${t('cat_' + c.k)}</b><small>${t('cat_' + c.k + '_d')}</small></span></button>`).join('')}</div>${E.cat ? `<p class="err">${t('pick_category')}</p>` : ''}</section>
<section><p class="lbl">2 · ${t('add_proof')}${R.cat === 'person' ? ' <span class="req">*</span>' : ''}</p>${proof}<p class="privacy">${ic('shield')}<span>${t('proof_private')}</span></p>${E.proof ? `<p class="err">${t('proof_needed')}</p>` : ''}</section>
<section><p class="lbl">3 · ${t('where_label')}</p><div class="seg">${['home', 'other'].map(v => `<button class="${R.placeMode === v ? 'on' : ''}" data-act="rf-place" data-v="${v}" aria-pressed="${R.placeMode === v}">${t('loc_' + v)}</button>`).join('')}</div>${R.placeMode === 'home' ? `<p class="addr">${ic('pin')}<span>${esc(st.user.address)}</span></p>` : `<input class="field mt" data-bind="rf.place" value="${esc(R.place)}" placeholder="${esc(tt('landmark_ph'))}" aria-label="${esc(tt('landmark_ph'))}">`}${E.place ? `<p class="err">${t('place_needed')}</p>` : ''}</section>
${whoSection(R)}
<section><label class="lbl" for="rf-details">4 · ${t('details_label')}</label><div class="ta-wrap"><textarea id="rf-details" class="field" rows="4" data-bind="rf.details" placeholder="${esc(tt('details_ph'))}">${esc(R.details)}</textarea>${micBtn('rf-details')}</div></section>
<label class="check"><input type="checkbox" data-change="rf-confirm"${R.confirm ? ' checked' : ''}><span>${t('confirm_true')}</span></label>${E.confirm ? `<p class="err">${t('confirm_needed')}</p>` : ''}
<button class="btn" data-act="rf-submit">${ic('send')}${t('submit_report')}</button>
${cbCard()}`;
}
function vTracker(){ return `<p class="note">${t('demo_speed')}</p><div class="col">${st.complaints.map(cRow).join('') || `<p class="sub">${t('no_complaints')}</p>`}</div>${cbCard()}`; }
function vComplaint(id){
  const c = st.complaints.find(x => x.id === id);
  if (!c) return `<p class="sub">${t('no_complaints')}</p>`;
  const s = stepOf(c), ks = stepKeys(c), ts = stepTimes(c), cd = checkDays(c);
  return `<section class="card"><div class="sec-row"><span class="st s${s}">${t(ks[s])}</span><span class="note">${esc(c.id)}</span></div><h2 class="t">${t('cat_' + c.cat)}</h2><p class="addr">${ic('pin')}<span>${esc(placeName(c))}</span></p>${c.details ? `<p>${esc(c.details)}</p>` : ''}${c.whoId ? `<p class="sub">${t('who_label_short')}: ${esc(c.whoId)}</p>` : ''}${c.proof ? `<p class="sub">${ic('camera')} ${t(c.proof === 'video' ? 'video_attached' : 'photo_attached')} · ${t('officials_only')}</p>` : ''}${c.ai && c.ai.summary ? `<div class="ai"><h4>${ic('spark')}${t('ai_check_title')}</h4><p>${esc(c.ai.summary)}</p></div>` : ''}<p class="note">${t('filed_on')}: ${esc(fWhen(c.filedAt))}</p></section>
<section class="card"><h3 class="sec">${t('progress_title')}</h3><ol class="tl">${ks.map((k, i) => `<li class="${i < s || (i === 3 && s === 3) ? 'done' : i === s ? 'now' : ''}"><b>${t(k)}</b><small>${i <= s ? esc(fWhen(ts[i])) : t('waiting')}</small>${i === 1 && s >= 1 ? `<small>${t(c.cat === 'missed' ? 'contractor_line' : 'officer_line')}</small>` : ''}</li>`).join('')}${s === 3 ? `<li class="${cd >= 7 ? 'done' : 'now'}"><b>${t('st_check')}</b><small>${t('check_line', {n:Math.min(7, cd)})}</small></li>` : ''}</ol>${c.live && s < 3 ? `<p class="note">${t('demo_speed')}</p>` : ''}</section>`;
}
function spotLine(s){ return s.k === 'g' ? L(s.hours) : tt('reports_7d', {n:sum(s.r7)}); }
function vMap(){
  const F = U.mapFilter, fl = [['all', 'filter_all'], ['g', 'legend_green'], ['r', 'legend_red'], ['y', 'legend_yellow']];
  return `<div class="chips filt">${fl.map(([k, key]) => `<button class="chip ${F === k ? 'on' : ''}" data-act="filter" data-v="${k}" aria-pressed="${F === k}">${k === 'all' ? '' : `<span class="dot ${k}"></span>`}${t(key)}</button>`).join('')}</div>
<div class="mapbox">${mapSvg({pins:true, filter:F, amber:!!st.missed.alertedAt})}</div>
<div class="legend"><span><i class="dot g"></i>${t('legend_green')}</span><span><i class="dot r"></i>${t('legend_red')}</span><span><i class="dot y"></i>${t('legend_yellow')}</span><span><i class="dot you"></i>${t('legend_you')}</span></div>
<p class="note">${t('map_note')}</p>
<section class="card caution"><b>${ic('alert')}${t('caution_title')}</b><p class="sub">${t('caution_body')}</p></section>
<section><h3 class="sec">${t('places_title')}</h3><div class="col mt">${SPOTS.filter(s => F === 'all' || s.k === F).map(s => `<button class="place" data-act="spot" data-id="${s.id}"><span class="dot ${s.k}"></span><span class="grow"><b>${esc(L(s.name))}</b><small>${esc(spotLine(s))}</small></span>${ic('right')}</button>`).join('')}</div></section>`;
}
function bars(r7, k){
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
  const s = SPOTS.find(x => x.id === id); if (!s) return '';
  const KIND = {g:'legend_green', r:'legend_red', y:'legend_yellow'};
  let body = `<p>${esc(L(s.note))}</p>`;
  if (s.k === 'g') body += `<dl class="facts"><dt>${t('open_hours')}</dt><dd>${esc(L(s.hours))}</dd><dt>${t('accepts')}</dt><dd>${esc(L(s.accepts))}</dd></dl><button class="btn soft" data-act="open" data-v="book">${ic('truck')}${t('svc_book')}</button>`;
  else body += `<div><p class="lbl">${t('reports_7d', {n:sum(s.r7)})}</p>${bars(s.r7, s.k)}</div><div id="spot-ai">${spotAIBox(s)}</div><button class="btn" data-act="spot-ai" data-id="${s.id}">${ic('spark')}${t('analyze_ai')}</button><button class="btn ghost" data-act="spot-report" data-id="${s.id}">${ic('flag')}${t('report_here')}</button>`;
  return `<div class="grab"></div><div class="sh-head"><span class="dot lg ${s.k}"></span><div class="grow"><h3>${esc(L(s.name))}</h3><span class="kind ${s.k}">${t(KIND[s.k])}</span></div><button class="ibtn" data-act="close" aria-label="${esc(tt('close'))}">${ic('x')}</button></div>${body}`;
}
function sheetNotifs(){
  const list = st.notifs.slice().sort((a, b) => b.at - a.at).map(n => { const [a, b] = nText(n); return `<li class="nt ${n.read ? '' : 'unread'}"><span class="tic">${ic(n.kind === 'sms' ? 'chat' : (n.icon || 'bell'))}</span><div><b>${esc(a)}</b><span>${esc(b)}</span><small>${esc(fWhen(n.at))}${n.kind === 'sms' ? ' · SMS' : ''}</small></div></li>`; }).join('');
  return `<div class="grab"></div><div class="sec-row"><h3 class="sh-t">${t('notifications')}</h3><button class="ibtn" data-act="close" aria-label="${esc(tt('close'))}">${ic('x')}</button></div><ul class="ntl">${list || `<li class="sub">${t('no_notifs')}</li>`}</ul>`;
}
function kStatus(r){
  if (!r.started) return `<b>${t('route_not_started')}</b><span>${t('usual_time', {time:tt('usual_slot')})}</span>`;
  if (r.done || r.p >= 1) return `<b>${t('route_done')}</b><span>${t('route_done_d')}</span>`;
  const line = r.near ? t('at_your_street') : r.p < HOME_P ? t('eta_you', {n:Math.max(1, Math.ceil(r.eta))}) : t('passed');
  return `<b><i class="livedot"></i>${t('route_live', {time:fSim(SIM0)})}</b><span>${line}</span>`;
}
function kStops(r){
  return STOPS().map((s, i, a) => {
    const nx = a[i + 1];
    const now = r.run && r.p >= s.p && (!nx || r.p < nx.p);
    const done = r.started && !now && r.p >= s.p;
    return `<li class="${now ? 'now' : done ? 'done' : ''}${s.you ? ' you' : ''}"><b>${t(s.k)}${s.you ? ' · ' + t('your_street') : ''}</b><small>${esc(fSim(SIM0 + s.p * SIMN))}</small></li>`;
  }).join('');
}
function weekRows(){
  const base = startOfDay(new Date()); let h = '';
  for (let i = 0; i < 7; i++){
    const d = new Date(base); d.setDate(d.getDate() + i);
    const dry = [2, 5].includes(d.getDay()), rem = new Date(d); rem.setDate(rem.getDate() - 2);
    h += `<div class="wk${i === 0 ? ' today' : ''}"><div class="wk-d"><b>${esc(fDow(d))}</b><small>${esc(fDM(d))}</small></div><div class="grow"><b>${t(dry ? 'sched_dry' : 'sched_wet')}</b><small>${t('usual_slot')}</small></div>${dry ? `<span class="st s3">${ic('bell')}${i >= 2 ? t('rem_on', {date:fDM(rem)}) : t('rem_sent')}</span>` : ''}</div>`;
  }
  return h;
}
function swRow(k, on, a, v, sk){ return `<div class="sw"><div class="grow"><b>${t(k)}</b>${sk ? `<small>${t(sk)}</small>` : ''}</div><button class="tog ${on ? 'on' : ''}" role="switch" aria-checked="${on ? 'true' : 'false'}" aria-label="${esc(tt(k))}" data-act="${a}"${v ? ` data-v="${v}"` : ''}></button></div>`; }
function vKasa(){
  const r = routeInfo();
  return `<section class="card"><div class="kh"><span class="kh-ic">${ic('truck')}</span><div class="grow"><b>${t('your_route', {street:st.user.street})}</b><p class="sub">${t('vehicle_line', {veh:VEH, driver:DRIVER})}</p></div></div><div class="kstat ${r.run ? 'live' : ''}" id="k-status">${kStatus(r)}</div></section>
<div class="mapbox">${mapSvg({route:true, amber:!!st.missed.alertedAt})}</div>
${r.run ? '' : `<button class="btn" data-act="route-start">${ic('truck')}${t(r.done ? 'restart_demo' : 'start_demo')}</button>`}
<section class="card"><h3 class="sec">${t('stops_title')}</h3><ol class="tl" id="k-stops">${kStops(r)}</ol></section>
${missedCard(false)}
<section class="card"><h3 class="sec">${t('schedule')}</h3><div>${weekRows()}</div><p class="note">${t('sched_note')}</p></section>
<section class="card"><h3 class="sec">${t('notify_title')}</h3><div>${swRow('n_two_days', st.prefs.two, 'pref', 'two')}${swRow('n_start', st.prefs.start, 'pref', 'start')}${swRow('n_5min', st.prefs.five, 'pref', 'five')}</div><p class="lbl">${t('via')}</p><div class="seg">${['app', 'sms', 'call'].map(v => `<button class="${st.prefs.via === v ? 'on' : ''}" data-act="via" data-v="${v}" aria-pressed="${st.prefs.via === v}">${t('via_' + v)}</button>`).join('')}</div><button class="btn ghost" data-act="test-alert">${ic('bell')}${t('test_alert')}</button><p class="note">${t('n_sim_note')}</p></section>`;
}
function bkFacts(b){ return `<dl class="facts"><dt>${t('waste_type')}</dt><dd>${t('wt_' + b.type)} · ${t('bk_about_kg', {n:b.kg})}</dd><dt>${t('price')}</dt><dd>${b.price ? inr(b.price) : t('free')}</dd><dt>${t('pickup_from')}</dt><dd>${esc(b.addr)}</dd></dl>`; }
function vBookTrack(){
  const b = U.bk;
  if (b.phase === 'scheduled') return `<section class="card done-card"><div class="done-ic">${ic('check')}</div><h2 class="t">${t('bk_sched_t')}</h2><p>${t('bk_sched_b', {slot:tt('when_' + b.when)})}</p></section><section class="card">${bkFacts(b)}${b.price ? `<p class="note">${t('pay_note', {amt:inr(b.price)})}</p>` : ''}</section><button class="btn" data-act="bk-new">${t('book_again')}</button>`;
  const head = {finding:t('finding'), onway:t('on_way', {name:'Manjunath R.'}), arrived:t('arrived'), done:t('picked')}[b.phase];
  return `<section class="card"><div class="sec-row"><h3 class="sec">${head}</h3>${b.phase === 'finding' ? spin() : ''}</div>${b.phase === 'onway' ? `<p class="eta" id="bk-eta">${t('eta_min', {n:Math.max(1, Math.ceil((1 - bkP()) * 12))})}</p>` : ''}<div class="mapbox">${mapSvg({book:true})}</div>${b.phase !== 'finding' ? `<div class="driver"><span class="dav">${ic('user')}</span><div class="grow"><b>Manjunath R.</b><small>${t('veh_' + b.veh)} · KA 02 AB 4821</small></div></div><p class="sub">${t('driver_phone')}: +91 90000 00000 (${t('demo')})</p>` : ''}${b.phase === 'arrived' ? `<div class="otpbox">${t('share_otp')}<b>${esc(b.otp)}</b></div><button class="btn" data-act="bk-handover">${ic('check')}${t('handed_over')}</button>` : ''}${b.phase === 'done' ? `<div class="done-ic">${ic('check')}</div>` : ''}</section>
<section class="card">${bkFacts(b)}${b.price && b.phase !== 'done' ? `<p class="note">${t('pay_note', {amt:inr(b.price)})}</p>` : ''}</section>
${b.phase === 'done' ? `<button class="btn" data-act="bk-new">${t('book_again')}</button>` : `<button class="btn ghost" data-act="bk-cancel">${t('cancel')}</button>`}`;
}
function sizePicker(b, msgKey){
  return `<div class="ai"><p>${t(msgKey)}</p><div class="col mt">${['s', 'm', 'l'].map(k => `<button class="opt ${b.est && b.est.size === k ? 'on' : ''}" data-act="bk-size" data-v="${k}" aria-pressed="${!!(b.est && b.est.size === k)}"><span class="oi">${ic(k === 'l' ? 'sofa' : 'bag')}</span><span><b>${t('bsz_' + k)}</b><small>${t('bk_about_kg', {n:SIZE_EST[k].kg})}</small></span></button>`).join('')}</div></div>`;
}
function vBook(){
  const b = U.bk; if (b.phase !== 'form') return vBookTrack();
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
  return `${kind}
${b.type ? `<section><p class="lbl">2 · ${t('bk_photo_t')}</p>${photo}${mid}</section>${estHtml}` : `<p class="note">${t('bk_kind_first')}</p>`}
<section><p class="lbl">${t('when')}</p><div class="chips">${['now', 'eve', 'tmr'].map(w => `<button class="chip ${b.when === w ? 'on' : ''}" data-act="bk-when" data-v="${w}">${t('when_' + w)}</button>`).join('')}</div></section>
<section><label class="lbl" for="bk-addr">${t('pickup_from')}</label><textarea id="bk-addr" class="field" rows="2" data-bind="bk.addr">${esc(b.addr)}</textarea></section>
${b.type && !e ? `<p class="note">${t('bk_need_photo')}</p>` : ''}<button class="btn" data-act="bk-confirm"${e && b.type ? '' : ' disabled'}>${ic('check')}${t('confirm_booking')}${e ? ' · ' + (p ? inr(p) : t('free')) : ''}</button>`;
}
function sellSlots(){ const a = []; for (let i = 1; i <= 3; i++){ const d = startOfDay(new Date()); d.setDate(d.getDate() + i); d.setHours(9, 0, 0, 0); a.push(d.getTime()); } return a; }
function vSell(){
  const s = U.sell;
  if (s.done) return `<section class="card done-card"><div class="done-ic">${ic('check')}</div><h2 class="t">${t('sell_done')}</h2><p>${t('sell_done_l', {date:fDay(s.done.slot), time:tt('slot_time')})}</p><p class="amt">${inr(s.done.amt)}</p><p class="sub">${t('total_kg', {n:s.done.kg})} · ${t('sell_done_d')}</p><button class="btn" data-act="sell-new">${t('done')}</button></section>`;
  const kg = sum(RC.map(r => s.q[r.k])), amt = sum(RC.map(r => s.q[r.k] * r.rate)), sold = sum(st.sales.map(x => x.kg));
  return `<section class="card"><div class="flow"><div><span class="fi">${ic('user')}</span>${t('how_1')}</div>${ic('right')}<div><span class="fi">${ic('truck')}</span>${t('how_2')}</div>${ic('right')}<div><span class="fi">${ic('recycle')}</span>${t('how_3')}</div></div><p class="sub">${t('sell_lead')}</p></section>
<section class="card"><div class="sec-row"><h3 class="sec">${t('rates_title')}</h3><span class="note">${t('sample_rates')}</span></div><div>${RC.map(r => `<div class="rc"><div class="grow"><b>${t('rc_' + r.k)}</b><small>${inr(r.rate)}${t('per_kg')}</small></div><div class="ms"><button data-act="sell-q" data-k="${r.k}" data-v="-1" aria-label="${esc(tt('less'))}">${ic('minus')}</button><span>${s.q[r.k]} ${t('kg')}</span><button data-act="sell-q" data-k="${r.k}" data-v="1" aria-label="${esc(tt('more'))}">${ic('plus')}</button></div></div>`).join('')}</div></section>
<div class="est"><div><span>${t('you_get')}</span><small>${t('total_kg', {n:kg})}</small></div><b>${inr(amt)}</b></div>
<section><p class="lbl">${t('sell_slot')}</p><div class="chips">${sellSlots().map((ts, i) => `<button class="chip ${s.slot === i ? 'on' : ''}" data-act="sell-slot" data-v="${i}">${esc(fDay(ts))}, ${t('slot_time')}</button>`).join('')}</div></section>
<button class="btn" data-act="sell-confirm"${kg ? '' : ' disabled'}>${ic('check')}${t('schedule_pickup')}</button>${kg ? '' : `<p class="note">${t('add_items')}</p>`}
<section class="card"><h3 class="sec">${t('past_sales')}</h3><div>${st.sales.map(x => `<div class="sale"><span>${esc(fDM(x.slot || x.at))} · ${x.kg} ${t('kg')}</span><b>${inr(x.amt)} · ${t(x.paid ? 'paid' : 'booked')}</b></div>`).join('')}</div><p class="note">${t('diverted', {n:sold})}</p></section>`;
}
function vSettings(){
  return `<section class="card"><h3 class="sec">${t('profile')}</h3><div><label class="lbl" for="s-name">${t('name_label')}</label><input id="s-name" class="field" data-bind="st.user.name" value="${esc(st.user.name)}"></div><div><label class="lbl" for="s-addr">${t('address_label')}</label><textarea id="s-addr" class="field" rows="3" data-bind="st.user.address">${esc(st.user.address)}</textarea></div><div><label class="lbl" for="s-street">${t('street_label')}</label><input id="s-street" class="field" data-bind="st.user.street" value="${esc(st.user.street)}"></div><p class="sub">${t('phone_label')}: +91 ${esc(fPhone(st.user.phone))}</p></section>
<section class="card"><h3 class="sec">${t('language')}</h3><div class="langs">${['en', 'hi', 'kn'].map(l => `<button class="lang ${st.lang === l ? 'on' : ''}" data-act="lang" data-v="${l}" lang="${l}" aria-pressed="${st.lang === l}">${NATIVE[l]}<small>${ENGN[l]}</small></button>`).join('')}</div></section>
<section class="card"><h3 class="sec">${t('text_size')}</h3><div class="seg">${[0, 1, 2].map(i => `<button class="${st.size === i ? 'on' : ''}" data-act="size-set" data-v="${i}" aria-pressed="${st.size === i}" style="font-size:${[15, 18, 21][i]}px">A${'+'.repeat(i)}</button>`).join('')}</div><p class="sub">${t('size_' + st.size)}</p></section>
<section class="card"><h3 class="sec">${t('appearance')}</h3><div class="seg"><button class="${st.mode === 'light' ? 'on' : ''}" data-act="mode" data-v="light" aria-pressed="${st.mode === 'light'}">${ic('sun')}${t('light')}</button><button class="${st.mode === 'dark' ? 'on' : ''}" data-act="mode" data-v="dark" aria-pressed="${st.mode === 'dark'}">${ic('moon')}${t('dark')}</button></div></section>
<section class="card">${swRow('read_aloud_setting', st.readAloud, 'read-toggle', '', 'read_aloud_d')}</section>
<button class="btn ghost" data-act="logout">${ic('logout')}${t('logout')}</button>
<button class="btn soft" data-act="reset">${t('reset_demo')}</button>
<p class="note center">${t('about')}</p>`;
}
function vCallback(){
  const C = U.cb;
  if (C.phase === 'done'){
    const r = C.result;
    return `<section class="card done-card"><div class="done-ic">${ic('phone')}</div><h2 class="t">${t('cb_done')}</h2><p>${t('cb_done_d', {phone:fPhone(st.user.phone)})}</p><p class="note">${esc(r.id)}</p></section>
<section class="card"><h3 class="sec">${t('cb_summary')}</h3>${r.summary ? `<p>${esc(r.summary)}</p>` : ''}<dl class="facts"><dt>${t('cb_cat')}</dt><dd>${t(CBKEY[r.cat] || 'cat_other')}</dd><dt>${t('urgency')}</dt><dd>${t('sev_' + r.urgency)}</dd>${r.dept ? `<dt>${t('department')}</dt><dd>${esc(r.dept)}</dd>` : ''}</dl>${r.advice ? `<div class="ai"><h4>${ic('spark')}${t('cb_advice')}</h4><p>${esc(r.advice)}</p></div>` : ''}${r.ai ? '' : `<p class="note">${t('ai_unavailable')}</p>`}</section>
<button class="btn ghost" data-act="cb-new">${t('cb_new')}</button>`;
  }
  const busy = C.phase === 'loading';
  return `<section class="card"><div class="kh"><span class="kh-ic">${ic('phone')}</span><div class="grow"><b>${t('cb_title')}</b><p class="sub">${t('cb_lead')}</p></div></div></section>
<section><label class="lbl" for="cb-text">${t('cb_label')}</label><div class="ta-wrap"><textarea id="cb-text" class="field" rows="5" data-bind="cb.text" placeholder="${esc(tt('cb_ph'))}">${esc(C.text)}</textarea>${micBtn('cb-text')}</div>${C.err ? `<p class="err">${esc(C.err)}</p>` : ''}</section>
<button class="btn" data-act="cb-send"${busy ? ' disabled' : ''}>${busy ? spin() + t('cb_analyzing') : ic('send') + t('cb_send')}</button>
<p class="note">${t('cb_note')}</p>`;
}
function vHelp(){
  return `<main class="chat" id="screen"><div class="chat-strip${SAMPLE ? '' : ' off'}" data-noread>${SAMPLE ? ic('spark') + t('chat_sub') : ic('alert') + t('ai_offline')}</div>
<div class="msgs" id="msgs" aria-live="polite">${helloHtml()}${U.chat.map(msgHtml).join('')}${U.chat.length ? '' : sugg()}</div>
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
  if (U.sheet && st.logged) h += `<div class="scrim" data-scrim="1"><div class="sheet" role="dialog" aria-modal="true">${U.sheet.type === 'spot' ? sheetSpot(U.sheet.id) : sheetNotifs()}</div></div>`;
  if (U.call) h += callHtml();
  o.innerHTML = h;
}
function render(){
  const root = document.documentElement;
  root.lang = st.lang || 'en'; root.dataset.mode = st.mode; root.style.setProperty('--fs', SIZES[st.size] || SIZES[0]);
  const view = $('#view'); if (!view) return;
  const c = cur(), key = [st.lang, st.logged, c.v, c.id || '', U.repTab].join(':');
  const old = $('#screen'), keep = (old && U.lastView === key) ? old.scrollTop : 0;
  let h;
  if (!st.lang) h = vLang();
  else if (!st.logged) h = vLogin();
  else { const body = vBody(c); h = topbar(c) + (c.v === 'help' ? body : `<main class="screen" id="screen">${body}</main>`) + tabbar(); }
  view.innerHTML = h;
  U.lastView = key;
  const scr = $('#screen'); if (scr && c.v !== 'help') scr.scrollTop = keep;
  if (c.v === 'help'){ const m = $('#msgs'); if (m) m.scrollTop = m.scrollHeight; const ta = $('#chat-in'); if (ta) autosize(ta); }
  renderOverlay(); updateBadge();
}
const toTop = () => { const s = $('#screen'); if (s) s.scrollTop = 0; };
const focusSoon = sel => setTimeout(() => { const e = $(sel); if (e) e.focus(); }, 60);

/* ---------- actions ---------- */
function setPath(o, p, v){ const ks = p.split('.'); let x = o; for (let i = 0; i < ks.length - 1; i++) x = x[ks[i]]; x[ks[ks.length - 1]] = v; }
function setBind(p, v){
  if (p.startsWith('st.')){ setPath(st, p.slice(3), v); save(); if (p === 'st.user.address' && U.bk.phase === 'form') U.bk.addr = v; }
  else setPath(U, p, v);
}
function openTarget(v){
  U.sheet = null;
  if (['home', 'report', 'map', 'kasa', 'help'].includes(v)){ U.tab = v; U.stack = []; }
  else if (v === 'track'){ U.tab = 'report'; U.repTab = 'track'; U.stack = []; }
  else { if (v === 'book' && U.bk.phase === 'form') U.bk.addr = st.user.address; if (cur().v !== v) U.stack.push({v}); }
  render(); toTop();
}
function clearFile(){ const R = U.rf; if (R.url){ try { URL.revokeObjectURL(R.url); } catch (e) {} } R.file = null; R.url = ''; R.video = false; R.ai = null; }
function submitReport(){
  const R = U.rf;
  R.errs = {cat:!R.cat, proof:R.cat === 'person' && !R.file, confirm:!R.confirm, place:R.placeMode === 'other' && !R.place.trim()};
  if (Object.values(R.errs).some(Boolean)){ render(); setTimeout(() => { const e = $('.err'); if (e) e.scrollIntoView({block:'center', behavior:'smooth'}); }, 40); return; }
  const now = Date.now(), id = idFor(now, ++st.seq);
  const ai = (R.ai && typeof R.ai === 'object') ? {summary:R.ai.summary, types:R.ai.waste_types} : null;
  st.complaints.unshift({id, cat:R.cat, placeKey:'', place:R.placeMode === 'home' ? st.user.street : R.place.trim(), details:R.details.trim(), who:WHO[R.cat] ? R.who : '', whoId:WHO[R.cat] && R.who !== 'unknown' ? R.whoId.trim() : '', proof:R.file ? (R.video ? 'video' : 'photo') : null, ai, filedAt:now, live:true, notified:0});
  clearFile(); U.rf = freshRF(); U.rf.sentId = id; save(); render(); toTop();
  toast(tt('report_sent'), tt('report_sent_d', {id}), 'app', 'check');
}
function reportMissed(add){
  const m = st.missed;
  if (add) m.count++; else { m.mine = true; m.count = Math.max(1, m.count); }
  if (m.count >= 3 && !m.alertedAt){
    m.alertedAt = Date.now();
    st.complaints.unshift({id:idFor(Date.now(), ++st.seq), cat:'missed', placeKey:'', place:st.user.street, details:tt('missed_auto_detail', {n:3}), proof:null, filedAt:Date.now(), live:true, notified:0});
    notify('nt_alert_t', 'nt_alert_b', {street:st.user.street}, 'app', 'alert');
  } else if (!add) toast(tt('missed_you'), tt('missed_count', {n:m.count, street:st.user.street}), 'app', 'check');
  save(); render();
}
function startRoute(){
  U.route = {run:true, done:false, t0:Date.now(), n5:false};
  if (st.prefs.start) notify('nt_start_t', 'nt_start_b', {street:st.user.street, n:Math.round(HOME_P * SIMN)}, 'app', 'truck');
  render();
}
function bookConfirm(){
  const b = U.bk; if (!b.est || !b.type) return;
  b.kg = b.est.kg; b.price = priceFor(b.kg); b.otp = String(1000 + Math.floor(Math.random() * 9000));
  if (b.when !== 'now'){ b.phase = 'scheduled'; notify('nt_bk_t2', 'nt_bk_b2', {slot:'@when_' + b.when}, 'app', 'truck'); render(); toTop(); return; }
  b.phase = 'finding'; render(); toTop();
  setTimeout(() => { if (U.bk !== b || b.phase !== 'finding') return; b.phase = 'onway'; b.t1 = Date.now(); notify('nt_bk_t', 'nt_bk_b', {n:12}, 'app', 'truck'); if (cur().v === 'book') render(); }, 2500);
}
function sellConfirm(){
  const s = U.sell, kg = sum(RC.map(r => s.q[r.k])); if (!kg) return;
  const amt = sum(RC.map(r => s.q[r.k] * r.rate)), slot = sellSlots()[s.slot];
  s.done = {kg, amt, slot};
  st.sales.unshift({at:Date.now(), kg, amt, slot, paid:false}); save();
  notify('nt_sell_t', 'nt_sell_b', {date:'@d:' + slot}, 'app', 'recycle'); render(); toTop();
}
function routeTick(){
  const r = routeInfo();
  $$('[data-veh]').forEach(g => g.setAttribute('transform', `translate(${r.x.toFixed(1)} ${r.y.toFixed(1)})`));
  const ks = $('#k-status'); if (ks){ ks.innerHTML = kStatus(r); ks.classList.toggle('live', r.run); }
  const kl = $('#k-stops'); if (kl) kl.innerHTML = kStops(r);
  const hb = $('#hero-big'); if (hb) hb.textContent = heroBig(r);
  const hs = $('#hero-s'); if (hs) hs.textContent = heroSub(r);
  if (!U.route.n5 && r.p < HOME_P && r.eta <= 5){ U.route.n5 = true; if (st.prefs.five) fiveAlert(); }
  if (r.p >= 1){ U.route.run = false; U.route.done = true; const v = cur().v; if (v === 'kasa' || v === 'home') render(); }
}
function bookTick(){
  const p = bkP(), [x, y] = BK.at(p);
  $$('[data-bkveh]').forEach(g => g.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`));
  const e = $('#bk-eta'); if (e) e.textContent = tt('eta_min', {n:Math.max(1, Math.ceil((1 - p) * 12))});
  if (p >= 1){ U.bk.phase = 'arrived'; notify('nt_bk_arr_t', 'nt_bk_arr_b', {otp:U.bk.otp}, 'app', 'truck'); if (cur().v === 'book') render(); }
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
    case 'login-send': { const p = (U.login.phone || '').replace(/\D/g, ''); if (p.length !== 10) U.login.err = tt('phone_invalid'); else { U.login.err = ''; U.login.phone = p; U.login.step = 'otp'; U.login.otp = ''; } render(); focusSoon(U.login.step === 'otp' ? '#otp' : '#ph'); break; }
    case 'login-demo-code': U.login.otp = '1234'; U.login.err = ''; render(); break;
    case 'login-verify': if ((U.login.otp || '').trim() === '1234'){ U.login.err = ''; U.login.step = 'profile'; if (!st.user.name) st.user.name = tt('demo_name'); } else U.login.err = tt('wrong_otp'); render(); break;
    case 'login-back': U.login.step = 'phone'; U.login.err = ''; render(); break;
    case 'login-save': st.user.phone = U.login.phone; if (!st.user.name.trim()) st.user.name = tt('demo_name'); if (!st.user.street.trim()) st.user.street = '3rd Cross'; st.logged = true; U.tab = 'home'; U.stack = []; U.bk = freshBK(); save(); render(); toast(tt('welcome_t', {name:firstName()}), tt('welcome_b'), 'app', 'check'); break;
    case 'tab': U.tab = v; U.stack = []; U.sheet = null; render(); toTop(); break;
    case 'open': openTarget(v); break;
    case 'back': U.stack.pop(); render(); break;
    case 'read': if (U.speaking) stopSpeak(); else readScreen(); updateSpeakBtn(); break;
    case 'notifs': U.sheet = {type:'notifs'}; renderOverlay(); st.notifs.forEach(n => { n.read = true; }); save(); updateBadge(); break;
    case 'close': U.sheet = null; renderOverlay(); break;
    case 'rep-tab': U.repTab = v; if (v === 'new' && R.sentId) U.rf = freshRF(); render(); toTop(); break;
    case 'open-c': U.stack.push({v:'complaint', id}); render(); toTop(); break;
    case 'rf-cat': R.cat = v; R.errs.cat = false; if (WHO[v] && !WHO[v].includes(R.who)) R.who = WHO[v][0]; render(); break;
    case 'rf-place': R.placeMode = v; render(); break;
    case 'rf-who': R.who = v; render(); break;
    case 'rf-clear': clearFile(); render(); break;
    case 'rf-ai-use': if (R.ai && R.ai.suggested_category){ R.cat = R.ai.suggested_category; if (WHO[R.cat] && !WHO[R.cat].includes(R.who)) R.who = WHO[R.cat][0]; } render(); break;
    case 'rf-submit': submitReport(); break;
    case 'rf-another': U.rf = freshRF(); render(); toTop(); break;
    case 'missed': reportMissed(false); break;
    case 'missed-add': reportMissed(true); break;
    case 'route-start': startRoute(); break;
    case 'pref': st.prefs[v] = !st.prefs[v]; save(); render(); break;
    case 'via': st.prefs.via = v; save(); render(); break;
    case 'test-alert': fiveAlert(); break;
    case 'filter': U.mapFilter = v; render(); break;
    case 'spot': U.sheet = {type:'spot', id}; renderOverlay(); break;
    case 'spot-ai': spotAI(id); break;
    case 'spot-report': { const s = SPOTS.find(x => x.id === id); U.sheet = null; U.tab = 'report'; U.stack = []; U.repTab = 'new'; U.rf = freshRF(); U.rf.cat = s && s.k === 'y' ? 'dumping' : 'dumping'; U.rf.placeMode = 'other'; U.rf.place = s ? L(s.name) : ''; render(); toTop(); break; }
    case 'bk-type': U.bk.type = v; U.bk.veh = (v === 'bulky' || (U.bk.est && U.bk.est.kg > 300) || U.bk.aiVeh === 'truck') ? 'truck' : 'auto'; render(); break;
    case 'bk-size': { const z = SIZE_EST[v]; if (!z) break; U.bk.est = {kg:z.kg, min:z.min, max:z.max, items:[], note:'', src:'size', size:v}; U.bk.kg = z.kg; U.bk.aiVeh = null; if (v === 'l' && U.bk.type === 'bulky') U.bk.veh = 'truck'; render(); break; }
    case 'bk-manual': U.bk.ai = 'manual'; render(); break;
    case 'bk-clear': clearBkFile(); U.bk.ai = null; U.bk.est = null; U.bk.aiVeh = null; render(); break;
    case 'bk-veh': U.bk.veh = v; render(); break;
    case 'bk-when': U.bk.when = v; render(); break;
    case 'bk-confirm': bookConfirm(); break;
    case 'bk-handover': U.bk.phase = 'done'; notify('nt_bk_done_t', 'nt_bk_done_b', {kg:U.bk.kg}, 'app', 'check'); render(); break;
    case 'bk-cancel': case 'bk-new': clearBkFile(); U.bk = freshBK(); render(); toTop(); break;
    case 'sell-q': { const k = el.dataset.k; U.sell.q[k] = Math.max(0, Math.min(200, U.sell.q[k] + (+v))); render(); break; }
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
    case 'logout': st.logged = false; U.login = {step:'phone', phone:'', otp:'', err:''}; U.stack = []; U.tab = 'home'; U.sheet = null; save(); render(); break;
    case 'reset': {
      const keep = {lang:st.lang, mode:st.mode, size:st.size};
      try { localStorage.removeItem(KEY); } catch (e) {}
      st = Object.assign(fresh(), keep);
      Object.assign(U, {tab:'home', stack:[], repTab:'new', rf:freshRF(), bk:freshBK(), sell:freshSell(), chat:[], chatDraft:'', chatBusy:false, cb:{text:'', phase:'form', result:null, err:''}, login:{step:'phone', phone:'', otp:'', err:''}, spotAI:{}, sheet:null, call:null, route:{run:false, done:false, t0:0, n5:false}});
      save(); render(); break;
    }
  }
}

/* ---------- events ---------- */
document.addEventListener('click', e => {
  const sc = e.target.closest('[data-scrim]');
  if (sc && e.target === sc){ U.sheet = null; renderOverlay(); return; }
  const el = e.target.closest('[data-act]'); if (!el) return;
  act(el.dataset.act, el.dataset.v, el.dataset.id, el);
});
document.addEventListener('change', e => {
  const el = e.target, n = el.dataset && el.dataset.change; if (!n) return;
  if (n === 'rf-file'){ const f = el.files && el.files[0]; if (!f) return; clearFile(); const R = U.rf; R.file = f; R.video = /^video\//.test(f.type); R.url = URL.createObjectURL(f); R.errs.proof = false; render(); if (!R.video) aiPhoto(f); }
  if (n === 'rf-confirm'){ U.rf.confirm = el.checked; U.rf.errs.confirm = false; }
  if (n === 'bk-file'){ const f = el.files && el.files[0]; if (!f) return; clearBkFile(); const b = U.bk; b.file = f; b.url = URL.createObjectURL(f); b.est = null; b.aiVeh = null; b.ai = null; render(); aiWeigh(f); }
});
document.addEventListener('input', e => {
  const el = e.target;
  if (el.id === 'ph'){ const v = el.value.replace(/\D/g, '').slice(0, 10); if (v !== el.value) el.value = v; }
  if (el.id === 'otp'){ const v = el.value.replace(/\D/g, '').slice(0, 4); if (v !== el.value) el.value = v; }
  if (el.dataset && el.dataset.bind) setBind(el.dataset.bind, el.value);
  if (el.id === 'chat-in') autosize(el);
});
document.addEventListener('keydown', e => {
  const el = e.target;
  if (e.key === 'Escape'){ if (U.call){ U.call = null; stopSpeak(); renderOverlay(); } else if (U.sheet){ U.sheet = null; renderOverlay(); } return; }
  if (e.key === 'Enter'){
    if (el.id === 'chat-in' && !e.shiftKey){ e.preventDefault(); chatSend(U.chatDraft); return; }
    if (el.id === 'ph'){ e.preventDefault(); act('login-send'); return; }
    if (el.id === 'otp'){ e.preventDefault(); act('login-verify'); return; }
  }
  if ((e.key === 'Enter' || e.key === ' ') && el.classList && el.classList.contains('pin')){ e.preventDefault(); act('spot', null, el.dataset.id, el); }
});
document.addEventListener('submit', e => { e.preventDefault(); if (e.target.dataset.form === 'chat') chatSend(U.chatDraft); });
setInterval(() => {
  const sb = document.getElementById('sb-time'); if (sb){ const d = new Date(); sb.textContent = ((d.getHours() + 11) % 12 + 1) + ':' + String(d.getMinutes()).padStart(2, '0'); }
  if (!st.logged) return;
  let ch = false;
  st.complaints.forEach(c => { if (!c.live) return; const s = stepOf(c); while ((c.notified || 0) < s){ c.notified = (c.notified || 0) + 1; notifyStep(c, c.notified); ch = true; } });
  if (ch){ save(); const v = cur().v; if (v === 'complaint' || v === 'home' || (v === 'report' && U.repTab === 'track')) render(); }
  if (U.route.run) routeTick();
  if (U.bk.phase === 'onway') bookTick();
}, 1000);
render();
}
