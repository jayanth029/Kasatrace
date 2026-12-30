/* KasaTrace storage on SQLite (Node's built-in node:sqlite, no packages needed). */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {DatabaseSync} = require('node:sqlite');

const J = v => v == null ? null : JSON.stringify(v);
const P = (s, d) => { if (s == null) return d; try { return JSON.parse(s); } catch (e) { return d; } };
const B = v => v ? 1 : 0;
const N = v => v == null || v === '' ? null : v;
const ACTIVE = ['finding', 'scheduled', 'onway', 'arrived'];
const MIME_EXT = {'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp'};
const SCHEMA_VERSION = 2;

function openStore(opts){
  const dbFile = opts.file;
  const uploads = opts.uploads;
  fs.mkdirSync(path.dirname(dbFile), {recursive: true});
  fs.mkdirSync(uploads, {recursive: true});
  let db = new DatabaseSync(dbFile);
  // A database from the earlier demo build is kept aside as a backup and a fresh one is made.
  const ver = db.prepare('PRAGMA user_version').get().user_version;
  const hasTables = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'users'").get();
  if (hasTables && ver < SCHEMA_VERSION){
    db.close();
    const bak = dbFile.replace(/\.db$/, '') + '.v' + ver + '-backup-' + Date.now() + '.db';
    fs.renameSync(dbFile, bak);
    for (const ext of ['-wal', '-shm']) if (fs.existsSync(dbFile + ext)) fs.renameSync(dbFile + ext, bak + ext);
    console.log('[db] the old demo database was moved to ' + path.basename(bak) + '; starting a fresh one');
    db = new DatabaseSync(dbFile);
  }
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 4000;');
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  db.exec("INSERT INTO counters (name, value) VALUES ('complaint', 450) ON CONFLICT DO NOTHING");

  const cache = new Map();
  const q = sql => { let s = cache.get(sql); if (!s){ s = db.prepare(sql); cache.set(sql, s); } return s; };
  const all = (sql, ...a) => q(sql).all(...a);
  const get = (sql, ...a) => q(sql).get(...a);
  const run = (sql, ...a) => q(sql).run(...a);
  function tx(fn){ db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }

  /* ---------- row <-> object ---------- */
  const userOf = r => r && {id: r.id, phone: r.phone, name: r.name, address: r.address, street: r.street, streetKey: r.street_key,
    ward: r.ward_id, prefs: P(r.prefs_json, {}), verify: P(r.verify_json, {status: 'none'}), routeId: r.route_id,
    home: r.home_lat != null ? [r.home_lat, r.home_lng] : null, createdAt: r.created_at};
  const staffOf = r => r && {id: r.id, name: r.name, role: r.role, phone: r.phone, vehicleNo: r.vehicle_no, active: !!r.active, pinHash: r.pin_hash, createdAt: r.created_at, lastLoginAt: r.last_login_at};
  const spotOf = r => { if (!r) return null; const o = {id: r.id, k: r.kind, lat: r.lat, lng: r.lng, x: r.x, y: r.y, name: P(r.name_json, {}), note: P(r.note_json, {}),
    facts: r.facts, cleanedAt: r.cleaned_at, cleanPhotoId: r.clean_photo_id, updatedAt: r.updated_at};
    if (r.hours_json) o.hours = P(r.hours_json); if (r.accepts_json) o.accepts = P(r.accepts_json); return o; };
  const complaintOf = r => r && {id: r.id, uid: r.user_id, cat: r.category, placeKey: r.place_key, place: r.place, street: r.street,
    spotId: r.spot_id, details: r.details, detailsKey: r.details_key || undefined, detailsV: P(r.details_vars_json, undefined), who: r.who,
    proof: r.proof, ai: P(r.ai_json, null), step: r.step, events: P(r.events_json, []).filter(e => e && e.at != null),
    lat: r.lat, lng: r.lng, x: r.map_x, y: r.map_y, assignee: r.assignee, assigneeName: r.assignee_name, filedBy: r.filed_by,
    filedAt: r.filed_at, updatedAt: r.updated_at, resolvedAt: r.resolved_at, demo: !!r.is_demo};
  const vehicleOf = r => r && {vehicleNo: r.vehicle_no, kind: r.kind, driverName: r.driver_name, driverPhone: r.driver_phone, routeId: r.route_id,
    pickups: !!r.pickups, status: r.status, pos: P(r.pos_json, null), brokenAt: r.broken_at, brokenPos: P(r.broken_pos_json, null), note: r.note, updatedAt: r.updated_at};
  const routeOf = r => r && {id: r.id, name: r.name, streets: P(r.streets_json, []), vehicleNo: r.vehicle_no, color: r.color, path: P(r.path_json, []),
    pathXY: P(r.path_xy_json, []), active: !!r.active, updatedAt: r.updated_at};
  const runOf = r => r && {day: r.day, routeId: r.route_id, vehicleNo: r.vehicle_no, driverId: r.driver_id, startedAt: r.started_at, endedAt: r.ended_at, source: r.source, replacedFrom: r.replaced_from};
  const pickupOf = r => r && {id: r.id, uid: r.user_id, name: r.contact_name, phone: r.contact_phone, type: r.waste_type, aiType: r.ai_type,
    est: {kg: r.est_kg, min: r.est_min_kg, max: r.est_max_kg, items: P(r.est_items_json, []), note: r.est_note, src: r.est_source, size: r.est_size},
    veh: r.vehicle, aiVeh: r.ai_vehicle, when: r.slot, addr: r.address, home: r.home_lat != null ? [r.home_lat, r.home_lng] : null,
    price: r.price_estimate, otp: r.otp, status: r.status, vehicleNo: r.vehicle_no, driverId: r.driver_id,
    driver: P(r.driver_json, null), assignedBy: r.assigned_by, createdAt: r.created_at, onwayAt: r.onway_at, arrivedAt: r.arrived_at,
    doneAt: r.done_at, cancelledAt: r.cancelled_at, finalKg: r.final_kg, finalPrice: r.final_price, photoId: r.photo_id};
  const saleOf = r => r && {id: r.id, uid: r.user_id, name: r.contact_name, phone: r.contact_phone, addr: r.address, q: P(r.items_json, {}),
    kg: r.kg, amt: r.amount, slot: r.slot_at, status: r.status, createdAt: r.created_at, collectedAt: r.collected_at, paidAt: r.paid_at,
    collectedBy: r.collected_by, finalKg: r.final_kg, finalAmt: r.final_amount, demo: !!r.is_demo};
  const callbackOf = r => r && {id: r.id, uid: r.user_id, name: r.contact_name, phone: r.contact_phone, street: r.street, text: r.message,
    cat: r.category, urgency: r.urgency, dept: r.department, summary: r.summary, advice: r.advice, ai: !!r.ai_triaged, status: r.status,
    handledBy: r.handled_by, note: r.note, createdAt: r.created_at, closedAt: r.closed_at};
  const notifOf = r => r && {id: r.id, tk: r.title_key, bk: r.body_key, v: P(r.vars_json, {}), kind: r.channel, icon: r.icon, read: !!r.is_read, key: r.dedupe_key, at: r.created_at};

  const COMPLAINT_SELECT = `SELECT c.*, (SELECT json_group_array(json_object('step', e.step, 'at', e.at, 'by', e.actor, 'note', e.note, 'staffId', e.staff_id, 'staffName', e.staff_name, 'photoId', e.photo_id))
      FROM (SELECT * FROM complaint_events e WHERE e.complaint_id = c.id ORDER BY e.at, e.id) e) AS events_json FROM complaints c`;

  const store = {
    db,
    close(){ db.close(); },

    /* meta and ids */
    async getMeta(k){ const r = get('SELECT value FROM meta WHERE key = ?', k); return r ? P(r.value, null) : null; },
    async setMeta(k, v){ run('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, J(v)); },
    async nextId(kind){ return get(`INSERT INTO counters (name, value) VALUES (?, 1) ON CONFLICT(name) DO UPDATE SET value = value + 1 RETURNING value`, kind).value; },
    async claim(){ return true; },   // one Node process: SQLite statements already run one at a time

    /* citizens */
    async getUser(id){ return userOf(get('SELECT * FROM users WHERE id = ?', id)); },
    async findUserByPhone(phone){ return userOf(get('SELECT * FROM users WHERE phone = ?', phone)); },
    async saveUser(u){
      run(`INSERT INTO users (id, phone, name, address, street, street_key, ward_id, prefs_json, verify_json, route_id, home_lat, home_lng, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET phone = excluded.phone, name = excluded.name, address = excluded.address, street = excluded.street,
           street_key = excluded.street_key, prefs_json = excluded.prefs_json, verify_json = excluded.verify_json, route_id = excluded.route_id,
           home_lat = excluded.home_lat, home_lng = excluded.home_lng`,
          u.id, u.phone, u.name || '', u.address || '', u.street || '', u.streetKey || String(u.street || '').toLowerCase().replace(/\s+/g, ' ').trim(),
          u.ward || null, J(u.prefs || {}), J(u.verify || {status: 'none'}), N(u.routeId), u.home ? u.home[0] : null, u.home ? u.home[1] : null, u.createdAt || Date.now());
      return u;
    },
    async listUsers(f){
      f = f || {};
      if (f.streetKey) return all('SELECT * FROM users WHERE street_key = ?', f.streetKey).map(userOf);
      if (f.routeId) return all('SELECT * FROM users WHERE route_id = ?', f.routeId).map(userOf);
      return all('SELECT * FROM users ORDER BY created_at DESC').map(userOf);
    },

    /* staff */
    async getStaff(id){ return staffOf(get('SELECT * FROM staff WHERE id = ?', id)); },
    async listStaff(){ return all('SELECT * FROM staff ORDER BY role, name').map(staffOf); },
    async saveStaff(s){
      run(`INSERT INTO staff (id, name, role, phone, vehicle_no, active, pin_hash, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET name = excluded.name, role = excluded.role, phone = excluded.phone, vehicle_no = excluded.vehicle_no,
           active = excluded.active, pin_hash = excluded.pin_hash, last_login_at = excluded.last_login_at`,
          s.id, s.name, s.role, s.phone || '', N(s.vehicleNo), B(s.active), s.pinHash, s.createdAt || Date.now(), s.lastLoginAt || null);
      return s;
    },

    /* complaints */
    async getComplaint(id){ return complaintOf(get(COMPLAINT_SELECT + ' WHERE c.id = ?', id)); },
    async saveComplaint(c){
      tx(() => {
        run(`INSERT INTO complaints (id, user_id, category, place_key, place, street, spot_id, details, details_key, details_vars_json, who, proof, ai_json,
               step, lat, lng, map_x, map_y, assignee, assignee_name, filed_by, filed_at, updated_at, resolved_at, is_demo)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET place = excluded.place, spot_id = excluded.spot_id, details = excluded.details, ai_json = excluded.ai_json,
               step = excluded.step, lat = excluded.lat, lng = excluded.lng, map_x = excluded.map_x, map_y = excluded.map_y, assignee = excluded.assignee,
               assignee_name = excluded.assignee_name, updated_at = excluded.updated_at, resolved_at = excluded.resolved_at`,
            c.id, c.uid, c.cat, c.placeKey || '', c.place || '', c.street || '', c.spotId || null, c.details || '', c.detailsKey || null, J(c.detailsV),
            c.who || '', c.proof || null, J(c.ai), c.step, N(c.lat), N(c.lng), N(c.x), N(c.y), N(c.assignee), c.assigneeName || '',
            c.filedBy || 'citizen', c.filedAt, c.updatedAt, c.resolvedAt || null, B(c.demo));
        run('DELETE FROM complaint_events WHERE complaint_id = ?', c.id);
        (c.events || []).forEach(e => run('INSERT INTO complaint_events (complaint_id, step, at, actor, staff_id, staff_name, photo_id, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          c.id, e.step, e.at, e.by || 'system', N(e.staffId), e.staffName || '', N(e.photoId), e.note || ''));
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
      const kind = meta && ['proof', 'pickup'].includes(meta.kind) ? meta.kind : 'proof';
      run('INSERT INTO photos (id, kind, user_id, ref_id, mime, bytes, path, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          id, kind, meta && meta.uid || null, meta && meta.ref || null, m[1], buf.length, file, Date.now());
      return id;
    },
    async photoUrl(id){ return '/api/staff/photos/' + encodeURIComponent(id); },
    photoFile(id){ const r = get('SELECT * FROM photos WHERE id = ?', id); return r ? {file: path.join(uploads, r.path), mime: r.mime, kind: r.kind} : null; },
    async deletePhoto(id){
      const r = get('SELECT path FROM photos WHERE id = ?', id);
      if (r){ run('DELETE FROM photos WHERE id = ?', id); try { fs.unlinkSync(path.join(uploads, r.path)); } catch (e) { /* already gone */ } }
      return true;
    },

    /* map */
    async getSpot(id){ return spotOf(get('SELECT * FROM spots WHERE id = ?', id)); },
    async listSpots(){ return all('SELECT * FROM spots ORDER BY id').map(spotOf); },
    async saveSpot(s){
      run(`INSERT INTO spots (id, kind, lat, lng, x, y, name_json, note_json, hours_json, accepts_json, facts, cleaned_at, clean_photo_id, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, lat = excluded.lat, lng = excluded.lng, x = excluded.x, y = excluded.y, name_json = excluded.name_json,
           note_json = excluded.note_json, hours_json = excluded.hours_json, accepts_json = excluded.accepts_json, facts = excluded.facts,
           cleaned_at = excluded.cleaned_at, clean_photo_id = excluded.clean_photo_id, updated_at = excluded.updated_at`,
          s.id, s.k, s.lat, s.lng, N(s.x), N(s.y), J(s.name), J(s.note || {}), J(s.hours), J(s.accepts), s.facts || '', s.cleanedAt || null, N(s.cleanPhotoId), s.updatedAt || Date.now());
      return s;
    },
    async deleteSpot(id){ run('UPDATE complaints SET spot_id = NULL WHERE spot_id = ?', id); run('DELETE FROM spots WHERE id = ?', id); },
    async addSpotReport(r){ run('INSERT OR IGNORE INTO spot_reports (id, spot_id, at, text, source, complaint_id) VALUES (?, ?, ?, ?, ?, ?)', r.id, r.spotId, r.at, r.text, r.source || 'citizen', r.complaintId || null); },
    async listSpotReports(f){
      f = f || {};
      const rows = f.spotId ? all('SELECT * FROM spot_reports WHERE spot_id = ? AND at >= ? ORDER BY at', f.spotId, f.since || 0)
                            : all('SELECT * FROM spot_reports WHERE at >= ? ORDER BY at', f.since || 0);
      return rows.map(r => ({id: r.id, spotId: r.spot_id, at: r.at, text: r.text, source: r.source, complaintId: r.complaint_id}));
    },

    /* missed pickups */
    async addMissed(m){ run('INSERT INTO missed_reports (id, day, street, street_key, user_id, at, simulated) VALUES (?, ?, ?, ?, ?, ?, ?)', m.id, m.day, m.street, m.streetKey, m.uid, m.at, B(m.sim)); },
    async listMissed(f){ return (f.since ? all('SELECT * FROM missed_reports WHERE day >= ? ORDER BY at', f.since) : all('SELECT * FROM missed_reports WHERE day = ? AND street_key = ? ORDER BY at', f.day, f.streetKey)).map(r => ({id: r.id, day: r.day, street: r.street, streetKey: r.street_key, uid: r.user_id, at: r.at, sim: !!r.simulated})); },
    async getAlert(day, sk){ const r = get('SELECT * FROM missed_alerts WHERE day = ? AND street_key = ?', day, sk); return r && {day: r.day, streetKey: r.street_key, street: r.street, at: r.at, complaintId: r.complaint_id}; },
    async saveAlert(a){ run('INSERT OR IGNORE INTO missed_alerts (day, street_key, street, at, complaint_id) VALUES (?, ?, ?, ?, ?)', a.day, a.streetKey, a.street, a.at, a.complaintId || null); },
    async listAlerts(f){ return (f.since ? all('SELECT * FROM missed_alerts WHERE day >= ? ORDER BY at', f.since) : all('SELECT * FROM missed_alerts WHERE day = ? ORDER BY at', f.day)).map(r => ({day: r.day, streetKey: r.street_key, street: r.street, at: r.at, complaintId: r.complaint_id})); },

    /* fleet and routes */
    async listVehicles(){ return all('SELECT * FROM vehicles ORDER BY vehicle_no').map(vehicleOf); },
    async getVehicle(no){ return vehicleOf(get('SELECT * FROM vehicles WHERE vehicle_no = ?', no)); },
    async saveVehicle(v){
      run(`INSERT INTO vehicles (vehicle_no, kind, driver_name, driver_phone, route_id, pickups, status, pos_json, broken_at, broken_pos_json, note, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(vehicle_no) DO UPDATE SET kind = excluded.kind, driver_name = excluded.driver_name, driver_phone = excluded.driver_phone, route_id = excluded.route_id,
           pickups = excluded.pickups, status = excluded.status, pos_json = excluded.pos_json, broken_at = excluded.broken_at, broken_pos_json = excluded.broken_pos_json,
           note = excluded.note, updated_at = excluded.updated_at`,
          v.vehicleNo, v.kind, v.driverName || '', v.driverPhone || '', N(v.routeId), B(v.pickups), v.status || 'ok', J(v.pos), v.brokenAt || null, J(v.brokenPos), v.note || '', v.updatedAt || Date.now());
      return v;
    },
    async deleteVehicle(no){
      tx(() => {
        run('UPDATE routes SET vehicle_no = NULL WHERE vehicle_no = ?', no);
        run('UPDATE staff SET vehicle_no = NULL WHERE vehicle_no = ?', no);
        run('DELETE FROM vehicle_positions WHERE vehicle_no = ?', no);
        run('DELETE FROM vehicles WHERE vehicle_no = ?', no);
      });
    },
    async savePosition(no, pos){
      tx(() => {
        run('UPDATE vehicles SET pos_json = ? WHERE vehicle_no = ?', J(pos), no);
        run('INSERT INTO vehicle_positions (vehicle_no, at, lat, lng, speed_kmh, heading, accuracy_m) VALUES (?, ?, ?, ?, ?, ?, ?)', no, pos.at, pos.lat, pos.lng, N(pos.speed), N(pos.heading), N(pos.acc));
      });
    },
    async listTrail(no, since){ return all('SELECT at, lat, lng FROM vehicle_positions WHERE vehicle_no = ? AND at >= ? ORDER BY at', no, since || 0); },
    async listRoutes(){ return all('SELECT * FROM routes WHERE active = 1 ORDER BY name').map(routeOf); },
    async getRouteDef(id){ return routeOf(get('SELECT * FROM routes WHERE id = ?', id)); },
    async saveRouteDef(r){
      run(`INSERT INTO routes (id, name, streets_json, vehicle_no, color, path_json, path_xy_json, active, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET name = excluded.name, streets_json = excluded.streets_json, vehicle_no = excluded.vehicle_no, color = excluded.color,
           path_json = excluded.path_json, path_xy_json = excluded.path_xy_json, active = excluded.active, updated_at = excluded.updated_at`,
          r.id, r.name, J(r.streets || []), N(r.vehicleNo), r.color || '#0B7A47', J(r.path || []), J(r.pathXY || []), r.active === false ? 0 : 1, r.updatedAt || Date.now());
      return r;
    },
    async deleteRouteDef(id){ run('UPDATE vehicles SET route_id = NULL WHERE route_id = ?', id); run('DELETE FROM routes WHERE id = ?', id); },
    async getRun(day, routeId){ return runOf(get('SELECT * FROM runs WHERE day = ? AND route_id = ?', day, routeId)); },
    async listRuns(day){ return all('SELECT * FROM runs WHERE day = ?', day).map(runOf); },
    async saveRun(r){
      run(`INSERT INTO runs (day, route_id, vehicle_no, driver_id, started_at, ended_at, source, replaced_from) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(day, route_id) DO UPDATE SET vehicle_no = excluded.vehicle_no, driver_id = excluded.driver_id, started_at = excluded.started_at,
           ended_at = excluded.ended_at, source = excluded.source, replaced_from = excluded.replaced_from`,
          r.day, r.routeId, N(r.vehicleNo), N(r.driverId), r.startedAt, r.endedAt || null, r.source, N(r.replacedFrom));
      return r;
    },

    /* pickups */
    async getPickup(id){ return pickupOf(get('SELECT * FROM pickups WHERE id = ?', id)); },
    async savePickup(p){
      run(`INSERT INTO pickups (id, user_id, waste_type, ai_type, est_kg, est_min_kg, est_max_kg, est_items_json, est_note, est_source, est_size, vehicle, ai_vehicle, slot,
             address, home_lat, home_lng, contact_name, contact_phone, price_estimate, otp, status, vehicle_no, driver_id, driver_json, assigned_by, created_at, onway_at,
             arrived_at, done_at, cancelled_at, final_kg, final_price, photo_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET status = excluded.status, vehicle_no = excluded.vehicle_no, driver_id = excluded.driver_id, driver_json = excluded.driver_json,
             assigned_by = excluded.assigned_by, onway_at = excluded.onway_at, arrived_at = excluded.arrived_at, done_at = excluded.done_at,
             cancelled_at = excluded.cancelled_at, final_kg = excluded.final_kg, final_price = excluded.final_price`,
          p.id, p.uid, p.type, p.aiType || null, p.est.kg, p.est.min, p.est.max, J(p.est.items || []), p.est.note || '', p.est.src, p.est.size || null, p.veh, p.aiVeh || null, p.when,
          p.addr || '', p.home ? p.home[0] : null, p.home ? p.home[1] : null, p.name || null, p.phone || null, p.price, p.otp, p.status, N(p.vehicleNo), N(p.driverId),
          J(p.driver), p.assignedBy || null, p.createdAt, p.onwayAt || null, p.arrivedAt || null, p.doneAt || null, p.cancelledAt || null,
          p.finalKg == null ? null : p.finalKg, p.finalPrice == null ? null : p.finalPrice, p.photoId || null);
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
      run(`INSERT INTO recyclable_sales (id, user_id, items_json, kg, amount, slot_at, status, contact_name, contact_phone, address, created_at, collected_at, paid_at, collected_by, final_kg, final_amount, is_demo)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET status = excluded.status, collected_at = excluded.collected_at, paid_at = excluded.paid_at, collected_by = excluded.collected_by,
           final_kg = excluded.final_kg, final_amount = excluded.final_amount`,
          s.id, s.uid, J(s.q), s.kg, s.amt, s.slot, s.status, s.name || null, s.phone || null, s.addr || null, s.createdAt, s.collectedAt || null, s.paidAt || null,
          N(s.collectedBy), s.finalKg == null ? null : s.finalKg, s.finalAmt == null ? null : s.finalAmt, B(s.demo));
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
      run(`INSERT INTO callbacks (id, user_id, contact_name, contact_phone, street, message, category, urgency, department, summary, advice, ai_triaged, status, handled_by, note, created_at, closed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET status = excluded.status, handled_by = excluded.handled_by, note = excluded.note, closed_at = excluded.closed_at`,
          c.id, c.uid, c.name || null, c.phone || null, c.street || null, c.text, c.cat, c.urgency, c.dept || '', c.summary || '', c.advice || '', B(c.ai), c.status,
          N(c.handledBy), c.note || '', c.createdAt, c.closedAt || null);
      return c;
    },
    async listCallbacks(f){
      f = f || {};
      return (f.uid ? all('SELECT * FROM callbacks WHERE user_id = ? ORDER BY created_at DESC', f.uid)
                    : all('SELECT * FROM callbacks ORDER BY created_at DESC LIMIT ' + Math.min(1000, f.limit || 300))).map(callbackOf);
    },

    /* notifications and notices */
    async addNotif(uid, n){
      run(`INSERT OR IGNORE INTO notifications (id, user_id, title_key, body_key, vars_json, channel, icon, is_read, dedupe_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          n.id, uid, n.tk, n.bk, J(n.v || {}), n.kind || 'app', n.icon || 'bell', B(n.read), n.key || null, n.at);
      run(`DELETE FROM notifications WHERE user_id = ? AND id NOT IN (SELECT id FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 60)`, uid, uid);
      return n;
    },
    async listNotifs(uid, limit){ return all('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT ?', uid, limit || 30).map(notifOf); },
    async markNotifsRead(uid){ run('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0', uid); },
    async hasNotifKey(uid, key){ return !!get('SELECT 1 AS x FROM notifications WHERE user_id = ? AND dedupe_key = ?', uid, key); },
    async addNotice(n){ run('INSERT INTO notices (id, route_id, route_name, message, sent_by, sent_to, at) VALUES (?, ?, ?, ?, ?, ?, ?)', n.id, N(n.routeId), n.routeName || '', n.message, n.by, n.count || 0, n.at); },
    async listNotices(limit){ return all('SELECT * FROM notices ORDER BY at DESC LIMIT ?', limit || 30).map(r => ({id: r.id, routeId: r.route_id, routeName: r.route_name, message: r.message, by: r.sent_by, count: r.sent_to, at: r.at})); },

    /* clean-up */
    async deleteUserData(uid){
      tx(() => {
        ['complaints', 'pickups', 'recyclable_sales', 'callbacks', 'notifications', 'missed_reports'].forEach(t => run(`DELETE FROM ${t} WHERE user_id = ?`, uid));
        run('DELETE FROM evidence WHERE user_id = ?', uid);
      });
    },
    async clearShared(scope){
      tx(() => {
        ['spot_reports', 'missed_reports', 'missed_alerts', 'runs'].forEach(t => run(`DELETE FROM ${t}`));
        if (scope === 'all') ['complaint_events', 'evidence', 'complaints', 'pickups', 'recyclable_sales', 'callbacks', 'notifications', 'notices', 'vehicle_positions'].forEach(t => run(`DELETE FROM ${t}`));
        if (scope === 'all') run('DELETE FROM photos');
      });
      if (scope === 'all'){
        const keep = new Set(all("SELECT path FROM photos").map(r => r.path));
        for (const f of fs.readdirSync(uploads)) { if (/^ph_[0-9a-f]+\.(jpg|png|webp)$/.test(f) && !keep.has(f)) fs.unlinkSync(path.join(uploads, f)); }
      }
    },

    /* ---------- auth (server only) ---------- */
    otpPut(phone, codeHash, expiresAt){ run('INSERT INTO otp_requests (phone, code_hash, expires_at, attempts) VALUES (?, ?, ?, 0) ON CONFLICT(phone) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0', phone, codeHash, expiresAt); },
    otpGet(phone){ return get('SELECT * FROM otp_requests WHERE phone = ?', phone); },
    otpTry(phone){ run('UPDATE otp_requests SET attempts = attempts + 1 WHERE phone = ?', phone); },
    otpDel(phone){ run('DELETE FROM otp_requests WHERE phone = ?', phone); },
    sessionPut(hash, kind, subject, ttl){ const t = Date.now(); run('INSERT INTO sessions (token_hash, kind, subject_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?)', hash, kind, subject, t, t + ttl); },
    sessionGet(hash, kind){ const r = get('SELECT * FROM sessions WHERE token_hash = ? AND kind = ?', hash, kind); return r && r.expires_at > Date.now() ? r : null; },
    sessionDel(hash){ run('DELETE FROM sessions WHERE token_hash = ?', hash); },
    sessionsPrune(){ run('DELETE FROM sessions WHERE expires_at < ?', Date.now()); run('DELETE FROM otp_requests WHERE expires_at < ?', Date.now()); run('DELETE FROM vehicle_positions WHERE at < ?', Date.now() - 30 * 86400000); },
    aiLog(kind, subject, ok, ms){ run('INSERT INTO ai_requests (kind, subject_id, at, ok, ms) VALUES (?, ?, ?, ?, ?)', kind, subject || null, Date.now(), B(ok), ms || null); },
    aiCount(subject, since){ return get('SELECT COUNT(*) AS n FROM ai_requests WHERE subject_id = ? AND at >= ?', subject, since).n; },
    stats(){ const t = n => get(`SELECT COUNT(*) AS n FROM ${n}`).n; return {users: t('users'), staff: t('staff'), complaints: t('complaints'), pickups: t('pickups'), sales: t('recyclable_sales'), callbacks: t('callbacks'), notifications: t('notifications'), spots: t('spots'), routes: t('routes'), vehicles: t('vehicles')}; }
  };
  return store;
}

module.exports = {openStore};
