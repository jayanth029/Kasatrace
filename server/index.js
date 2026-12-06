/* KasaTrace server.
   Node.js 22.13+ only, no npm packages: node:http + node:sqlite.
   Start with:  npm start   (or: node server/index.js)
   Citizens: http://localhost:8080      Staff: http://localhost:8080/#staff
   Share it with phones over a free public link:  cloudflared tunnel --url http://localhost:8080 */
'use strict';
process.env.TZ = process.env.TZ || 'Asia/Kolkata';   // days, routes and "today" follow Bengaluru time
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
loadEnv(path.join(ROOT, '.env'));

const SEED = require('../shared/seed.js');
const {createService, KTError} = require('../shared/service.js');
const {openStore} = require('./store-sqlite.js');
const {createAI} = require('./ai.js');

const CFG = {
  port: +(process.env.PORT || 8080),
  host: process.env.HOST || '0.0.0.0',
  dbFile: process.env.KT_DB_FILE || path.join(__dirname, 'data', 'kasatrace.db'),
  uploads: process.env.KT_UPLOADS || path.join(__dirname, 'data', 'uploads'),
  otp: process.env.KT_OTP || process.env.KT_DEMO_OTP || '1234',
  staffPin: process.env.KT_STAFF_PIN || '',
  aiKey: process.env.ANTHROPIC_API_KEY || '',
  aiModel: process.env.KT_AI_MODEL || 'claude-sonnet-5-5',
  aiBase: process.env.KT_AI_BASE_URL || 'https://api.anthropic.com',
  aiPerHour: +(process.env.KT_AI_PER_HOUR || 60),
  secure: process.env.KT_SECURE_COOKIES === 'on'
};
if (CFG.staffPin) SEED.STAFF[0].pin = CFG.staffPin;   // the first officer's PIN, used only when the database is new

function loadEnv(file){
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)){
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] == null) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}

/* ---------- PINs: scrypt with a random salt ---------- */
const pins = {
  async hash(pin){ const salt = crypto.randomBytes(12).toString('hex'); return 'scrypt:' + salt + ':' + crypto.scryptSync(String(pin), salt, 32).toString('hex'); },
  async check(pin, stored){
    const [kind, salt, h] = String(stored || '').split(':');
    if (kind !== 'scrypt' || !salt || !h) return false;
    const a = Buffer.from(h, 'hex'), b = crypto.scryptSync(String(pin), salt, 32);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
};

/* ---------- storage, service, AI ---------- */
const store = openStore({file: CFG.dbFile, uploads: CFG.uploads});
const hub = createHub();
const svc = createService(store, {pins, emit: (topic, p) => hub.publish(topic, p || {})});
const ai = createAI({apiKey: CFG.aiKey, model: CFG.aiModel, baseUrl: CFG.aiBase});
const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');

/* ---------- live updates: Server-Sent Events, plus a change feed for links that buffer streams ---------- */
function createHub(){
  const clients = new Set();
  const PUBLIC = ['route', 'spots', 'map', 'missed', 'fleet'];
  const log = []; let seq = 0;
  setInterval(() => { for (const c of clients) c.res.write(': ping\n\n'); }, 25000).unref();
  const relevant = (e, who) => who.staff || PUBLIC.includes(e.topic) || (e.uid && e.uid === who.uid);
  return {
    add(res, who){ const c = {res, who}; clients.add(c); return () => clients.delete(c); },
    publish(topic, p){
      const e = {seq: ++seq, topic, uid: p.uid || null};
      log.push(e); if (log.length > 500) log.shift();
      const msg = 'data: ' + JSON.stringify({topic, uid: e.uid, seq: e.seq}) + '\n\n';
      for (const c of clients) if (relevant(e, c.who)) c.res.write(msg);
    },
    since(n, who){ return {seq, topics: [...new Set(log.filter(e => e.seq > n && relevant(e, who)).map(e => e.topic))]}; },
    size: () => clients.size
  };
}

/* ---------- HTTP helpers ---------- */
const TILES = 'https://tile.openstreetmap.org https://*.tile.openstreetmap.org';
const SEC_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(self)',
  'Content-Security-Policy': `default-src 'self'; img-src 'self' blob: data: ${TILES}; media-src 'self' blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; script-src 'self'; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'`
};
function send(res, status, body, headers){
  const h = Object.assign({}, SEC_HEADERS, headers || {});
  if (body !== undefined && !(Buffer.isBuffer(body)) && typeof body !== 'string'){ body = JSON.stringify(body); h['Content-Type'] = 'application/json; charset=utf-8'; h['Cache-Control'] = 'no-store'; }
  res.writeHead(status, h); res.end(body);
}
function cookies(req){ const o = {}; String(req.headers.cookie || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); }); return o; }
function setCookie(req, res, name, value, maxAgeSec){
  const secure = CFG.secure || String(req.headers['x-forwarded-proto'] || '').includes('https');
  const c = `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}` + (secure ? '; Secure' : '');
  const prev = res.getHeader('Set-Cookie'); res.setHeader('Set-Cookie', prev ? [].concat(prev, c) : c);
}
function readBody(req, limit){
  return new Promise((resolve, reject) => {
    let n = 0; const chunks = [];
    req.on('data', d => { n += d.length; if (n > limit){ reject(new KTError('too_big', 'That upload is too large.', 413)); req.destroy(); } else chunks.push(d); });
    req.on('end', () => { if (!n) return resolve({}); try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { reject(new KTError('bad_json', 'Bad request body.', 400)); } });
    req.on('error', reject);
  });
}
const SESSION_DAYS = 30;
function citizenOf(req){ const t = cookies(req).kt_citizen; if (!t) return null; const s = store.sessionGet(sha(t), 'citizen'); return s ? {uid: s.subject_id, token: t} : null; }
async function staffOf(req){
  const t = cookies(req).kt_staff; if (!t) return null;
  const s = store.sessionGet(sha(t), 'staff'); if (!s) return null;
  const who = await store.getStaff(s.subject_id);
  return who && who.active ? {staffId: who.id, role: who.role, token: t} : null;
}
function newSession(req, res, kind, subject){
  const token = crypto.randomBytes(32).toString('base64url');
  store.sessionPut(sha(token), kind, subject, SESSION_DAYS * 86400000);
  setCookie(req, res, kind === 'staff' ? 'kt_staff' : 'kt_citizen', token, SESSION_DAYS * 86400);
}
function aiGate(subject){
  if (!ai.enabled) throw new KTError('na', 'AI is not set up on this server.', 503);
  if (store.aiCount(subject, Date.now() - 3600000) >= CFG.aiPerHour) throw new KTError('busy', 'Too many AI requests. Try again later.', 429);
}

/* ---------- routes ---------- */
const routes = [];
const route = (method, pattern, auth, fn) => routes.push({method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), auth, fn});

route('GET', '/api/health', null, async () => ({app: 'kasatrace', ok: true, version: 3, mode: 'server', db: 'sqlite', ai: ai.enabled, model: ai.enabled ? ai.model : null}));

/* citizen login (code 1234 until an SMS provider is connected) */
route('POST', '/api/auth/otp', null, async (b) => {
  const phone = String(b.phone || '').replace(/\D/g, '').slice(-10);
  if (phone.length !== 10) throw new KTError('phone', 'Enter a 10-digit mobile number.');
  store.otpPut(phone, sha(phone + ':' + CFG.otp), Date.now() + 10 * 60000);
  return {sent: true};
});
route('POST', '/api/auth/verify', null, async (b, req, res) => {
  const phone = String(b.phone || '').replace(/\D/g, '').slice(-10), otp = String(b.otp || '').trim();
  const row = store.otpGet(phone);
  if (!row || row.expires_at < Date.now()) throw new KTError('otp_expired', 'The code has expired. Ask for a new one.');
  if (row.attempts >= 5) throw new KTError('otp_locked', 'Too many tries. Ask for a new code.', 429);
  if (sha(phone + ':' + otp) !== row.code_hash){ store.otpTry(phone); throw new KTError('otp_wrong', 'That code is not right.'); }
  store.otpDel(phone);
  const r = await svc.signIn({phone});
  newSession(req, res, 'citizen', r.user.id);
  return r;
});
route('POST', '/api/auth/logout', null, async (b, req, res) => {
  const c = citizenOf(req); if (c) store.sessionDel(sha(c.token));
  setCookie(req, res, 'kt_citizen', '', 0);
  return {ok: true};
});

/* citizen API */
const C = (method, pattern, fn) => route(method, pattern, 'citizen', fn);
C('GET', '/api/me/bootstrap', (b, req, res, ctx) => svc.bootstrap(ctx));
C('GET', '/api/me/track', (b, req, res, ctx) => svc.myTracking(ctx));
C('PATCH', '/api/me', (b, req, res, ctx) => svc.saveProfile(ctx, b));
C('PATCH', '/api/me/prefs', (b, req, res, ctx) => svc.savePrefs(ctx, b));
C('POST', '/api/me/verify', (b, req, res, ctx) => svc.submitVerification(ctx, b));
C('POST', '/api/complaints', (b, req, res, ctx) => svc.fileComplaint(ctx, b));
C('POST', '/api/missed', (b, req, res, ctx) => svc.reportMissed(ctx, b));
C('POST', '/api/notifications', (b, req, res, ctx) => svc.addNotif(ctx, b));
C('POST', '/api/notifications/read', (b, req, res, ctx) => svc.markNotifsRead(ctx));
C('POST', '/api/pickups', (b, req, res, ctx) => svc.bookPickup(ctx, b));
C('POST', '/api/pickups/:id/cancel', (b, req, res, ctx, p) => svc.cancelPickup(ctx, {id: p.id}));
C('POST', '/api/pickups/:id/handover', (b, req, res, ctx, p) => svc.handoverPickup(ctx, {id: p.id}));
C('POST', '/api/sales', (b, req, res, ctx) => svc.bookSale(ctx, b));
C('POST', '/api/callbacks', (b, req, res, ctx) => svc.requestCallback(ctx, b));
route('GET', '/api/map', null, async () => svc.publicMap());

/* AI (only with ANTHROPIC_API_KEY) */
const AIK = {photo: 1, weigh: 1, spot: 1, callback: 1, chat: 1};
route('POST', '/api/ai/:kind', 'any', async (b, req, res, ctx, p) => {
  if (!AIK[p.kind]) throw new KTError('not_found', 'Not found.', 404);
  const who = ctx.uid || ('staff:' + ctx.staffId);
  aiGate(who);
  const t0 = Date.now();
  try {
    const out = p.kind === 'spot' ? await ai.spot(await svc.spotContext(ctx, {id: b.id}), b) : await ai[p.kind](b);
    store.aiLog(p.kind, who, true, Date.now() - t0);
    return out;
  } catch (e) { store.aiLog(p.kind, who, false, Date.now() - t0); throw e; }
});

/* staff */
route('POST', '/api/staff/login', null, async (b, req, res) => {
  let s;
  try { s = await svc.staffSignIn({id: b.id, pin: b.pin}); }
  catch (e) { await new Promise(r => setTimeout(r, 400)); throw e; }
  newSession(req, res, 'staff', s.id);
  return {staff: s};
});
route('POST', '/api/staff/logout', null, async (b, req, res) => { const s = await staffOf(req); if (s) store.sessionDel(sha(s.token)); setCookie(req, res, 'kt_staff', '', 0); return {ok: true}; });
const S = (method, pattern, fn) => route(method, pattern, 'staff', fn);
const withId = (b, p) => Object.assign({}, b, p);
S('GET', '/api/staff/me', (b, req, res, ctx) => svc.staffMe(ctx).then(staff => ({staff})));
S('POST', '/api/staff/me/pin', (b, req, res, ctx) => svc.staffChangePin(ctx, b));
S('GET', '/api/staff/snapshot', (b, req, res, ctx) => svc.staffSnapshot(ctx));
S('GET', '/api/staff/fleet', (b, req, res, ctx) => svc.staffFleet(ctx));
S('GET', '/api/staff/citizens', (b, req, res, ctx) => svc.staffCitizens(ctx, {q: req.query.get('q') || '', status: req.query.get('status') || ''}));
S('GET', '/api/staff/citizens/:uid/id-photo', (b, req, res, ctx, p) => svc.staffIdPhoto(ctx, p));
S('POST', '/api/staff/citizens/:uid/verify', (b, req, res, ctx, p) => svc.staffVerify(ctx, withId(b, p)));
S('GET', '/api/staff/complaints/:id/evidence', (b, req, res, ctx, p) => svc.staffEvidence(ctx, p));
S('POST', '/api/staff/complaints', (b, req, res, ctx) => svc.staffFileForCaller(ctx, b));
S('POST', '/api/staff/complaints/:id/step', (b, req, res, ctx, p) => svc.staffSetStep(ctx, withId(b, p)));
S('POST', '/api/staff/complaints/:id/assign', (b, req, res, ctx, p) => svc.staffAssign(ctx, withId(b, p)));
S('POST', '/api/staff/spots', (b, req, res, ctx) => svc.staffSaveSpot(ctx, b));
S('PUT', '/api/staff/spots/:id', (b, req, res, ctx, p) => svc.staffSaveSpot(ctx, withId(b, p)));
S('DELETE', '/api/staff/spots/:id', (b, req, res, ctx, p) => svc.staffDeleteSpot(ctx, p));
S('POST', '/api/staff/spots/:id', (b, req, res, ctx, p) => svc.staffSetSpot(ctx, withId(b, p)));
S('POST', '/api/staff/pickups/:id/:action', (b, req, res, ctx, p) => svc.staffPickup(ctx, withId(b, p)));
S('POST', '/api/staff/sales/:id/:action', (b, req, res, ctx, p) => svc.staffSale(ctx, withId(b, p)));
S('POST', '/api/staff/callbacks/:id/close', (b, req, res, ctx, p) => svc.staffCallback(ctx, withId(b, p)));
S('POST', '/api/staff/vehicles', (b, req, res, ctx) => svc.staffSaveVehicle(ctx, b));
S('DELETE', '/api/staff/vehicles/:vehicleNo', (b, req, res, ctx, p) => svc.staffDeleteVehicle(ctx, p));
S('POST', '/api/staff/vehicles/:vehicleNo/status', (b, req, res, ctx, p) => svc.staffVehicleStatus(ctx, withId(b, p)));
S('POST', '/api/staff/routes', (b, req, res, ctx) => svc.staffSaveRoute(ctx, b));
S('DELETE', '/api/staff/routes/:id', (b, req, res, ctx, p) => svc.staffDeleteRoute(ctx, p));
S('POST', '/api/staff/routes/:routeId/vehicle', (b, req, res, ctx, p) => svc.staffReplaceVehicle(ctx, withId(b, p)));
S('POST', '/api/staff/routes/:routeId/trail', (b, req, res, ctx, p) => svc.staffTrailToPath(ctx, p));
S('POST', '/api/staff/gps', (b, req, res, ctx) => svc.driverGps(ctx, b));
S('POST', '/api/staff/run/:action', (b, req, res, ctx, p) => svc.driverRun(ctx, p));
S('POST', '/api/staff/staff', (b, req, res, ctx) => svc.staffSaveStaff(ctx, b));
S('POST', '/api/staff/notices', (b, req, res, ctx) => svc.staffNotice(ctx, b));
S('POST', '/api/staff/settings', (b, req, res, ctx) => svc.staffSettings(ctx, b));
S('POST', '/api/staff/rates', (b, req, res, ctx) => svc.staffRates(ctx, b));
S('POST', '/api/staff/reset', (b, req, res, ctx) => svc.staffResetData(ctx, b));
S('GET', '/api/staff/photos/:id', (b, req, res, ctx, p) => {
  const f = store.photoFile(p.id);
  if (!f || !fs.existsSync(f.file)) throw new KTError('not_found', 'Photo not found.', 404);
  if (f.kind === 'id' && !['officer', 'agent'].includes(ctx.role)) throw new KTError('role', 'Only officers and call-centre agents see ID proofs.', 403);
  if (ctx.role === 'driver' && f.kind !== 'pickup') throw new KTError('role', 'Not available to drivers.', 403);
  send(res, 200, fs.readFileSync(f.file), {'Content-Type': f.mime, 'Cache-Control': 'private, max-age=3600'});
  return undefined;
});
S('GET', '/api/staff/stats', () => ({db: store.stats(), streams: hub.size(), ai: ai.enabled}));

/* live updates */
route('GET', '/api/stream', 'any', async (b, req, res, ctx) => {
  res.writeHead(200, Object.assign({}, SEC_HEADERS, {'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no'}));
  res.write('retry: 3000\n\ndata: {"topic":"hello"}\n\n');
  const off = hub.add(res, {uid: ctx.uid || null, staff: !!ctx.staff});
  req.on('close', off);
  return undefined;
});
route('GET', '/api/changes', 'any', async (b, req, res, ctx) => hub.since(+(req.query.get('since') || 0), {uid: ctx.uid || null, staff: !!ctx.staff}));

/* ---------- static files (the website itself) ---------- */
const STATIC = new Map();
(function indexStatic(){
  const types = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json'};
  const add = (rel) => { const ext = path.extname(rel); if (types[ext]) STATIC.set('/' + rel.split(path.sep).join('/'), {file: path.join(ROOT, rel), type: types[ext]}); };
  fs.readdirSync(ROOT).forEach(f => { if (fs.statSync(path.join(ROOT, f)).isFile()) add(f); });
  fs.readdirSync(path.join(ROOT, 'shared')).forEach(f => add(path.join('shared', f)));
})();

async function handle(req, res){
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  req.query = url.searchParams;
  if (!p.startsWith('/api/')){
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    if (p === '/admin' || p === '/staff') return send(res, 302, '', {Location: '/#staff'});
    const f = STATIC.get(p === '/' ? '/index.html' : p);
    if (!f) return send(res, 404, 'Not found', {'Content-Type': 'text/plain'});
    return send(res, 200, fs.readFileSync(f.file), {'Content-Type': f.type, 'Cache-Control': 'no-cache'});
  }
  for (const r of routes){
    if (r.method !== req.method) continue;
    const m = r.re.exec(p); if (!m) continue;
    try {
      const ctx = {};
      if (r.auth){
        const c = citizenOf(req), s = await staffOf(req);
        if (c) ctx.uid = c.uid;
        if (s){ ctx.staff = true; ctx.staffId = s.staffId; ctx.role = s.role; }
        if (r.auth === 'citizen' && !ctx.uid) throw new KTError('auth', 'Please log in.', 401);
        if (r.auth === 'staff'){ if (!ctx.staff) throw new KTError('staff_only', 'Staff login needed.', 401); delete ctx.uid; }
        if (r.auth === 'any' && !ctx.uid && !ctx.staff) throw new KTError('auth', 'Please log in.', 401);
      }
      if (req.method !== 'GET' && req.method !== 'DELETE' && !/^application\/json/.test(req.headers['content-type'] || '') && req.headers['content-length'] !== '0' && req.headers['content-length'] != null)
        throw new KTError('content_type', 'Send JSON.', 415);
      const body = req.method === 'GET' || req.method === 'DELETE' ? {} : await readBody(req, 10 * 1024 * 1024);
      const params = Object.assign({}, m.groups || {});
      Object.keys(params).forEach(k => { params[k] = decodeURIComponent(params[k]); });
      const out = await r.fn(body, req, res, ctx, params);
      if (out !== undefined && !res.headersSent) send(res, 200, out);
    } catch (e) {
      if (res.headersSent) return;
      const known = e instanceof KTError;
      if (!known) console.error('[error]', req.method, p, e);
      send(res, known ? e.status : 500, {error: {code: known ? e.code : 'server', message: known ? e.message : 'Something went wrong on the server.'}});
    }
    return;
  }
  send(res, 404, {error: {code: 'not_found', message: 'No such API route.'}});
}

/* ---------- start ---------- */
async function start(){
  await svc.ensureSeeded();
  let ticking = false;
  setInterval(() => { if (ticking) return; ticking = true; svc.tick({}).catch(e => console.error('[tick]', e.message)).finally(() => { ticking = false; }); }, 1500).unref();
  setInterval(() => store.sessionsPrune(), 3600000).unref();
  const server = http.createServer((req, res) => { handle(req, res).catch(e => { console.error(e); try { send(res, 500, {error: {code: 'server'}}); } catch (x) {} }); });
  server.listen(CFG.port, CFG.host, () => {
    console.log(`KasaTrace is running`);
    console.log(`  Citizens:   http://localhost:${CFG.port}`);
    console.log(`  Staff:      http://localhost:${CFG.port}/#staff   (first login: staff ID "admin", PIN ${CFG.staffPin ? '(from KT_STAFF_PIN)' : '4321'}; change it after logging in)`);
    console.log(`  Database:   ${path.relative(ROOT, CFG.dbFile)} (SQLite)`);
    console.log(`  AI:         ${ai.enabled ? 'on, model ' + ai.model : 'off (set ANTHROPIC_API_KEY in .env to turn it on)'}`);
    console.log(`  Phones:     run  cloudflared tunnel --url http://localhost:${CFG.port}  and share the https link it prints`);
  });
  const stop = () => { server.close(); store.close(); process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
  return server;
}
if (require.main === module) start();
module.exports = {start, handle, store, svc, CFG};
