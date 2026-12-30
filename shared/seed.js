/* KasaTrace reference data: the ward, its starting places, routes and fleet, rules and map maths.
   Loaded by the browser (window.KTSeed) and by the Node server (require).
   Team Invictus, HackBites 4.0. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KTSeed = factory();
})(typeof self !== 'undefined' ? self : this, function () {
'use strict';

const DAY = 86400000, HOUR = 3600000, MIN = 60000;
const sum = a => a.reduce((x, y) => x + y, 0);

/* ---------- the ward ---------- */
const WARD = {
  id: 'rrn-ideal-homes',
  name: 'Ideal Homes Township, RR Nagar, Bengaluru',
  dryDays: [2, 5],                 // Tuesday and Friday (0 = Sunday)
  slot: '7:30-7:50 AM',
  center: [12.9268, 77.5212],      // map centre (lat, lng)
  zoom: 15,
  radiusM: 1500                    // a home farther than this from the centre is outside the ward
};
const DEFAULT_ADDRESS = '';
const DEFAULT_STREET = '';
const DEFAULT_PREFS = {two: true, start: true, five: true, via: 'app'};

/* ---------- starting setup (staff can change all of it) ---------- */
// The first officer account. Change the PIN after the first login (Staff > My account).
const STAFF = [{id: 'admin', name: 'Ward officer', role: 'officer', pin: '4321', phone: ''}];
const ROLES = ['officer', 'driver', 'marshal', 'agent'];
const VEHICLES = [
  {vehicleNo: 'KA 02 HF 2290', kind: 'auto', driverName: '', driverPhone: '', routeId: 'rt1', pickups: false, status: 'ok'},
  {vehicleNo: 'KA 02 HF 3311', kind: 'auto', driverName: '', driverPhone: '', routeId: 'rt2', pickups: false, status: 'ok'},
  {vehicleNo: 'KA 02 HF 4120', kind: 'auto', driverName: '', driverPhone: '', routeId: null, pickups: true, status: 'spare'},
  {vehicleNo: 'KA 02 MT 7710', kind: 'truck', driverName: '', driverPhone: '', routeId: null, pickups: true, status: 'ok'}
];
// Route paths are approximate. Officers redraw them on the map (Routes > Draw path) or save a driver's GPS trail as the path.
const ROUTES = [
  {id: 'rt1', name: 'Ideal Homes, Block A', streets: ['1st Cross', '2nd Cross', '3rd Cross', '4th Cross'], vehicleNo: 'KA 02 HF 2290', color: '#0B7A47',
    path: [[12.9262, 77.5180], [12.9262, 77.5235], [12.9250, 77.5235], [12.9250, 77.5180], [12.9238, 77.5180], [12.9238, 77.5235], [12.9226, 77.5235], [12.9226, 77.5180]],
    pathXY: [[70, 150], [330, 150], [330, 200], [70, 200], [70, 250], [330, 250], [330, 300], [70, 300]]},
  {id: 'rt2', name: 'Ideal Homes, Block B', streets: ['1st Main', '2nd Main', '5th Cross', '6th Cross'], vehicleNo: 'KA 02 HF 3311', color: '#2563EB',
    path: [[12.9318, 77.5196], [12.9318, 77.5250], [12.9306, 77.5250], [12.9306, 77.5196], [12.9294, 77.5196], [12.9294, 77.5250]],
    pathXY: [[205, 90], [340, 90], [340, 120], [205, 120], [205, 140], [330, 140]]}
];
const DEPOT = [12.9195, 77.5240];    // where pickup vehicles start (the bulky-waste drop point)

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
const AVG_KMH = 10;              // average truck speed with stops, for arrival times
const GPS_FRESH_MS = 120000;     // a GPS fix older than this is "last seen"
const SIM_LAP_MS = 240000;       // simulated trucks drive their whole route in 4 minutes
const PICKUP_DISPATCH_MS = 2500, PICKUP_TRAVEL_MS = 60000;
// Home confirmation by location (no ID): the phone's current location, this accurate or better, confirms a home at once
const GPS_VERIFY_ACC_M = 100;
const ROUTE_MATCH_M = 150;       // a home this close to a route's path is on that route

/* ---------- map maths ---------- */
const R_EARTH = 6371000;
function dist(a, b){        // metres between [lat, lng] points
  const k = Math.PI / 180, dLat = (b[0] - a[0]) * k, dLng = (b[1] - a[1]) * k;
  const x = dLng * Math.cos((a[0] + b[0]) / 2 * k);
  return Math.sqrt(dLat * dLat + x * x) * R_EARTH;
}
function pathLen(path){ let s = 0; for (let i = 1; i < (path || []).length; i++) s += dist(path[i - 1], path[i]); return s; }
function pointAt(path, s){  // the point s metres along the path
  if (!path || !path.length) return null;
  let left = Math.max(0, s);
  for (let i = 1; i < path.length; i++){
    const d = dist(path[i - 1], path[i]);
    if (left <= d || i === path.length - 1){
      const f = d ? Math.min(1, left / d) : 0;
      return [path[i - 1][0] + (path[i][0] - path[i - 1][0]) * f, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * f];
    }
    left -= d;
  }
  return path[path.length - 1].slice();
}
function project(path, p){  // nearest point of the path to p: {s: metres along, d: metres away}
  if (!path || path.length < 2 || !p) return null;
  let best = null, acc = 0;
  const k = Math.cos(p[0] * Math.PI / 180);
  for (let i = 1; i < path.length; i++){
    const a = path[i - 1], b = path[i];
    const ax = a[1] * k, ay = a[0], bx = b[1] * k, by = b[0], px = p[1] * k, py = p[0];
    const vx = bx - ax, vy = by - ay, L = vx * vx + vy * vy;
    const t = L ? Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / L)) : 0;
    const q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const d = dist(q, p), seg = dist(a, b);
    if (!best || d < best.d) best = {s: acc + seg * t, d};
    acc += seg;
  }
  return best;
}
/** The point s metres along a route: p on the real map, xy on the drawn one (null when the route has no drawn path). */
function onRoute(r, s){
  const P = r.path, X = Array.isArray(r.pathXY) && r.pathXY.length === P.length ? r.pathXY : null;
  const mix = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
  let left = Math.max(0, s);
  for (let i = 1; i < P.length; i++){
    const d = dist(P[i - 1], P[i]);
    if (left <= d || i === P.length - 1){ const f = d ? Math.min(1, left / d) : 0; return {p: mix(P[i - 1], P[i], f), xy: X ? mix(X[i - 1], X[i], f) : null}; }
    left -= d;
  }
  return null;
}
/** A route between a and b metres along it, as {path, xy}. */
function stretch(r, a, b){
  a = Math.max(0, a); b = Math.min(pathLen(r.path), b);
  const pts = [onRoute(r, a)]; let at = 0;
  for (let i = 1; i < r.path.length; i++){ at += dist(r.path[i - 1], r.path[i]); if (at > a && at < b) pts.push({p: r.path[i], xy: (r.pathXY || [])[i] || null}); }
  pts.push(onRoute(r, b));
  return {path: pts.map(q => q.p.map(v => Math.round(v * 1e6) / 1e6)), xy: pts.every(q => q.xy) ? pts.map(q => q.xy.map(v => Math.round(v * 10) / 10)) : null};
}
/** The route that lists a street, and where in its list: "3rd Cross Road" is "3rd Cross", but "21st Cross" is not "1st Cross". */
function listedStreet(street, routes){
  const plain = s => norm(s).replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim(), want = plain(street);
  if (!want) return null;
  for (const same of [x => x === want, x => x && (' ' + want + ' ').includes(' ' + x + ' ')]){
    for (const r of routes || []){
      const i = r.active === false || !Array.isArray(r.path) || r.path.length < 2 ? -1 : (r.streets || []).findIndex(x => same(plain(x)));
      if (i >= 0) return {route: r, i, of: r.streets.length, name: r.streets[i]};
    }
  }
  return null;
}
/** The stretch of a collection route to mark for a street: {name, routeId, path, xy}, or null when nothing says where the street is.
    Confirmed homes on the street show where it is; the ends are rounded, so the marking never points at one home. Without any,
    the street gets its share of the route that lists it, in the order the truck drives: an approximate place. */
function streetOnRoute(street, routes, homes){
  const on = listedStreet(street, routes);
  const near = on ? [on.route] : (routes || []).filter(r => r.active !== false && Array.isArray(r.path) && r.path.length > 1);
  const best = near.map(r => ({r, q: (homes || []).map(h => project(r.path, h)).filter(q => q && q.d <= 2 * ROUTE_MATCH_M)})).filter(x => x.q.length)
    .sort((a, b) => b.q.length - a.q.length || sum(a.q.map(q => q.d)) - sum(b.q.map(q => q.d)))[0];
  const as = (r, a, b) => Object.assign({name: on ? on.name : '', routeId: r.id}, stretch(r, a, b));
  if (best){
    const s = best.q.map(q => q.s).sort((a, b) => a - b), mid = s[s.length >> 1], S = s.filter(x => Math.abs(x - mid) <= 300);
    return as(best.r, Math.floor(S[0] / 100) * 100 - 50, Math.floor(S[S.length - 1] / 100) * 100 + 150);
  }
  if (!on) return null;
  const one = pathLen(on.route.path) / on.of, gap = on.of > 1 ? one * 0.07 : 0;
  return as(on.route, on.i * one + (on.i ? gap : 0), (on.i + 1) * one - (on.i < on.of - 1 ? gap : 0));
}
function heading(a, b){ return (Math.atan2((b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180), b[0] - a[0]) * 180 / Math.PI + 360) % 360; }
// The drawn ward map (360 x 460 units) used when real map tiles cannot load (the Claude-hosted link).
const GEO = {north: 12.94089, south: 12.90845, west: 77.51739, east: 77.52485};
const toXY = (lat, lng) => [(lng - GEO.west) / (GEO.east - GEO.west) * 360, (GEO.north - lat) / (GEO.north - GEO.south) * 460];
const toLL = (x, y) => [GEO.north - y / 460 * (GEO.north - GEO.south), GEO.west + x / 360 * (GEO.east - GEO.west)];
function poly(pts){
  const seg = []; let tot = 0;
  for (let i = 1; i < pts.length; i++){ const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(l); tot += l; }
  return {pts, seg, tot,
    at(p){ let d = Math.max(0, Math.min(1, p)) * tot; for (let i = 0; i < seg.length; i++){ if (d <= seg[i] || i === seg.length - 1){ const f = seg[i] ? Math.min(1, d / seg[i]) : 0; return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f]; } d -= seg[i]; } return pts[pts.length - 1]; },
    pAt(idx){ return sum(seg.slice(0, idx)) / tot; }};
}
const STREETS = {'1st cross': {y: 150}, '2nd cross': {y: 200}, '3rd cross': {y: 250}, '4th cross': {y: 300}, '1st main': {x: 70}, '2nd main': {x: 330}};

/* ---------- starting places ---------- */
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
// Real-map positions (approximate: officers drag them to the exact spot) and neutral notes.
const SPOT_LL = {g1: [12.9290, 77.5235], g2: [12.9298, 77.5212], g3: [12.9195, 77.5240], r1: [12.9218, 77.5190], r2: [12.9349, 77.5224], r3: [12.9262, 77.5168], y1: [12.9361, 77.5191], y2: [12.9250, 77.5248]};
const NOTE_RED = {en: 'Cleaned spot. Please do not dump waste here.', hi: 'साफ़ की गई जगह। कृपया यहाँ कचरा न फेंकें।', kn: 'ಸ್ವಚ್ಛಗೊಳಿಸಿದ ಸ್ಥಳ. ದಯವಿಟ್ಟು ಇಲ್ಲಿ ಕಸ ಎಸೆಯಬೇಡಿ.'};
const NOTE_WATCH = {en: 'Watched spot. Please report any dumping you see here.', hi: 'निगरानी वाली जगह। यहाँ कचरा फेंकते दिखे तो कृपया शिकायत करें।', kn: 'ನಿಗಾ ಇರುವ ಸ್ಥಳ. ಇಲ್ಲಿ ಕಸ ಎಸೆಯುವುದು ಕಂಡರೆ ದಯವಿಟ್ಟು ದೂರು ನೀಡಿ.'};
SPOTS.forEach(s => {
  [s.lat, s.lng] = SPOT_LL[s.id];
  if (s.id === 'r1' || s.id === 'r2') s.note = NOTE_RED;
  if (s.k === 'y') s.note = NOTE_WATCH;
  delete s.r7; delete s.rep;
});

/* ---------- helpers ---------- */
function hash(s){ let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
const dayKey = t => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
function startOfDay(t){ const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
function complaintId(t, n){ const d = new Date(t); return 'KT-' + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') + '-' + String(n).padStart(4, '0'); }
function norm(s){ return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
function matchSpot(place, spots){
  const p = norm(place); if (!p) return null;
  for (const s of spots || SPOTS){ for (const l of ['en', 'hi', 'kn']){ if (s.name && s.name[l] && norm(s.name[l]) === p) return s.id; } }
  return null;
}
/** A drawn-map position for a report with no GPS: at its spot, along its street, or near a landmark. */
function mapPos(id, spot, place, street){
  const h = hash(id), jit = ((h % 41) - 20), jit2 = (((h >> 8) % 15) - 7);
  if (spot) return {x: spot.x + jit2 * 1.6, y: spot.y + 14 + Math.abs(jit2)};
  const p = norm(place), st = norm(street);
  for (const k of Object.keys(STREETS)){
    if (p.includes(k) || (!p && st.includes(k))){ const L = STREETS[k]; return L.y != null ? {x: 120 + (h % 180), y: L.y + jit2 * 0.4} : {x: L.x + jit2 * 0.4, y: 165 + (h % 120)}; }
  }
  if (p.includes('arch')) return {x: 186 + jit2, y: 62};
  if (p.includes('metro')) return {x: 128 + jit2, y: 118};
  if (p.includes('market')) return {x: 318, y: 214 + jit2};
  if (p.includes('drain')) return {x: 82, y: 190 + jit2};
  if (p.includes('gat') || p.includes('college')) return {x: 262 + jit2, y: 318};
  if (!p) return {x: 160 + jit, y: 252};
  return null;
}
/** A place as stored. */
function spotDoc(s, now){
  const o = {id: s.id, k: s.k, x: s.x, y: s.y, lat: s.lat, lng: s.lng, name: s.name, note: s.note, facts: s.facts || '', cleanedAt: null, updatedAt: now};
  if (s.hours) o.hours = s.hours;
  if (s.accepts) o.accepts = s.accepts;
  return o;
}

return {DAY, HOUR, MIN, WARD, DEFAULT_ADDRESS, DEFAULT_STREET, DEFAULT_PREFS, STAFF, ROLES, VEHICLES, ROUTES, DEPOT,
  CATS, WHO, WASTE_TYPES, WHEN, SIZE_EST, RATES, FREE_KG, priceFor, MISSED_ALERT_AT, RED_TO_YELLOW_AT, stepKeys, CAT_EN,
  AVG_KMH, GPS_FRESH_MS, SIM_LAP_MS, PICKUP_DISPATCH_MS, PICKUP_TRAVEL_MS, GPS_VERIFY_ACC_M, ROUTE_MATCH_M,
  dist, pathLen, pointAt, project, onRoute, listedStreet, streetOnRoute, heading, GEO, toXY, toLL, poly, STREETS,
  SPOTS, hash, dayKey, startOfDay, complaintId, norm, matchSpot, mapPos, spotDoc};
});
