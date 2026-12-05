/* KasaTrace staff panel for the ward office (BSWML officer, driver, marshal).
   Opens at index.html#staff, in English. Uses the same data layer (data.js) as the citizen app,
   so whatever staff do here reaches citizens' phones as it happens. */
(function(){
'use strict';
const DATA = window.KTData, SEED = window.KTSeed, PR = window.KTPrompts;
const EN = (window.KT_STR && window.KT_STR.en) || {};
const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const inr = n => '₹' + Math.round(+n || 0).toLocaleString('en-IN');
const when = t => t ? new Intl.DateTimeFormat('en-IN', {day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'}).format(new Date(t)) : '';
const day = t => t ? new Intl.DateTimeFormat('en-IN', {weekday: 'short', day: 'numeric', month: 'short'}).format(new Date(t)) : '';
function ago(t){ if (!t) return ''; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' d ago'; }
const en = (k, d) => EN[k] || d || k;
const phone = p => p && p.length === 10 ? '+91 ' + p.slice(0, 5) + ' ' + p.slice(5) : (p || '');
const NEXT = {std: [null, 'Assign to ward officer', 'Start work', 'Mark resolved'], missed: [null, 'Alert contractor', 'Send the auto', 'Mark resolved']};
const PST = {finding: 'Finding a vehicle', scheduled: 'Scheduled', onway: 'On the way', arrived: 'Arrived', done: 'Done', cancelled: 'Cancelled'};
const KIND = {g: 'Give waste here', r: 'Cleaned, no dumping', y: 'Watched, many reports'};
const CBC = {missed: 'Missed pickup', dumping: 'Illegal dumping', staff: 'Staff behaviour', billing: 'Billing or payment', app: 'App problem', other: 'Other'};

const Z = {on: false, who: null, tab: 'overview', snap: null, err: '', loading: false, cf: 'open', pf: 'active',
  inp: {}, ev: {}, ai: {}, busy: {}, confirm: '', unwatch: null, timer: null, again: false, pending: false, login: {id: 'admin', pin: '', err: ''}};

/* ---------- icons ---------- */
const P = {
  logo: '', flag: '<path d="M4 21V4"/><path d="M4 4h12l-2 4 2 4H4"/>', truck: '<path d="M3 7h11v9H3z"/><path d="M14 10h4l3 3v3h-7z"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
  recycle: '<path d="M7 19H4.8a1.8 1.8 0 0 1-1.6-2.7L5 13"/><path d="M11 19h8.2a1.8 1.8 0 0 0 1.6-2.7l-1.2-2"/><path d="m14 16-3 3 3 3"/><path d="M8.3 13.7 5 13l-.7 3.3"/><path d="m9.4 5 1-1.7a1.8 1.8 0 0 1 3.1 0L17.6 10"/><path d="m14 10.3 3.6-.3.4-3.4"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>',
  map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>', home: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4"/><path d="m12 8 1.5 2.5L16 12l-2.5 1.5L12 16l-1.5-2.5L8 12l2.5-1.5z"/>', eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>', back: '<path d="m15 18-6-6 6-6"/>',
  alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>', check: '<path d="m5 12 5 5L20 7"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', db: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>'
};
const ic = n => `<svg class="sx-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || ''}</svg>`;
const logo = s => `<svg width="${s}" height="${s}" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="12" fill="var(--brand)"/><path d="M20 32s-8.5-7.4-8.5-14.2a8.5 8.5 0 0 1 17 0C28.5 24.6 20 32 20 32z" fill="var(--brand-ink)"/><path d="M16.6 20.8c.2-3.6 2.4-5.8 6.6-6.3-.3 4-2.6 6.2-6.6 6.3z" fill="var(--brand)"/></svg>`;
const spin = () => '<span class="spin" aria-hidden="true"></span>';

/* ---------- open and close ---------- */
const isStaff = () => location.hash === '#staff';
function route(){
  document.body.classList.toggle('staff-mode', isStaff());
  if (isStaff() && !Z.on) enter();
  else if (!isStaff() && Z.on) leave();
}
async function enter(){
  Z.on = true; Z.err = ''; render();
  await DATA.ready;
  try { Z.who = (await DATA.call('staffMe')).staff; } catch (e) { Z.who = null; }
  if (Z.who) begin(); else render();
}
function leave(){ Z.on = false; stop(); const r = document.getElementById('staff'); if (r) r.innerHTML = ''; }
async function begin(){ stop(); await load(); try { Z.unwatch = DATA.api.staffWatch(() => loadSoon()); } catch (e) {} Z.timer = setInterval(tick, 2000); }
function stop(){ if (Z.unwatch){ try { Z.unwatch(); } catch (e) {} Z.unwatch = null; } clearInterval(Z.timer); Z.timer = null; }
let lt = null;
function loadSoon(){ clearTimeout(lt); lt = setTimeout(load, 350); }
async function load(){
  if (Z.loading){ Z.again = true; return; }
  Z.loading = true;
  try { Z.snap = await DATA.call('staffSnapshot'); Z.err = ''; }
  catch (e){ if (e && (e.status === 401 || e.code === 'staff_only')){ Z.who = null; stop(); } else Z.err = (e && e.message) || 'Could not load.'; }
  Z.loading = false; render();
  if (Z.again){ Z.again = false; loadSoon(); }
}
let ticking = false;
async function tick(){
  live();
  if (DATA.mode === 'server' || ticking || !Z.who) return;
  ticking = true;
  try { if (await DATA.call('staffTick')) loadSoon(); } catch (e) {}
  ticking = false;
}
async function act(name, args, key){
  if (Z.busy[key]) return;
  Z.busy[key] = true; render();
  try { await DATA.call(name, ...args); Z.confirm = ''; await load(); }
  catch (e){ Z.err = (e && e.message) || 'That did not work.'; }
  Z.busy[key] = false; render();
}

/* ---------- AI cause analysis (Claude, or the server's API key) ---------- */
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

/* ---------- views ---------- */
const chip = (txt, cls) => `<span class="sx-chip ${cls || ''}">${esc(txt)}</span>`;
const stepName = c => en(SEED.stepKeys(c.cat)[c.step]);
const stepCls = s => ['s0', 's1', 's2', 's3'][s] || 's0';
const btn = (label, a, attrs, cls, busyKey) => `<button type="button" class="sx-btn ${cls || ''}" data-sx="${a}" ${attrs || ''}${busyKey && Z.busy[busyKey] ? ' disabled' : ''}>${busyKey && Z.busy[busyKey] ? spin() : ''}${label}</button>`;
const inp = (key, ph, type, w) => `<input class="sx-in" data-in="${esc(key)}" value="${esc(Z.inp[key] || '')}" placeholder="${esc(ph)}" ${type ? `type="${type}" step="0.1" min="0"` : ''} style="${w ? 'width:' + w : ''}" aria-label="${esc(ph)}">`;

function head(){
  return `<header class="sx-top"><div class="sx-brand">${logo(34)}<div><b>KasaTrace Staff</b><small>${esc(SEED.WARD.name)}</small></div></div>
<div class="sx-meta"><span class="sx-badge">${ic('db')}${esc(DATA.label || DATA.mode)}</span>${DATA.mode !== 'starting' ? `<span class="sx-badge ${DATA.ai || (window.claude && DATA.mode === 'claude') ? 'on' : ''}">${ic('spark')}AI ${DATA.ai || DATA.mode === 'claude' ? 'on' : 'off'}</span>` : ''}
${Z.who ? `<span class="sx-who">${esc(Z.who.name)}</span>${DATA.mode !== 'claude' ? btn(ic('out') + 'Log out', 'logout', '', 'ghost sm') : ''}` : ''}
<a class="sx-btn ghost sm" href="#">${ic('back')}Citizen app</a></div></header>`;
}
function loginView(){
  if (DATA.mode === 'starting') return `<main class="sx-main"><p class="sx-note">${spin()} Connecting…</p></main>`;
  if (DATA.mode === 'claude') return `<main class="sx-main"><section class="sx-card sx-narrow"><h2>Staff only</h2><p>Only the owner or editors of this KasaTrace page can open the staff panel.</p><a class="sx-btn" href="#">${ic('back')}Back to the citizen app</a></section></main>`;
  const L = Z.login;
  return `<main class="sx-main"><form class="sx-card sx-narrow" data-sxform="login"><h2>Staff login</h2><p class="sx-muted">Ward officer, driver or marshal.${DATA.mode === 'local' ? ' Demo: staff ID <b>admin</b>, PIN <b>4321</b>.' : ''}</p>
<label class="sx-lbl">Staff ID<input class="sx-in big" data-login="id" value="${esc(L.id)}" autocomplete="username"></label>
<label class="sx-lbl">PIN<input class="sx-in big" data-login="pin" type="password" inputmode="numeric" value="${esc(L.pin)}" autocomplete="current-password"></label>
${L.err ? `<p class="sx-err">${esc(L.err)}</p>` : ''}<button class="sx-btn" type="submit">Log in</button></form></main>`;
}
function tabs(){
  const s = Z.snap, o = s ? s.overview : {};
  const T = [['overview', 'Overview', ''], ['complaints', 'Complaints', o.open], ['pickups', 'Pickups', o.pickupsActive], ['sales', 'Recyclables', o.salesBooked], ['callbacks', 'Call-backs', o.callbacksOpen], ['spots', 'Map places', o.yellow], ['route', 'Route & alerts', o.missedAlerts], ['demo', 'Demo tools', '']];
  return `<nav class="sx-tabs" aria-label="Staff sections">${T.map(([k, l, n]) => `<button type="button" class="${Z.tab === k ? 'on' : ''}" data-sx="tab" data-v="${k}"${Z.tab === k ? ' aria-current="page"' : ''}>${l}${n ? `<span class="sx-n">${esc(n)}</span>` : ''}</button>`).join('')}</nav>`;
}
function body(){
  const s = Z.snap;
  const err = Z.err ? `<p class="sx-err sx-bar">${esc(Z.err)} <button type="button" class="sx-link" data-sx="dismiss">Dismiss</button></p>` : '';
  if (!s) return err + `<p class="sx-note">${spin()} Loading…</p>`;
  const v = {overview, complaints, pickups, sales, callbacks, spotsView, routeView, demo}[Z.tab === 'spots' ? 'spotsView' : Z.tab === 'route' ? 'routeView' : Z.tab];
  return err + (v ? v(s) : '');
}

function overview(s){
  const o = s.overview;
  const K = [['Open complaints', o.open, 'flag', 'complaints'], ['New today', o.newToday, 'clock', 'complaints'], ['In 7-day clean check', o.inCheck, 'check', 'complaints'],
    ['Watched spots', o.yellow, 'eye', 'spots'], ['Cleaned, no-dumping spots', o.red, 'map', 'spots'], ['Active pickups', o.pickupsActive, 'truck', 'pickups'],
    ['Kg collected (30 days)', Math.round(o.kgCollected), 'truck', 'pickups'], ['Recyclables to collect', o.salesBooked, 'recycle', 'sales'], ['Kg recycled', Math.round(o.kgRecycled), 'recycle', 'sales'],
    ['Open call-backs', o.callbacksOpen, 'phone', 'callbacks'], ['Missed-auto alerts today', o.missedAlerts, 'alert', 'route'], ['Citizens signed up', o.citizens, 'home', 'demo']];
  const open = s.complaints.filter(c => c.step < 3).sort((a, b) => a.filedAt - b.filedAt).slice(0, 5);
  const waitP = s.pickups.filter(p => p.status === 'finding' || p.status === 'scheduled').slice(0, 4);
  const cbs = s.callbacks.filter(c => c.status === 'open').slice(0, 4);
  return `<div class="sx-kpis">${K.map(([l, n, i, t]) => `<button type="button" class="sx-kpi" data-sx="tab" data-v="${t}"><span>${ic(i)}</span><b>${esc(n || 0)}</b><small>${l}</small></button>`).join('')}</div>
<h2 class="sx-h">Needs attention</h2>
<div class="sx-grid">${open.map(complaintCard).join('')}${waitP.map(pickupCard).join('')}${cbs.map(callbackCard).join('')}</div>
${open.length + waitP.length + cbs.length ? '' : `<p class="sx-note">${ic('check')} Nothing waiting. Citizen reports, bookings and call-back requests appear here as they come in.</p>`}`;
}

function complaintCard(c){
  const fam = c.cat === 'missed' ? 'missed' : 'std', nx = c.step < 3 ? NEXT[fam][c.step + 1] : null, key = 'c:' + c.id;
  const ev = Z.ev[c.id], sp = c.spotId && Z.snap.spots.find(x => x.id === c.spotId);
  const place = c.placeKey ? en(c.placeKey) : c.place;
  return `<article class="sx-card"><div class="sx-row"><span class="sx-id">${esc(c.id)}</span>${chip(stepName(c), stepCls(c.step))}</div>
<h3>${esc(en('cat_' + c.cat, c.cat))}</h3>
<p class="sx-line">${ic('map')}<span>${esc(place)}${sp && String(sp.name.en).toLowerCase() !== String(place).toLowerCase() ? ` <span class="sx-muted">(${esc(sp.name.en)})</span>` : ''}</span></p>
<p class="sx-muted">Filed ${esc(when(c.filedAt))} · ${esc(ago(c.filedAt))}${c.reporter && c.reporter.name ? ` · by ${esc(c.reporter.name)}, ${esc(phone(c.reporter.phone))}` : ''}</p>
${c.detailsKey ? `<p>${esc(c.details)}</p>` : c.details ? `<p>${esc(c.details)}</p>` : ''}
${c.ai && c.ai.summary ? `<div class="sx-ai">${ic('spark')}<div><b>AI photo check${c.ai.severity ? ' · ' + esc(c.ai.severity) + ' severity' : ''}</b><p>${esc(c.ai.summary)}</p></div></div>` : ''}
${c.proof || c.who ? (ev ? evidenceBox(ev) : btn(ic('eye') + (c.proof ? 'View ' + esc(c.proof) + ' and details' : 'View details'), 'evidence', `data-id="${esc(c.id)}"`, 'ghost sm', 'e:' + c.id)) : ''}
<details class="sx-tl"><summary>Timeline (${(c.events || []).length})</summary><ol>${(c.events || []).map(e => `<li><b>${esc(en(SEED.stepKeys(c.cat)[e.step]))}</b> <span class="sx-muted">${esc(when(e.at))} · ${esc(e.by)}</span>${e.note ? `<br>${esc(e.note)}` : ''}</li>`).join('')}</ol></details>
${nx ? `<div class="sx-actions">${inp('note:' + c.id, 'Note for the record (optional)')}${btn(ic('check') + nx, 'step', `data-id="${esc(c.id)}" data-v="${c.step + 1}"`, '', key)}</div>`
     : `<p class="sx-ok">${ic('check')} Resolved ${esc(ago(c.resolvedAt))}. 7-day clean check: day ${Math.min(7, Math.max(0, Math.floor((Date.now() - (c.resolvedAt || 0)) / 86400000)))} of 7.</p>`}</article>`;
}
function evidenceBox(ev){
  if (ev.loading) return `<p class="sx-note">${spin()} Opening…</p>`;
  if (ev.err) return `<p class="sx-err">${esc(ev.err)}</p>`;
  const who = ev.who ? (en('who_' + ev.who, ev.who)) : '';
  return `<div class="sx-ev"><p class="sx-muted">${ic('eye')} Officials only. Never shown in public.</p>${ev.url ? `<img src="${esc(ev.url)}" alt="Proof photo sent by the citizen">` : ev.video ? '<p>Video attached (kept on the citizen\'s phone in this demo).</p>' : ''}${who ? `<p><b>Who:</b> ${esc(who)}${ev.whoId ? ' · ' + esc(ev.whoId) : ''}</p>` : ''}</div>`;
}
function complaints(s){
  const F = Z.cf, list = s.complaints.filter(c => F === 'all' || (F === 'open' ? c.step < 3 : c.step === 3));
  return `<div class="sx-row sx-filters">${[['open', 'Open'], ['done', 'Resolved'], ['all', 'All']].map(([k, l]) => `<button type="button" class="sx-pill ${F === k ? 'on' : ''}" data-sx="cf" data-v="${k}">${l}</button>`).join('')}<span class="sx-muted">${list.length} shown · reports about a person or staff member never appear on the public map</span></div>
<div class="sx-grid">${list.map(complaintCard).join('') || '<p class="sx-note">No complaints here yet.</p>'}</div>`;
}

function pickupCard(p){
  const key = 'p:' + p.id, active = ['finding', 'scheduled', 'onway', 'arrived'].includes(p.status);
  const est = p.est || {};
  let acts = '';
  if (p.status === 'finding' || p.status === 'scheduled') acts += btn(ic('truck') + 'Assign driver', 'pickup', `data-id="${esc(p.id)}" data-v="assign"`, '', key);
  if (p.status === 'onway') acts += btn(ic('check') + 'Mark arrived', 'pickup', `data-id="${esc(p.id)}" data-v="arrive"`, '', key);
  if (['onway', 'arrived'].includes(p.status) || (p.status === 'done' && p.finalKg == null)) acts += inp('kg:' + p.id, 'Weighed kg', 'number', '110px') + btn('Confirm weight', 'weigh', `data-id="${esc(p.id)}"`, 'soft', key + 'w');
  if (active) acts += confirmBtn('Cancel', 'pickup-cancel', p.id, 'ghost');
  return `<article class="sx-card"><div class="sx-row"><span class="sx-id">${esc(p.id)}</span>${chip(PST[p.status] || p.status, p.status === 'done' ? 's3' : p.status === 'cancelled' ? 'off' : 's1')}</div>
<h3>${ic('truck')} ${esc(en('wt_' + p.type, p.type))} · about ${esc(est.kg)} kg <span class="sx-muted">(${esc(est.min)} to ${esc(est.max)} kg, ${est.src === 'ai' ? 'AI photo estimate' : 'size chosen'})</span></h3>
${(est.items || []).length ? `<p class="sx-tags">${est.items.map(x => chip(x)).join('')}</p>` : ''}
<p class="sx-line">${ic('home')}<span>${esc(p.addr)}</span></p>
<p class="sx-muted">${esc(p.name || 'Citizen')} · ${esc(phone(p.phone))} · ${esc(en('when_' + p.when, p.when))} · ${esc(en('veh_' + p.veh, p.veh))}${p.aiVeh ? ' (AI pick)' : ''} · booked ${esc(ago(p.createdAt))}</p>
<p>Price: <b>${p.finalPrice != null ? (p.finalPrice ? inr(p.finalPrice) : 'Free') + ' (weighed ' + esc(p.finalKg) + ' kg)' : p.price ? inr(p.price) + ' estimate' : 'Free'}</b> · handover code ${esc(p.otp)}${p.driver ? ` · driver ${esc(p.driver.name)}, ${esc(p.driver.vehicleNo)}` : ''}</p>
${p.photoId ? (Z.ev['ph:' + p.id] ? `<div class="sx-ev"><img src="${esc(Z.ev['ph:' + p.id])}" alt="Photo of the waste"></div>` : btn(ic('eye') + 'View photo', 'pickup-photo', `data-id="${esc(p.id)}" data-v="${esc(p.photoId)}"`, 'ghost sm')) : ''}
${acts ? `<div class="sx-actions">${acts}</div>` : ''}</article>`;
}
function pickups(s){
  const F = Z.pf, act = ['finding', 'scheduled', 'onway', 'arrived'];
  const list = s.pickups.filter(p => F === 'all' || (F === 'active' ? act.includes(p.status) : !act.includes(p.status)));
  return `<div class="sx-row sx-filters">${[['active', 'Active'], ['closed', 'Done and cancelled'], ['all', 'All']].map(([k, l]) => `<button type="button" class="sx-pill ${F === k ? 'on' : ''}" data-sx="pf" data-v="${k}">${l}</button>`).join('')}<span class="sx-muted">"Now" bookings get a driver automatically after a few seconds; staff can assign scheduled ones.</span></div>
<div class="sx-grid">${list.map(pickupCard).join('') || '<p class="sx-note">No bookings here.</p>'}</div>`;
}
function sales(s){
  return `<div class="sx-grid">${s.sales.map(x => {
    const key = 's:' + x.id, items = Object.keys(x.q || {}).filter(k => x.q[k] > 0).map(k => chip(en('rc_' + k, k) + ' ' + x.q[k] + ' kg')).join('');
    let acts = '';
    if (x.status === 'booked') acts = inp('skg:' + x.id, 'Weighed kg', 'number', '110px') + btn(ic('check') + 'Mark collected', 'sale', `data-id="${esc(x.id)}" data-v="collect"`, '', key);
    else if (x.status === 'collected') acts = btn(ic('recycle') + 'Mark paid by UPI', 'sale', `data-id="${esc(x.id)}" data-v="pay"`, '', key);
    return `<article class="sx-card"><div class="sx-row"><span class="sx-id">${esc(x.id)}</span>${chip(x.status === 'paid' ? 'Paid' : x.status === 'collected' ? 'Collected' : 'Booked', x.status === 'paid' ? 's3' : 's1')}</div>
<h3>${ic('recycle')} ${esc(x.finalKg != null ? x.finalKg : x.kg)} kg · ${esc(inr(x.finalAmt != null ? x.finalAmt : x.amt))}</h3><p class="sx-tags">${items}</p>
<p class="sx-muted">${esc(x.name || 'Citizen')}${x.phone ? ' · ' + esc(phone(x.phone)) : ''} · pickup ${esc(day(x.slot))}, 9 to 11 AM</p>${x.addr ? `<p class="sx-line">${ic('home')}<span>${esc(x.addr)}</span></p>` : ''}
${acts ? `<div class="sx-actions">${acts}</div>` : ''}</article>`;
  }).join('') || '<p class="sx-note">No recyclable pickups booked yet.</p>'}</div>`;
}
function callbackCard(c){
  const key = 'cb:' + c.id;
  return `<article class="sx-card"><div class="sx-row"><span class="sx-id">${esc(c.id)}</span>${chip(c.status === 'open' ? 'Call needed' : 'Called', c.status === 'open' ? 'warn' : 's3')}${chip((c.urgency || 'medium') + ' urgency', c.urgency === 'high' ? 'warn' : '')}</div>
<h3>${ic('phone')} ${esc(c.name || 'Citizen')} · ${esc(phone(c.phone))}</h3>
<p class="sx-muted">${esc(CBC[c.cat] || c.cat)}${c.dept ? ' · ' + esc(c.dept) : ''} · ${esc(c.street || '')} · ${esc(ago(c.createdAt))}${c.ai ? ' · sorted by AI' : ''}</p>
${c.ai && c.summary ? `<p><b>${esc(c.summary)}</b></p>` : ''}<blockquote class="sx-quote">${esc(c.text)}</blockquote>${c.advice ? `<p class="sx-muted">Advice given: ${esc(c.advice)}</p>` : ''}
${c.status === 'open' ? `<div class="sx-actions">${inp('cbn:' + c.id, 'What was agreed on the call')}${btn(ic('check') + 'Mark called', 'callback', `data-id="${esc(c.id)}"`, '', key)}</div>` : c.note ? `<p class="sx-ok">${ic('check')} ${esc(c.note)}</p>` : ''}</article>`;
}
function callbacks(s){ return `<div class="sx-grid">${s.callbacks.map(callbackCard).join('') || '<p class="sx-note">No call-back requests yet.</p>'}</div>`; }

function bars(r7){ const mx = Math.max(1, ...r7); return `<span class="sx-bars" role="img" aria-label="${r7.reduce((a, b) => a + b, 0)} reports in 7 days">${r7.map(v => `<i style="height:${Math.max(8, v / mx * 100)}%"></i>`).join('')}</span>`; }
function spotsView(s){
  return `<p class="sx-muted sx-pad">Colours shown to citizens: green = give waste here, red = cleaned and no dumping, yellow = watched. A red spot turns yellow by itself after ${SEED.RED_TO_YELLOW_AT} new reports in 7 days.</p>
<div class="sx-grid">${s.spots.map(p => {
    const a = Z.ai[p.id], n = (p.r7 || []).reduce((x, y) => x + y, 0), key = 'sp:' + p.id;
    return `<article class="sx-card"><div class="sx-row"><span class="dot ${p.k === 'g' || p.k === 'r' || p.k === 'y' ? p.k : 'y'} lg"></span><h3 class="grow">${esc(p.name.en)}</h3>${p.k !== 'g' ? bars(p.r7 || []) : ''}</div>
<p class="sx-muted">${esc(KIND[p.k])}${p.k !== 'g' ? ' · ' + n + (n === 1 ? ' report' : ' reports') + ' in 7 days' : ''}${p.cleanedAt ? ' · cleaned ' + esc(ago(p.cleanedAt)) : ''}</p>
${p.facts ? `<p><b>Local facts:</b> ${esc(p.facts)}</p>` : ''}
${(p.rep || []).length ? `<details class="sx-tl"><summary>Latest reports</summary><ol>${p.rep.slice().reverse().slice(0, 6).map(r => `<li>${esc(r)}</li>`).join('')}</ol></details>` : ''}
${p.k !== 'g' ? (a ? (a.loading ? `<p class="sx-note">${spin()} Finding the cause…</p>` : a.err ? `<p class="sx-err">${esc(a.err)}</p>` : `<div class="sx-ai">${ic('spark')}<div><b>Why it keeps coming back (${esc(a.confidence)} confidence)</b><p><b>Pattern:</b> ${esc(a.pattern)}</p><p><b>Cause:</b> ${esc(a.cause)}</p><p><b>Fix:</b> ${esc(a.fix)}</p></div></div>`) : btn(ic('spark') + 'Find the cause with AI', 'spot-ai', `data-id="${esc(p.id)}"`, 'ghost sm')) : ''}
<div class="sx-actions sx-seg">${[['g', 'Green'], ['r', 'Red: cleaned'], ['y', 'Yellow: watch']].map(([k, l]) => `<button type="button" class="${p.k === k ? 'on' : ''}" data-sx="spot" data-id="${esc(p.id)}" data-v="${k}"${Z.busy[key] ? ' disabled' : ''}><span class="dot ${k}"></span>${l}</button>`).join('')}</div></article>`;
  }).join('') || `<p class="sx-note">No map places in the database yet. Open <b>Demo tools</b> and load the demo data.</p>`}</div>`;
}
function routeInfo(r){
  if (!r || !r.startedAt || r.day !== SEED.dayKey(Date.now())) return {state: 'not', p: 0};
  const p = Math.min(1, (Date.now() - r.startedAt) / (r.durMs || SEED.ROUTE_MS));
  return {state: p >= 1 ? 'done' : 'run', p};
}
function routeView(s){
  const ri = routeInfo(s.route), r = s.route;
  return `<div class="sx-grid"><article class="sx-card"><h3>${ic('truck')} Today's door-to-door route</h3>
<p class="sx-muted">${esc(SEED.ROUTE_VEHICLE.vehicleNo)} · driver ${esc(SEED.ROUTE_VEHICLE.driver)} · usual slot ${esc(SEED.WARD.slot)}</p>
<div class="sx-prog" id="sx-prog"><i style="width:${Math.round(ri.p * 100)}%"></i></div>
<p id="sx-route-t">${ri.state === 'not' ? 'Not started yet today.' : ri.state === 'run' ? `On the road: ${Math.round(ri.p * 100)}% of the route done. Citizens get a start alert and a 5-minute alert by app, SMS or call, as each one chose.` : `Finished ${esc(ago(r.startedAt + (r.durMs || SEED.ROUTE_MS)))}.`}</p>
${ri.state === 'run' ? '' : btn(ic('truck') + (ri.state === 'done' ? 'Run the route again (demo)' : "Start today's route"), 'route', '', '', 'route')}
<p class="sx-muted">Demo: the morning route plays in 90 seconds. In production the position comes from the vehicle's GPS tracker.</p></article>
<article class="sx-card"><h3>${ic('alert')} "The auto didn't come" alerts today</h3>
${s.alerts.length ? `<ul class="sx-list">${s.alerts.map(a => `<li><b>${esc(a.street)}</b> · ${esc(when(a.at))}${a.complaintId ? ` · complaint <button type="button" class="sx-link" data-sx="goto-c" data-id="${esc(a.complaintId)}">${esc(a.complaintId)}</button>` : ''}</li>`).join('')}</ul>` : '<p class="sx-muted">None today. When 3 homes on one street report it, the contractor is alerted here and a complaint is opened automatically.</p>'}</article></div>`;
}
function confirmBtn(label, a, id, cls){
  const k = a + ':' + (id || '');
  return Z.confirm === k ? `<button type="button" class="sx-btn warn ${cls === 'ghost' ? 'sm' : ''}" data-sx="${a}" data-id="${esc(id || '')}" data-ok="1">Click again to confirm</button>` : `<button type="button" class="sx-btn ${cls || ''} ${cls === 'ghost' ? 'sm' : ''}" data-sx="ask" data-v="${esc(k)}">${label}</button>`;
}
function demo(s){
  return `<div class="sx-grid"><article class="sx-card"><h3>${ic('db')} Backend</h3><p><b>${esc(DATA.label)}</b></p>
<p class="sx-muted">${DATA.mode === 'claude' ? 'Data is kept in this page\'s Claude database and shared live by everyone who has the page open. Photos go to the page\'s private file storage.' : DATA.mode === 'server' ? 'Data is kept by the KasaTrace Node.js server in its SQLite database (server/data/kasatrace.db). Photos are stored on the server, and changes reach phones live.' : 'Data is kept in this browser only. Open the citizen app in another tab of the same browser to see changes arrive there.'}</p>
<p class="sx-muted">${s.overview.citizens} citizens · ${s.complaints.length} complaints · ${s.pickups.length} pickups · ${s.sales.length} recyclable bookings · ${s.callbacks.length} call-backs</p></article>
<article class="sx-card"><h3>${ic('map')} Demo data</h3><p class="sx-muted">Reload the 8 sample places on the map and their last 7 days of reports. Today's route and missed-auto alerts are cleared. Citizens' own complaints and bookings are kept.</p>
${confirmBtn('Reload map demo data', 'reset-map', '', 'soft')}
<p class="sx-muted">Erase all activity: every complaint, booking, sale, call-back, notification and photo. Accounts are kept.</p>${confirmBtn('Erase all activity', 'reset-all', '', 'ghost')}</article></div>`;
}

/* ---------- drawing ---------- */
function render(){
  const root = document.getElementById('staff'); if (!root || !Z.on) return;
  const a = document.activeElement;
  if (a && root.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName) && root.firstChild){ Z.pending = true; return; }
  const y = window.scrollY;
  root.innerHTML = head() + (Z.who ? tabs() + `<main class="sx-main" id="sx-main">${body()}</main>` : loginView());
  window.scrollTo(0, y);
}
function live(){
  if (!Z.on || Z.tab !== 'route' || !Z.snap) return;
  const ri = routeInfo(Z.snap.route), bar = document.querySelector('#sx-prog i'), t = document.getElementById('sx-route-t');
  if (bar) bar.style.width = Math.round(ri.p * 100) + '%';
  if (t && ri.state === 'run') t.textContent = 'On the road: ' + Math.round(ri.p * 100) + '% of the route done. Citizens get a start alert and a 5-minute alert by app, SMS or call, as each one chose.';
  if (ri.state === 'done' && !Z.routeDone){ Z.routeDone = true; render(); }
}

/* ---------- events ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-sx]'); if (!el || !Z.on) return;
  const a = el.dataset.sx, id = el.dataset.id, v = el.dataset.v;
  switch (a){
    case 'tab': Z.tab = v; Z.err = ''; render(); window.scrollTo(0, 0); break;
    case 'cf': Z.cf = v; render(); break;
    case 'pf': Z.pf = v; render(); break;
    case 'dismiss': Z.err = ''; render(); break;
    case 'ask': Z.confirm = v; render(); setTimeout(() => { if (Z.confirm === v){ Z.confirm = ''; render(); } }, 6000); break;
    case 'logout': DATA.call('staffLogout').catch(() => {}); Z.who = null; stop(); render(); break;
    case 'step': act('staffSetStep', [id, +v, Z.inp['note:' + id] || ''], 'c:' + id).then(() => { delete Z.inp['note:' + id]; }); break;
    case 'evidence': (async () => {
      Z.ev[id] = {loading: true}; render();
      try { const r = await DATA.call('staffEvidence', id); Z.ev[id] = {who: r.who, whoId: r.whoId, video: r.video, url: r.photo || ''}; }
      catch (x){ Z.ev[id] = {err: (x && x.message) || 'Could not open the evidence.'}; }
      render();
    })(); break;
    case 'pickup': act('staffPickup', [id, v], 'p:' + id); break;
    case 'weigh': { const kg = parseFloat(Z.inp['kg:' + id]); if (!(kg > 0)){ Z.err = 'Enter the weighed kg first.'; render(); break; } act('staffPickup', [id, 'weigh', kg], 'p:' + id + 'w'); break; }
    case 'pickup-cancel': if (el.dataset.ok) act('staffPickup', [id, 'cancel'], 'p:' + id); break;
    case 'pickup-photo': (async () => { try { const u = DATA.mode === 'server' ? '/api/staff/photos/' + encodeURIComponent(v) : await DATA.api.store.photoUrl(v); Z.ev['ph:' + id] = u || ''; } catch (x) {} render(); })(); break;
    case 'sale': act('staffSale', [id, v, v === 'collect' ? (parseFloat(Z.inp['skg:' + id]) || undefined) : undefined], 's:' + id); break;
    case 'callback': act('staffCallback', [id, Z.inp['cbn:' + id] || ''], 'cb:' + id); break;
    case 'spot': act('staffSetSpot', [id, v, v === 'r'], 'sp:' + id); break;
    case 'spot-ai': (async () => {
      const s = Z.snap.spots.find(x => x.id === id); if (!s) return;
      Z.ai[id] = {loading: true}; render();
      try { const o = await spotAI(s); Z.ai[id] = {pattern: String(o.pattern || ''), cause: String(o.cause || ''), fix: String(o.fix || ''), confidence: ['low', 'medium', 'high'].includes(o.confidence) ? o.confidence : 'medium'}; }
      catch (x){ Z.ai[id] = {err: x && x.code === 'na' ? 'AI is not available here. On the server, add ANTHROPIC_API_KEY to .env.' : 'The AI could not answer. Try again.'}; }
      render();
    })(); break;
    case 'route': Z.routeDone = false; act('staffStartRoute', [], 'route'); break;
    case 'goto-c': Z.tab = 'complaints'; Z.cf = 'all'; render(); setTimeout(() => { const n = [...document.querySelectorAll('.sx-id')].find(x => x.textContent === id); if (n) n.scrollIntoView({block: 'center'}); }, 50); break;
    case 'reset-map': if (el.dataset.ok) act('staffResetDemo', ['map'], 'reset'); break;
    case 'reset-all': if (el.dataset.ok) act('staffResetDemo', ['all'], 'reset'); break;
  }
});
document.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset && el.dataset.in) Z.inp[el.dataset.in] = el.value;
  if (el.dataset && el.dataset.login) Z.login[el.dataset.login] = el.value;
});
document.addEventListener('focusout', () => { if (Z.pending) setTimeout(() => { const a = document.activeElement; if (Z.pending && !(a && /^(INPUT|TEXTAREA)$/.test(a.tagName))){ Z.pending = false; render(); } }, 150); });
document.addEventListener('submit', async e => {
  if (!e.target.dataset || e.target.dataset.sxform !== 'login') return;
  e.preventDefault();
  try { const r = await DATA.call('staffLogin', Z.login.id, Z.login.pin); Z.who = r.staff; Z.login.err = ''; Z.login.pin = ''; render(); begin(); }
  catch (x){ Z.login.err = (x && x.message) || 'Wrong staff ID or PIN.'; render(); }
}, true);
window.addEventListener('hashchange', route);
route();
})();
