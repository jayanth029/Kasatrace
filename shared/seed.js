/* KasaTrace shared reference data and demo seed.
   Loaded by the browser (window.KTSeed) and by the Node server (require).
   Team Invictus, HackBites 4.0. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KTSeed = factory();
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

const DAY = 86400000, HOUR = 3600000, MIN = 60000;
const sum = a => a.reduce((x, y) => x + y, 0);

/* ---------- the demo ward ---------- */
const WARD = {
  id: 'rrn-ideal-homes',
  name: 'Ideal Homes Township, RR Nagar, Bengaluru',
  dryDays: [2, 5],                 // Tuesday and Friday (0 = Sunday)
  slot: '7:30-7:50 AM',
  officer: 'Prakash M.',
  contractor: 'Green Wheels Services'
};
const DEFAULT_ADDRESS = 'No. 24, 3rd Cross, Ideal Homes Township, RR Nagar, Bengaluru 560098';
const DEFAULT_STREET = '3rd Cross';
const DEFAULT_PREFS = {two: true, start: true, five: true, via: 'app'};

/* ---------- people and vehicles (demo) ---------- */
const ROUTE_VEHICLE = {vehicleNo: 'KA 02 HF 2290', driver: 'Ravi K.'};
const DRIVERS = {
  auto: {name: 'Manjunath R.', vehicleNo: 'KA 02 AB 4821', phone: '+91 90000 00000'},
  truck: {name: 'Manjunath R.', vehicleNo: 'KA 02 MT 7710', phone: '+91 90000 00000'}
};
// Demo staff account for the self-hosted server. Change it with KT_STAFF_ID / KT_STAFF_PIN.
const STAFF = [{id: 'admin', name: 'Ward officer (demo)', role: 'officer', pin: '4321'}];

/* ---------- rules ---------- */
const CATS = ['dumping', 'person', 'staff', 'missed', 'other'];
const WHO = {person: ['unknown', 'house', 'vehicle'], staff: ['collector', 'sweeper', 'official']};
const WASTE_TYPES = ['wet', 'dry', 'garden', 'bulky'];
const WHEN = ['now', 'eve', 'tmr'];
const SIZE_EST = {s: {kg: 3, min: 1, max: 5}, m: {kg: 8, min: 6, max: 12}, l: {kg: 25, min: 15, max: 50}};
const RATES = [{k: 'news', rate: 14}, {k: 'card', rate: 8}, {k: 'pet', rate: 12}, {k: 'hard', rate: 9}, {k: 'alu', rate: 90}, {k: 'books', rate: 10}];
const FREE_KG = 7, PER_KG_SHORT = 20;
const priceFor = kg => kg >= FREE_KG ? 0 : Math.round((FREE_KG - kg) * PER_KG_SHORT);
const MISSED_ALERT_AT = 3;       // homes on one street that trigger a contractor alert
const RED_TO_YELLOW_AT = 3;      // reports in 7 days that put a cleaned spot back under watch
const stepKeys = cat => cat === 'missed' ? ['st_submitted', 'st_alerted', 'st_auto_coming', 'st_resolved'] : ['st_submitted', 'st_assigned', 'st_progress', 'st_resolved'];
const CAT_EN = {dumping: 'Garbage dumped in public', person: 'Someone dumping', staff: 'Staff not doing their work', missed: 'Garbage auto did not come', other: 'Something else'};

/* ---------- drawn map of Ideal Homes, RR Nagar (360 x 460 units) ---------- */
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
const ROUTE_MS = 90000;          // demo: the morning route plays in 90 seconds
const ROUTE_MIN = 45;            // ...standing for 45 real minutes
const ROUTE_START_MIN = 425;     // 7:05 AM
const PICKUP_DISPATCH_MS = 2500, PICKUP_TRAVEL_MS = 30000;
const STREETS = {
  '1st cross': {y: 150}, '2nd cross': {y: 200}, '3rd cross': {y: 250}, '4th cross': {y: 300},
  '1st main': {x: 70}, '2nd main': {x: 330}
};

/* ---------- places on the map ---------- */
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

/* ---------- helpers ---------- */
function hash(s){ let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
const dayKey = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
function startOfDay(t){ const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
function complaintId(t, n){ const d = new Date(t); return 'KT-' + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') + '-' + String(n).padStart(4, '0'); }
function norm(s){ return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }

/** Find the map spot a free-text place refers to, by any of its names. */
function matchSpot(place){
  const p = norm(place); if (!p) return null;
  for (const s of SPOTS){ for (const l of ['en', 'hi', 'kn']){ if (s.name[l] && norm(s.name[l]) === p) return s.id; } }
  return null;
}
/** A map position for a report: at its spot, else along its street, else near the citizen's home. */
function mapPos(id, spotId, place, street){
  const h = hash(id), jit = ((h % 41) - 20), jit2 = (((h >> 8) % 15) - 7);
  const sp = spotId && SPOTS.find(s => s.id === spotId);
  if (sp) return {x: sp.x + jit2 * 1.6, y: sp.y + 14 + Math.abs(jit2)};
  const p = norm(place), st = norm(street);
  for (const k of Object.keys(STREETS)){
    if (p.includes(k) || (!p && st.includes(k))){
      const L = STREETS[k];
      return L.y != null ? {x: 120 + (h % 180), y: L.y + jit2 * 0.4} : {x: L.x + jit2 * 0.4, y: 165 + (h % 120)};
    }
  }
  if (p.includes('arch')) return {x: 186 + jit2, y: 62};
  if (p.includes('metro')) return {x: 128 + jit2, y: 118};
  if (p.includes('market')) return {x: 318, y: 214 + jit2};
  if (p.includes('drain')) return {x: 82, y: 190 + jit2};
  if (p.includes('gat') || p.includes('college')) return {x: 262 + jit2, y: 318};
  if (p.includes('park')) return {x: 124 + jit2, y: 320};
  if (p.includes('temple')) return {x: 48, y: 420};
  if (!p) return {x: HOME[0] + jit, y: HOME[1] + 2};
  return null;   // somewhere we can't place on the drawn map: listed, not pinned
}

/* ---------- demo seed: reports at each spot over the last 7 days ---------- */
function timeOf(text){
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/i.exec(text);
  if (!m) return /^early morning/i.test(text) ? [6, 10] : [9, 0];
  let h = (+m[1]) % 12; if (/pm/i.test(m[3])) h += 12;
  return [h, +(m[2] || 0)];
}
function spotReports(now){
  const out = [], today = startOfDay(now);
  SPOTS.forEach(s => {
    if (!s.r7) return; let k = 0;
    s.r7.forEach((n, i) => {
      for (let j = 0; j < n; j++){
        const text = s.rep[k % s.rep.length]; k++;
        const [h, m] = timeOf(text);
        let at = today - (6 - i) * DAY + h * HOUR + m * MIN + j * 7 * MIN;
        if (at > now) at = now - (j + 1) * 25 * MIN;
        out.push({id: s.id + '-seed-' + i + '-' + j, spotId: s.id, at, text, source: 'seed', complaintId: null});
      }
    });
  });
  return out;
}
/** A spot as stored: everything but the seed-only report lists. */
function spotDoc(s, now){
  const o = {id: s.id, k: s.k, x: s.x, y: s.y, name: s.name, note: s.note, facts: s.facts || '', cleanedAt: null, updatedAt: now};
  if (s.hours) o.hours = s.hours;
  if (s.accepts) o.accepts = s.accepts;
  return o;
}

/* ---------- demo seed: a new citizen's sample history (same as the original demo) ---------- */
function demoHistory(now){
  const a = now - 3 * DAY - 4 * HOUR, b = now - 5 * HOUR;
  let dry = startOfDay(now); for (let i = 0; i < 7 && !WARD.dryDays.includes(new Date(dry).getDay()); i++) dry -= DAY;
  const rem = new Date(dry - 2 * DAY); rem.setHours(18, 0, 0, 0);
  return {
    complaints: [
      {at: b, cat: 'staff', placeKey: 'm_c2', step: 1, steps: [0, HOUR]},
      {at: a, cat: 'dumping', placeKey: 'm_c4', step: 3, proof: 'photo', steps: [0, HOUR, 3 * HOUR, 7 * HOUR]}
    ],
    notifs: [
      {tk: 'nt_2days_t', bk: 'nt_2days_b', v: {day: '@d:' + dry}, at: rem.getTime(), kind: 'app', icon: 'clock', read: true}
    ],
    sales: [{at: now - 12 * DAY, kg: 9, amt: 118, q: {news: 6, card: 3, pet: 0, hard: 0, alu: 0, books: 0}}]
  };
}

return {DAY, HOUR, MIN, WARD, DEFAULT_ADDRESS, DEFAULT_STREET, DEFAULT_PREFS, ROUTE_VEHICLE, DRIVERS, STAFF,
  CATS, WHO, WASTE_TYPES, WHEN, SIZE_EST, RATES, FREE_KG, priceFor, MISSED_ALERT_AT, RED_TO_YELLOW_AT, stepKeys, CAT_EN,
  poly, RT, HOME, HOME_P, BK, ROUTE_MS, ROUTE_MIN, ROUTE_START_MIN, PICKUP_DISPATCH_MS, PICKUP_TRAVEL_MS, STREETS,
  SPOTS, hash, dayKey, startOfDay, complaintId, matchSpot, mapPos, spotReports, spotDoc, demoHistory};
});
