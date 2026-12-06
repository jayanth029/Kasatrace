-- KasaTrace database schema, version 2 (SQLite, used by the Node.js server).
-- The production PostgreSQL + PostGIS version is in db/postgres/schema.sql.
-- Times are Unix milliseconds. *_json columns hold JSON text. Positions are WGS84 latitude/longitude.

PRAGMA foreign_keys = ON;

-- ---------- system ----------
CREATE TABLE IF NOT EXISTS meta (          -- settings (presentation simulation, schedule), recycling rates, seed marker
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS counters (      -- running numbers for readable IDs (KT-1206-0453, PU-0012 ...)
  name       TEXT PRIMARY KEY,
  value      INTEGER NOT NULL
);

-- ---------- people ----------
CREATE TABLE IF NOT EXISTS users (         -- citizens
  id           TEXT PRIMARY KEY,
  phone        TEXT NOT NULL UNIQUE CHECK (length(phone) = 10),
  name         TEXT NOT NULL DEFAULT '',
  address      TEXT NOT NULL DEFAULT '',
  street       TEXT NOT NULL DEFAULT '',   -- the citizen's street: groups "auto didn't come" reports
  street_key   TEXT NOT NULL DEFAULT '',
  ward_id      TEXT,
  prefs_json   TEXT NOT NULL DEFAULT '{}', -- {two, start, five, via: app|sms|call}
  verify_json  TEXT NOT NULL DEFAULT '{"status":"none"}',  -- home confirmed by location, no ID: {status: none|pending|verified|rejected,
                                           --   method: gps|map, acc (metres), by: gps|office, submittedAt, proposed [lat, lng], near {routeId, m},
                                           --   reviewedAt, reviewedBy, reason, next (a new hand-placed pin waiting; the current home stays), nextReason}
  route_id     TEXT,                       -- the collection route: matched from the phone's location, or set by the ward office
  home_lat     REAL,                       -- the confirmed home pin
  home_lng     REAL,
  created_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS users_street ON users(street_key);
CREATE INDEX IF NOT EXISTS users_route ON users(route_id);

CREATE TABLE IF NOT EXISTS staff (         -- ward officers, drivers, marshals, call-centre agents
  id             TEXT PRIMARY KEY,         -- login ID
  name           TEXT NOT NULL,
  role           TEXT NOT NULL CHECK (role IN ('officer', 'driver', 'marshal', 'agent')),
  phone          TEXT NOT NULL DEFAULT '',
  vehicle_no     TEXT,                     -- drivers: the vehicle they drive
  active         INTEGER NOT NULL DEFAULT 1,
  pin_hash       TEXT NOT NULL,            -- scrypt
  created_at     INTEGER NOT NULL,
  last_login_at  INTEGER
);

CREATE TABLE IF NOT EXISTS otp_requests (  -- login codes (OTP 1234 for now; an SMS provider can be added)
  phone       TEXT PRIMARY KEY,
  code_hash   TEXT NOT NULL,
  expires_at  INTEGER NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,            -- sha256 of the cookie value; the raw token is never stored
  kind        TEXT NOT NULL CHECK (kind IN ('citizen', 'staff')),
  subject_id  TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);

-- ---------- the map ----------
CREATE TABLE IF NOT EXISTS spots (         -- green: give waste here, red: cleaned / no dumping, yellow: watched
  id             TEXT PRIMARY KEY,
  kind           TEXT NOT NULL CHECK (kind IN ('g', 'r', 'y')),
  lat            REAL NOT NULL,
  lng            REAL NOT NULL,
  x              REAL, y REAL,             -- position on the drawn map (offline fallback)
  name_json      TEXT NOT NULL,            -- {en, hi, kn}
  note_json      TEXT NOT NULL,
  hours_json     TEXT,
  accepts_json   TEXT,
  facts          TEXT NOT NULL DEFAULT '', -- local facts the AI uses to find the cause
  cleaned_at     INTEGER,
  clean_photo_id TEXT,
  updated_at     INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS spot_reports (  -- every sighting at a place (7-day bars and AI cause analysis)
  id           TEXT PRIMARY KEY,
  spot_id      TEXT NOT NULL REFERENCES spots(id) ON DELETE CASCADE,
  at           INTEGER NOT NULL,
  text         TEXT NOT NULL,
  source       TEXT NOT NULL CHECK (source IN ('seed', 'citizen', 'staff')),
  complaint_id TEXT
);
CREATE INDEX IF NOT EXISTS spot_reports_spot_at ON spot_reports(spot_id, at);
CREATE INDEX IF NOT EXISTS spot_reports_at ON spot_reports(at);

-- ---------- photos (complaint proof, pickups); no ID proofs are kept ----------
CREATE TABLE IF NOT EXISTS photos (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('proof', 'pickup')),
  user_id     TEXT,
  ref_id      TEXT,
  mime        TEXT NOT NULL,
  bytes       INTEGER NOT NULL,
  path        TEXT NOT NULL,               -- file under server/data/uploads
  created_at  INTEGER NOT NULL
);

-- ---------- complaints ----------
CREATE TABLE IF NOT EXISTS complaints (
  id                TEXT PRIMARY KEY,      -- KT-MMDD-NNNN
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category          TEXT NOT NULL CHECK (category IN ('dumping', 'person', 'staff', 'missed', 'other')),
  place_key         TEXT NOT NULL DEFAULT '',
  place             TEXT NOT NULL DEFAULT '',
  street            TEXT NOT NULL DEFAULT '',
  spot_id           TEXT REFERENCES spots(id) ON DELETE SET NULL,
  details           TEXT NOT NULL DEFAULT '',
  details_key       TEXT,
  details_vars_json TEXT,
  who               TEXT NOT NULL DEFAULT '',
  proof             TEXT CHECK (proof IN ('photo', 'video')),
  ai_json           TEXT,
  step              INTEGER NOT NULL DEFAULT 0 CHECK (step BETWEEN 0 AND 3),
  lat               REAL,                  -- from the citizen's GPS, home pin or the place
  lng               REAL,
  map_x             REAL, map_y REAL,
  assignee          TEXT,                  -- staff member handling it
  assignee_name     TEXT NOT NULL DEFAULT '',
  filed_by          TEXT NOT NULL DEFAULT 'citizen' CHECK (filed_by IN ('citizen', 'agent', 'system')),
  filed_at          INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL,
  resolved_at       INTEGER,
  is_demo           INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS complaints_user ON complaints(user_id, filed_at);
CREATE INDEX IF NOT EXISTS complaints_filed ON complaints(filed_at);

CREATE TABLE IF NOT EXISTS complaint_events (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  complaint_id  TEXT NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  step          INTEGER NOT NULL CHECK (step BETWEEN 0 AND 3),
  at            INTEGER NOT NULL,
  actor         TEXT NOT NULL CHECK (actor IN ('citizen', 'staff', 'system')),
  staff_id      TEXT,
  staff_name    TEXT NOT NULL DEFAULT '',
  photo_id      TEXT,                      -- e.g. a marshal's "cleaned" photo
  note          TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS complaint_events_c ON complaint_events(complaint_id, at);

CREATE TABLE IF NOT EXISTS evidence (      -- officials only: never sent to the public map
  complaint_id  TEXT PRIMARY KEY REFERENCES complaints(id) ON DELETE CASCADE,
  user_id       TEXT NOT NULL,
  who           TEXT NOT NULL DEFAULT '',
  who_id        TEXT NOT NULL DEFAULT '',
  photo_id      TEXT REFERENCES photos(id) ON DELETE SET NULL,
  is_video      INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL
);

-- ---------- "the auto didn't come" ----------
CREATE TABLE IF NOT EXISTS missed_reports (
  id          TEXT PRIMARY KEY,
  day         TEXT NOT NULL,
  street      TEXT NOT NULL,
  street_key  TEXT NOT NULL,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at          INTEGER NOT NULL,
  simulated   INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS missed_day_street ON missed_reports(day, street_key);

CREATE TABLE IF NOT EXISTS missed_alerts (
  day           TEXT NOT NULL,
  street_key    TEXT NOT NULL,
  street        TEXT NOT NULL,
  at            INTEGER NOT NULL,
  complaint_id  TEXT REFERENCES complaints(id) ON DELETE SET NULL,
  PRIMARY KEY (day, street_key)
);

-- ---------- fleet, routes and live tracking ----------
CREATE TABLE IF NOT EXISTS vehicles (
  vehicle_no       TEXT PRIMARY KEY,
  kind             TEXT NOT NULL CHECK (kind IN ('auto', 'truck')),
  driver_name      TEXT NOT NULL DEFAULT '',
  driver_phone     TEXT NOT NULL DEFAULT '',
  route_id         TEXT,
  pickups          INTEGER NOT NULL DEFAULT 0,  -- used for home pickups
  status           TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok', 'broken', 'spare', 'off')),
  pos_json         TEXT,                        -- latest GPS fix {lat, lng, at, speed, heading, acc}
  broken_at        INTEGER,
  broken_pos_json  TEXT,
  note             TEXT NOT NULL DEFAULT '',
  updated_at       INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS routes (        -- collection routes ("areas"): streets, the vehicle on it, its path on the map
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  streets_json  TEXT NOT NULL DEFAULT '[]',
  vehicle_no    TEXT REFERENCES vehicles(vehicle_no) ON DELETE SET NULL,
  color         TEXT NOT NULL DEFAULT '#0B7A47',
  path_json     TEXT NOT NULL DEFAULT '[]', -- [[lat, lng], ...]
  path_xy_json  TEXT NOT NULL DEFAULT '[]', -- the same path on the drawn map
  active        INTEGER NOT NULL DEFAULT 1,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS runs (          -- one collection run per route per day
  day            TEXT NOT NULL,
  route_id       TEXT NOT NULL,
  vehicle_no     TEXT,
  driver_id      TEXT,
  started_at     INTEGER NOT NULL,
  ended_at       INTEGER,
  source         TEXT NOT NULL CHECK (source IN ('gps', 'sim')),
  replaced_from  TEXT,                     -- the vehicle that broke down, when a replacement took over
  PRIMARY KEY (day, route_id)
);

CREATE TABLE IF NOT EXISTS vehicle_positions (  -- GPS trail from drivers' phones (and later, BSWML trackers)
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_no    TEXT NOT NULL,
  at            INTEGER NOT NULL,
  lat           REAL NOT NULL,
  lng           REAL NOT NULL,
  speed_kmh     REAL,
  heading       REAL,
  accuracy_m    REAL
);
CREATE INDEX IF NOT EXISTS vehicle_positions_v ON vehicle_positions(vehicle_no, at);

-- ---------- pickups ----------
CREATE TABLE IF NOT EXISTS pickups (
  id              TEXT PRIMARY KEY,        -- PU-NNNN
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  waste_type      TEXT NOT NULL CHECK (waste_type IN ('wet', 'dry', 'garden', 'bulky')),
  ai_type         TEXT,
  est_kg          REAL NOT NULL,
  est_min_kg      REAL NOT NULL,
  est_max_kg      REAL NOT NULL,
  est_items_json  TEXT NOT NULL DEFAULT '[]',
  est_note        TEXT NOT NULL DEFAULT '',
  est_source      TEXT NOT NULL CHECK (est_source IN ('ai', 'size')),
  est_size        TEXT CHECK (est_size IN ('s', 'm', 'l')),
  vehicle         TEXT NOT NULL CHECK (vehicle IN ('auto', 'truck')),
  ai_vehicle      TEXT,
  slot            TEXT NOT NULL CHECK (slot IN ('now', 'eve', 'tmr')),
  address         TEXT NOT NULL,
  home_lat        REAL, home_lng REAL,
  contact_name    TEXT,
  contact_phone   TEXT,
  price_estimate  INTEGER NOT NULL,
  otp             TEXT NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('finding', 'scheduled', 'onway', 'arrived', 'done', 'cancelled')),
  vehicle_no      TEXT,
  driver_id       TEXT,
  driver_json     TEXT,
  assigned_by     TEXT,
  created_at      INTEGER NOT NULL,
  onway_at        INTEGER, arrived_at INTEGER, done_at INTEGER, cancelled_at INTEGER,
  final_kg        REAL,
  final_price     INTEGER,
  photo_id        TEXT REFERENCES photos(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS pickups_user ON pickups(user_id, created_at);
CREATE INDEX IF NOT EXISTS pickups_status ON pickups(status);

-- ---------- recyclables ----------
CREATE TABLE IF NOT EXISTS recyclable_sales (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  items_json    TEXT NOT NULL,
  kg            REAL NOT NULL,
  amount        INTEGER NOT NULL,
  slot_at       INTEGER NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('booked', 'collected', 'paid')),
  contact_name  TEXT, contact_phone TEXT, address TEXT,
  created_at    INTEGER NOT NULL,
  collected_at  INTEGER, paid_at INTEGER,
  collected_by  TEXT,
  final_kg      REAL, final_amount INTEGER,
  is_demo       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS sales_user ON recyclable_sales(user_id, created_at);

-- ---------- call-backs ----------
CREATE TABLE IF NOT EXISTS callbacks (
  id            TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_name  TEXT, contact_phone TEXT, street TEXT,
  message       TEXT NOT NULL,
  category      TEXT NOT NULL CHECK (category IN ('missed', 'dumping', 'staff', 'billing', 'app', 'other')),
  urgency       TEXT NOT NULL CHECK (urgency IN ('low', 'medium', 'high')),
  department    TEXT NOT NULL DEFAULT '',
  summary       TEXT NOT NULL DEFAULT '',
  advice        TEXT NOT NULL DEFAULT '',
  ai_triaged    INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL CHECK (status IN ('open', 'called', 'closed')),
  handled_by    TEXT,
  note          TEXT NOT NULL DEFAULT '',
  created_at    INTEGER NOT NULL,
  closed_at     INTEGER
);

-- ---------- notifications and notices ----------
CREATE TABLE IF NOT EXISTS notifications (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title_key   TEXT NOT NULL,
  body_key    TEXT NOT NULL,
  vars_json   TEXT NOT NULL DEFAULT '{}',
  channel     TEXT NOT NULL CHECK (channel IN ('app', 'sms', 'call')),
  icon        TEXT NOT NULL DEFAULT 'bell',
  is_read     INTEGER NOT NULL DEFAULT 0,
  dedupe_key  TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe ON notifications(user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS notices (       -- messages staff sent to a route's citizens
  id          TEXT PRIMARY KEY,
  route_id    TEXT,
  route_name  TEXT NOT NULL DEFAULT '',
  message     TEXT NOT NULL,
  sent_by     TEXT NOT NULL,
  sent_to     INTEGER NOT NULL DEFAULT 0,
  at          INTEGER NOT NULL
);

-- ---------- AI usage ----------
CREATE TABLE IF NOT EXISTS ai_requests (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  kind        TEXT NOT NULL,
  subject_id  TEXT,
  at          INTEGER NOT NULL,
  ok          INTEGER NOT NULL,
  ms          INTEGER
);
CREATE INDEX IF NOT EXISTS ai_requests_at ON ai_requests(at);

PRAGMA user_version = 2;
