/* KasaTrace storage on SQLite (Node's built-in node:sqlite, no packages needed). */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {DatabaseSync} = require('node:sqlite');
const SEED = require('../shared/seed.js');

const J = v => v == null ? null : JSON.stringify(v);
const P = (s, d) => { if (s == null) return d; try { return JSON.parse(s); } catch (e) { return d; } };
const B = v => v ? 1 : 0;
const ACTIVE = ['finding', 'scheduled', 'onway', 'arrived'];
const MIME_EXT = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp'};

function openStore(opts){
  const dbFile = opts.file;
  const uploads = opts.uploads;
  fs.mkdirSync(path.dirname(dbFile), {recursive: true});
  fs.mkdirSync(uploads, {recursive: true});
  const db = new DatabaseSync(dbFile);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 4000;');
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));

  const cache = new Map();
  const q = sql => { let s = cache.get(sql); if (!s){ s = db.prepare(sql); cache.set(sql, s); } return s; };
  const all = (sql, ...a) => q(sql).all(...a);
  const get = (sql, ...a) => q(sql).get(...a);
  const run = (sql, ...a) => q(sql).run(...a);
  function tx(fn){ db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }

  /* ---------- reference data ---------- */
  function seedReference(){
    const w = SEED.WARD;
    run(`INSERT INTO wards (id, name, dry_days, slot, officer, contractor) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, dry_days = excluded.dry_days, slot = excluded.slot`,
        w.id, w.name, J(w.dryDays), w.slot, w.officer, w.contractor);
    const t = Date.now();
    SEED.RATES.forEach(r => run(`INSERT INTO recycle_rates (material, rate_per_kg, updated_at) VALUES (?, ?, ?) ON CONFLICT(material) DO NOTHING`, r.k, r.rate, t));
    run(`INSERT INTO vehicles (vehicle_no, kind, driver_name, driver_phone) VALUES (?, 'auto', ?, NULL) ON CONFLICT DO NOTHING`, SEED.ROUTE_VEHICLE.vehicleNo, SEED.ROUTE_VEHICLE.driver);
    ['auto', 'truck'].forEach(k => { const d = SEED.DRIVERS[k]; run(`INSERT INTO vehicles (vehicle_no, kind, driver_name, driver_phone) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING`, d.vehicleNo, k, d.name, d.phone); });
    run(`INSERT INTO counters (name, value) VALUES ('complaint', 450) ON CONFLICT DO NOTHING`);
  }
  seedReference();

  /* ---------- row <-> object ---------- */
  const userOf = r => r && {id: r.id, phone: r.phone, name: r.name, address: r.address, street: r.street, streetKey: r.street_key,
    ward: r.ward_id, prefs: P(r.prefs_json, {}), createdAt: r.created_at};
  const spotOf = r => { if (!r) return null; const o = {id: r.id, k: r.kind, x: r.x, y: r.y, name: P(r.name_json, {}), note: P(r.note_json, {}),
    facts: r.facts, cleanedAt: r.cleaned_at, updatedAt: r.updated_at}; if (r.hours_json) o.hours = P(r.hours_json); if (r.accepts_json) o.accepts = P(r.accepts_json);
    if (r.lat != null) { o.lat = r.lat; o.lng = r.lng; } return o; };
  const complaintOf = r => r && {id: r.id, uid: r.user_id, cat: r.category, placeKey: r.place_key, place: r.place, street: r.street,
    spotId: r.spot_id, details: r.details, detailsKey: r.details_key || undefined, detailsV: P(r.details_vars_json, undefined), who: r.who,
    proof: r.proof, ai: P(r.ai_json, null), step: r.step, events: P(r.events_json, []).filter(e => e && e.at != null),
    filedAt: r.filed_at, updatedAt: r.updated_at, resolvedAt: r.resolved_at, demo: !!r.is_demo, x: r.map_x, y: r.map_y};
  const pickupOf = r => r && {id: r.id, uid: r.user_id, name: r.contact_name, phone: r.contact_phone, type: r.waste_type, aiType: r.ai_type,
    est: {kg: r.est_kg, min: r.est_min_kg, max: r.est_max_kg, items: P(r.est_items_json, []), note: r.est_note, src: r.est_source, size: r.est_size},
    veh: r.vehicle, aiVeh: r.ai_vehicle, when: r.slot, addr: r.address, price: r.price_estimate, otp: r.otp, status: r.status,
    driver: P(r.driver_json, null), assignedBy: r.assigned_by, createdAt: r.created_at, onwayAt: r.onway_at, arrivedAt: r.arrived_at,
    doneAt: r.done_at, cancelledAt: r.cancelled_at, finalKg: r.final_kg, finalPrice: r.final_price, photoId: r.photo_id};
  const saleOf = r => r && {id: r.id, uid: r.user_id, name: r.contact_name, phone: r.contact_phone, addr: r.address, q: P(r.items_json, {}),
    kg: r.kg, amt: r.amount, slot: r.slot_at, status: r.status, createdAt: r.created_at, collectedAt: r.collected_at, paidAt: r.paid_at,
    finalKg: r.final_kg, finalAmt: r.final_amount, demo: !!r.is_demo};
  const callbackOf = r => r && {id: r.id, uid: r.user_id, name: r.contact_name, phone: r.contact_phone, street: r.street, text: r.message,
    cat: r.category, urgency: r.urgency, dept: r.department, summary: r.summary, advice: r.advice, ai: !!r.ai_triaged, status: r.status,
    note: r.note, createdAt: r.created_at, closedAt: r.closed_at};
  const notifOf = r => r && {id: r.id, tk: r.title_key, bk: r.body_key, v: P(r.vars_json, {}), kind: r.channel, icon: r.icon, read: !!r.is_read, key: r.dedupe_key, at: r.created_at};
  const routeOf = r => r && {day: r.day, vehicleNo: r.vehicle_no, driver: r.driver, startedAt: r.started_at, durMs: r.duration_ms, by: r.started_by};

  const COMPLAINT_SELECT = `SELECT c.*, (SELECT json_group_array(json_object('step', e.step, 'at', e.at, 'by', e.actor, 'note', e.note))
      FROM (SELECT * FROM complaint_events e WHERE e.complaint_id = c.id ORDER BY e.at, e.id) e) AS events_json FROM complaints c`;

  const store = {
    db,
    close(){ db.close(); },

    /* meta and ids */
    async getMeta(k){ const r = get('SELECT value FROM meta WHERE key = ?', k); return r ? P(r.value, null) : null; },
    async setMeta(k, v){ run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, J(v)); },
    async nextId(kind){ return get(`INSERT INTO counters (name, value) VALUES (?, 1) ON CONFLICT(name) DO UPDATE SET value = value + 1 RETURNING value`, kind).value; },
    async claim(){ return true; },   // one Node process: SQLite statements already run one at a time

    /* users */
    async getUser(id){ return userOf(get('SELECT * FROM users WHERE id = ?', id)); },
    async findUserByPhone(phone){ return userOf(get('SELECT * FROM users WHERE phone = ?', phone)); },
    async saveUser(u){
      run(`INSERT INTO users (id, phone, name, address, street, street_key, ward_id, prefs_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET phone = excluded.phone, name = excluded.name, address = excluded.address, street = excluded.street,
           street_key = excluded.street_key, ward_id = excluded.ward_id, prefs_json = excluded.prefs_json`,
          u.id, u.phone, u.name || '', u.address || '', u.street || '', u.streetKey || String(u.street || '').toLowerCase().trim(), u.ward || SEED.WARD.id, J(u.prefs || {}), u.createdAt || Date.now());
      return u;
    },
    async listUsers(f){ return (f && f.streetKey ? all('SELECT * FROM users WHERE street_key = ?', f.streetKey) : all('SELECT * FROM users ORDER BY created_at')).map(userOf); },

    /* complaints */
    async getComplaint(id){ return complaintOf(get(COMPLAINT_SELECT + ' WHERE c.id = ?', id)); },
    async saveComplaint(c){
      tx(() => {
        run(`INSERT INTO complaints (id, user_id, category, place_key, place, street, spot_id, details, details_key, details_vars_json, who, proof, ai_json,
               step, filed_at, updated_at, resolved_at, is_demo, map_x, map_y) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET place = excluded.place, spot_id = excluded.spot_id, details = excluded.details, ai_json = excluded.ai_json,
               step = excluded.step, updated_at = excluded.updated_at, resolved_at = excluded.resolved_at, map_x = excluded.map_x, map_y = excluded.map_y`,
            c.id, c.uid, c.cat, c.placeKey || '', c.place || '', c.street || '', c.spotId || null, c.details || '', c.detailsKey || null, J(c.detailsV),
            c.who || '', c.proof || null, J(c.ai), c.step, c.filedAt, c.updatedAt, c.resolvedAt || null, B(c.demo), c.x == null ? null : c.x, c.y == null ? null : c.y);
        run('DELETE FROM complaint_events WHERE complaint_id = ?', c.id);
        (c.events || []).forEach(e => run('INSERT INTO complaint_events (complaint_id, step, at, actor, note) VALUES (?, ?, ?, ?, ?)', c.id, e.step, e.at, e.by || 'system', e.note || ''));
      });
      return c;
    },
    async listComplaints(f){
      f = f || {}; const w = [], a = [];
      if (f.uid){ w.push('c.user_id = ?'); a.push(f.uid); }
      if (f.since){ w.push('c.filed_at >= ?'); a.push(f.since); }
      const sql = COMPLAINT_SELECT + (w.length ? ' WHERE ' + w.join(' AND ') : '') + ' ORDER BY c.filed_at DESC LIMIT ' + Math.min(1000, f.limit || 500);
      return all(sql, ...a).map(complaintOf);
    },
    async saveEvidence(e){
      run(`INSERT INTO evidence (complaint_id, user_id, who, who_id, photo_id, is_video, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(complaint_id) DO UPDATE SET who = excluded.who, who_id = excluded.who_id, photo_id = excluded.photo_id, is_video = excluded.is_video`,
          e.cid, e.uid, e.who || '', e.whoId || '', e.photoId || null, B(e.video), e.at || Date.now());
    },
    async getEvidence(cid){ const r = get('SELECT * FROM evidence WHERE complaint_id = ?', cid); return r && {cid: r.complaint_id, uid: r.user_id, who: r.who, whoId: r.who_id, photoId: r.photo_id, video: !!r.is_video}; },
    async listEvidence(uid){ return all('SELECT complaint_id, who_id FROM evidence WHERE user_id = ?', uid).map(r => ({cid: r.complaint_id, whoId: r.who_id})); },

    /* photos */
    async putPhoto(data, meta){
      const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(data || ''));
      if (!m) return null;
      const buf = Buffer.from(m[2], 'base64');
      if (!buf.length || buf.length > 4 * 1024 * 1024) return null;
      const id = 'ph_' + crypto.randomBytes(9).toString('hex');
      const file = id + '.' + MIME_EXT[m[1]];
      fs.writeFileSync(path.join(uploads, file), buf);
      run('INSERT INTO photos (id, kind, user_id, ref_id, mime, bytes, path, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          id, meta && meta.kind === 'pickup' ? 'pickup' : 'proof', meta && meta.uid || null, meta && meta.ref || null, m[1], buf.length, file, Date.now());
      return id;
    },
    async photoUrl(id){ return '/api/staff/photos/' + encodeURIComponent(id); },
    photoFile(id){ const r = get('SELECT * FROM photos WHERE id = ?', id); return r ? {file: path.join(uploads, r.path), mime: r.mime} : null; },

    /* map */
    async getSpot(id){ return spotOf(get('SELECT * FROM spots WHERE id = ?', id)); },
    async listSpots(){ return all('SELECT * FROM spots ORDER BY id').map(spotOf); },
    async saveSpot(s){
      run(`INSERT INTO spots (id, kind, x, y, lat, lng, name_json, note_json, hours_json, accepts_json, facts, cleaned_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, x = excluded.x, y = excluded.y, name_json = excluded.name_json, note_json = excluded.note_json,
           hours_json = excluded.hours_json, accepts_json = excluded.accepts_json, facts = excluded.facts, cleaned_at = excluded.cleaned_at, updated_at = excluded.updated_at`,
          s.id, s.k, s.x, s.y, s.lat == null ? null : s.lat, s.lng == null ? null : s.lng, J(s.name), J(s.note), J(s.hours), J(s.accepts), s.facts || '', s.cleanedAt || null, s.updatedAt || Date.now());
      return s;
    },
    async addSpotReport(r){ run('INSERT OR IGNORE INTO spot_reports (id, spot_id, at, text, source, complaint_id) VALUES (?, ?, ?, ?, ?, ?)', r.id, r.spotId, r.at, r.text, r.source || 'citizen', r.complaintId || null); },
    async listSpotReports(f){
      f = f || {};
      const rows = f.spotId ? all('SELECT * FROM spot_reports WHERE spot_id = ? AND at >= ? ORDER BY at', f.spotId, f.since || 0)
                            : all('SELECT * FROM spot_reports WHERE at >= ? ORDER BY at', f.since || 0);
      return rows.map(r => ({id: r.id, spotId: r.spot_id, at: r.at, text: r.text, source: r.source, complaintId: r.complaint_id}));
    },

    /* missed pickups */
    async addMissed(m){ run('INSERT INTO missed_reports (id, day, street, street_key, user_id, at, simulated) VALUES (?, ?, ?, ?, ?, ?, ?)', m.id, m.day, m.street, m.streetKey, m.uid, m.at, B(m.sim)); },
    async listMissed(f){ return all('SELECT * FROM missed_reports WHERE day = ? AND street_key = ? ORDER BY at', f.day, f.streetKey).map(r => ({id: r.id, day: r.day, street: r.street, streetKey: r.street_key, uid: r.user_id, at: r.at, sim: !!r.simulated})); },
    async getAlert(day, sk){ const r = get('SELECT * FROM missed_alerts WHERE day = ? AND street_key = ?', day, sk); return r && {day: r.day, streetKey: r.street_key, street: r.street, at: r.at, complaintId: r.complaint_id}; },
    async saveAlert(a){ run('INSERT OR IGNORE INTO missed_alerts (day, street_key, street, at, complaint_id) VALUES (?, ?, ?, ?, ?)', a.day, a.streetKey, a.street, a.at, a.complaintId || null); },
    async listAlerts(f){ return all('SELECT * FROM missed_alerts WHERE day = ? ORDER BY at', f.day).map(r => ({day: r.day, streetKey: r.street_key, street: r.street, at: r.at, complaintId: r.complaint_id})); },

    /* route */
    async getRoute(day){ return routeOf(get('SELECT * FROM route_runs WHERE day = ?', day)); },
    async saveRoute(r){
      run(`INSERT INTO route_runs (day, vehicle_no, driver, started_at, duration_ms, started_by) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(day) DO UPDATE SET vehicle_no = excluded.vehicle_no, driver = excluded.driver, started_at = excluded.started_at, duration_ms = excluded.duration_ms, started_by = excluded.started_by`,
          r.day, r.vehicleNo, r.driver, r.startedAt, r.durMs, r.by || 'staff');
      return r;
    },

    /* pickups */
    async getPickup(id){ return pickupOf(get('SELECT * FROM pickups WHERE id = ?', id)); },
    async savePickup(p){
      run(`INSERT INTO pickups (id, user_id, waste_type, ai_type, est_kg, est_min_kg, est_max_kg, est_items_json, est_note, est_source, est_size, vehicle, ai_vehicle, slot,
             address, contact_name, contact_phone, price_estimate, otp, status, driver_json, assigned_by, created_at, onway_at, arrived_at, done_at, cancelled_at, final_kg, final_price, photo_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET status = excluded.status, driver_json = excluded.driver_json, assigned_by = excluded.assigned_by, onway_at = excluded.onway_at,
             arrived_at = excluded.arrived_at, done_at = excluded.done_at, cancelled_at = excluded.cancelled_at, final_kg = excluded.final_kg, final_price = excluded.final_price`,
          p.id, p.uid, p.type, p.aiType || null, p.est.kg, p.est.min, p.est.max, J(p.est.items || []), p.est.note || '', p.est.src, p.est.size || null, p.veh, p.aiVeh || null, p.when,
          p.addr, p.name || null, p.phone || null, p.price, p.otp, p.status, J(p.driver), p.assignedBy || null, p.createdAt, p.onwayAt || null, p.arrivedAt || null,
          p.doneAt || null, p.cancelledAt || null, p.finalKg == null ? null : p.finalKg, p.finalPrice == null ? null : p.finalPrice, p.photoId || null);
      return p;
    },
    async listPickups(f){
      f = f || {}; const w = [], a = [];
      if (f.uid){ w.push('user_id = ?'); a.push(f.uid); }
      if (f.active) w.push(`status IN (${ACTIVE.map(s => `'${s}'`).join(', ')})`);
      return all('SELECT * FROM pickups' + (w.length ? ' WHERE ' + w.join(' AND ') : '') + ' ORDER BY created_at DESC LIMIT ' + Math.min(1000, f.limit || 300), ...a).map(pickupOf);
    },

    /* recyclables */
    async getSale(id){ return saleOf(get('SELECT * FROM recyclable_sales WHERE id = ?', id)); },
    async saveSale(s){
      run(`INSERT INTO recyclable_sales (id, user_id, items_json, kg, amount, slot_at, status, contact_name, contact_phone, address, created_at, collected_at, paid_at, final_kg, final_amount, is_demo)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET status = excluded.status, collected_at = excluded.collected_at, paid_at = excluded.paid_at, final_kg = excluded.final_kg, final_amount = excluded.final_amount`,
          s.id, s.uid, J(s.q), s.kg, s.amt, s.slot, s.status, s.name || null, s.phone || null, s.addr || null, s.createdAt, s.collectedAt || null, s.paidAt || null,
          s.finalKg == null ? null : s.finalKg, s.finalAmt == null ? null : s.finalAmt, B(s.demo));
      return s;
    },
    async listSales(f){
      f = f || {};
      return (f.uid ? all('SELECT * FROM recyclable_sales WHERE user_id = ? ORDER BY created_at DESC', f.uid)
                    : all('SELECT * FROM recyclable_sales ORDER BY created_at DESC LIMIT ' + Math.min(1000, f.limit || 300))).map(saleOf);
    },

    /* call-backs */
    async getCallback(id){ return callbackOf(get('SELECT * FROM callbacks WHERE id = ?', id)); },
    async saveCallback(c){
      run(`INSERT INTO callbacks (id, user_id, contact_name, contact_phone, street, message, category, urgency, department, summary, advice, ai_triaged, status, note, created_at, closed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET status = excluded.status, note = excluded.note, closed_at = excluded.closed_at`,
          c.id, c.uid, c.name || null, c.phone || null, c.street || null, c.text, c.cat, c.urgency, c.dept || '', c.summary || '', c.advice || '', B(c.ai), c.status, c.note || '', c.createdAt, c.closedAt || null);
      return c;
    },
    async listCallbacks(f){
      f = f || {};
      return (f.uid ? all('SELECT * FROM callbacks WHERE user_id = ? ORDER BY created_at DESC', f.uid)
                    : all('SELECT * FROM callbacks ORDER BY created_at DESC LIMIT ' + Math.min(1000, f.limit || 300))).map(callbackOf);
    },

    /* notifications */
    async addNotif(uid, n){
      run(`INSERT OR IGNORE INTO notifications (id, user_id, title_key, body_key, vars_json, channel, icon, is_read, dedupe_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          n.id, uid, n.tk, n.bk, J(n.v || {}), n.kind || 'app', n.icon || 'bell', B(n.read), n.key || null, n.at);
      run(`DELETE FROM notifications WHERE user_id = ? AND id NOT IN (SELECT id FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 60)`, uid, uid);
      return n;
    },
    async listNotifs(uid, limit){ return all('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ?', uid, limit || 30).map(notifOf); },
    async markNotifsRead(uid){ run('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0', uid); },
    async hasNotifKey(uid, key){ return !!get('SELECT 1 AS x FROM notifications WHERE user_id = ? AND dedupe_key = ?', uid, key); },

    /* clean-up */
    async deleteUserData(uid){
      tx(() => {
        ['complaints', 'pickups', 'recyclable_sales', 'callbacks', 'notifications', 'missed_reports'].forEach(t => run(`DELETE FROM ${t} WHERE user_id = ?`, uid));
        run('DELETE FROM evidence WHERE user_id = ?', uid);
      });
    },
    async clearShared(scope){
      tx(() => {
        ['spot_reports', 'missed_reports', 'missed_alerts', 'route_runs'].forEach(t => run(`DELETE FROM ${t}`));
        if (scope === 'all') ['complaint_events', 'evidence', 'complaints', 'pickups', 'recyclable_sales', 'callbacks', 'notifications', 'photos'].forEach(t => run(`DELETE FROM ${t}`));
      });
      if (scope === 'all') for (const f of fs.readdirSync(uploads)) { if (/^ph_[0-9a-f]+\.(jpg|png|webp)$/.test(f)) fs.unlinkSync(path.join(uploads, f)); }
    },

    /* ---------- auth (server only) ---------- */
    otpPut(phone, codeHash, expiresAt){ run('INSERT INTO otp_requests (phone, code_hash, expires_at, attempts) VALUES (?, ?, ?, 0) ON CONFLICT(phone) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0', phone, codeHash, expiresAt); },
    otpGet(phone){ return get('SELECT * FROM otp_requests WHERE phone = ?', phone); },
    otpTry(phone){ run('UPDATE otp_requests SET attempts = attempts + 1 WHERE phone = ?', phone); },
    otpDel(phone){ run('DELETE FROM otp_requests WHERE phone = ?', phone); },
    sessionPut(hash, kind, subject, ttl){ const t = Date.now(); run('INSERT INTO sessions (token_hash, kind, subject_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)', hash, kind, subject, t, t + ttl); },
    sessionGet(hash, kind){ const r = get('SELECT * FROM sessions WHERE token_hash = ? AND kind = ?', hash, kind); return r && r.expires_at > Date.now() ? r : null; },
    sessionDel(hash){ run('DELETE FROM sessions WHERE token_hash = ?', hash); },
    sessionsPrune(){ run('DELETE FROM sessions WHERE expires_at < ?', Date.now()); run('DELETE FROM otp_requests WHERE expires_at < ?', Date.now()); },
    staffGet(id){ return get('SELECT * FROM staff WHERE id = ?', id); },
    staffPut(s){ run(`INSERT INTO staff (id, name, role, pin_hash, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, role = excluded.role, pin_hash = excluded.pin_hash`, s.id, s.name, s.role, s.pinHash, Date.now()); },
    aiLog(kind, subject, ok, ms){ run('INSERT INTO ai_requests (kind, subject_id, at, ok, ms) VALUES (?, ?, ?, ?, ?)', kind, subject || null, Date.now(), B(ok), ms || null); },
    aiCount(subject, since){ return get('SELECT COUNT(*) AS n FROM ai_requests WHERE subject_id = ? AND at >= ?', subject, since).n; },
    stats(){ const t = n => get(`SELECT COUNT(*) AS n FROM ${n}`).n; return {users: t('users'), complaints: t('complaints'), pickups: t('pickups'), sales: t('recyclable_sales'), callbacks: t('callbacks'), notifications: t('notifications'), spots: t('spots')}; }
  };
  return store;
}

module.exports = {openStore};
