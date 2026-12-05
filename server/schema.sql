-- KasaTrace database schema (SQLite, used by the self-hosted Node.js server).
-- The production PostgreSQL + PostGIS version is in db/postgres/schema.sql.
-- Times are Unix milliseconds. *_json columns hold JSON text.

PRAGMA foreign_keys = ON;

-- ---------- system ----------
CREATE TABLE IF NOT EXISTS meta (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS counters (      -- running numbers for readable IDs (KT-1206-0453, PU-0012 ...)
  name       TEXT PRIMARY KEY,
  value      INTEGER NOT NULL
);

-- ---------- wards and people ----------
CREATE TABLE IF NOT EXISTS wards (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  dry_days   TEXT NOT NULL,                -- JSON list of weekdays, 0 = Sunday
  slot       TEXT NOT NULL,                -- usual collection time
  officer    TEXT,
  contractor TEXT
);

CREATE TABLE IF NOT EXISTS users (         -- citizens
  id          TEXT PRIMARY KEY,
  phone       TEXT NOT NULL UNIQUE CHECK (length(phone) = 10),
  name        TEXT NOT NULL DEFAULT '',
  address     TEXT NOT NULL DEFAULT '',
  street      TEXT NOT NULL DEFAULT '',
  street_key  TEXT NOT NULL DEFAULT '',    -- lower-case street, for grouping homes on one street
  ward_id     TEXT REFERENCES wards(id),
  prefs_json  TEXT NOT NULL DEFAULT '{}',  -- {two, start, five, via: app|sms|call}
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS users_street ON users(street_key);

CREATE TABLE IF NOT EXISTS staff (         -- ward officers, drivers, marshals
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('officer', 'driver', 'marshal', 'admin')),
  pin_hash    TEXT NOT NULL,               -- scrypt
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS otp_requests (  -- login codes (demo: always 1234, no SMS sent)
  phone       TEXT PRIMARY KEY,
  code_hash   TEXT NOT NULL,
  expires_at  INTEGER NOT NULL,
  attempts    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,            -- sha256 of the cookie value; the raw token is never stored
  kind        TEXT NOT NULL CHECK (kind IN ('citizen', 'staff')),
  subject_id  TEXT NOT NULL,               -- users.id or staff.id
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL
);

-- ---------- map ----------
CREATE TABLE IF NOT EXISTS spots (         -- green: give waste here, red: cleaned / no dumping, yellow: watched
  id           TEXT PRIMARY KEY,
  kind         TEXT NOT NULL CHECK (kind IN ('g', 'r', 'y')),
  x            REAL NOT NULL,              -- position on the drawn ward map
  y            REAL NOT NULL,
  lat          REAL,                       -- real GPS position, when known
  lng          REAL,
  name_json    TEXT NOT NULL,              -- {en, hi, kn}
  note_json    TEXT NOT NULL,
  hours_json   TEXT,
  accepts_json TEXT,
  facts        TEXT NOT NULL DEFAULT '',   -- local facts the AI uses to find the cause
  cleaned_at   INTEGER,
  updated_at   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS spot_reports (  -- every sighting at a spot (feeds the 7-day bars and the AI cause analysis)
  id           TEXT PRIMARY KEY,
  spot_id      TEXT NOT NULL REFERENCES spots(id) ON DELETE CASCADE,
  at           INTEGER NOT NULL,
  text         TEXT NOT NULL,
  source       TEXT NOT NULL CHECK (source IN ('seed', 'citizen', 'staff')),
  complaint_id TEXT
);
CREATE INDEX IF NOT EXISTS spot_reports_spot_at ON spot_reports(spot_id, at);
CREATE INDEX IF NOT EXISTS spot_reports_at ON spot_reports(at);

-- ---------- complaints ----------
CREATE TABLE IF NOT EXISTS photos (
  id          TEXT PRIMARY KEY,
  kind        TEXT NOT NULL CHECK (kind IN ('proof', 'pickup')),
  user_id     TEXT,
  ref_id      TEXT,                        -- complaint or pickup id
  mime        TEXT NOT NULL,
  bytes       INTEGER NOT NULL,
  path        TEXT NOT NULL,               -- file under server/data/uploads
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS complaints (
  id                TEXT PRIMARY KEY,      -- KT-MMDD-NNNN
  user_id           TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category          TEXT NOT NULL CHECK (category IN ('dumping', 'person', 'staff', 'missed', 'other')),
  place_key         TEXT NOT NULL DEFAULT '',
  place             TEXT NOT NULL DEFAULT '',
  street            TEXT NOT NULL DEFAULT '',
  spot_id           TEXT REFERENCES spots(id) ON DELETE SET NULL,
  details           TEXT NOT NULL DEFAULT '',
  details_key       TEXT,                  -- translatable text, e.g. missed_auto_detail
  details_vars_json TEXT,
  who               TEXT NOT NULL DEFAULT '',   -- unknown | house | vehicle | collector | sweeper | official
  proof             TEXT CHECK (proof IN ('photo', 'video')),
  ai_json           TEXT,                  -- AI photo check: {summary, types, severity}
  step              INTEGER NOT NULL DEFAULT 0 CHECK (step BETWEEN 0 AND 3),
  filed_at          INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL,
  resolved_at       INTEGER,               -- starts the 7-day clean check
  is_demo           INTEGER NOT NULL DEFAULT 0,
  map_x             REAL,
  map_y             REAL
);
CREATE INDEX IF NOT EXISTS complaints_user ON complaints(user_id, filed_at);
CREATE INDEX IF NOT EXISTS complaints_filed ON complaints(filed_at);

CREATE TABLE IF NOT EXISTS complaint_events (   -- the tracker timeline
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  complaint_id  TEXT NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  step          INTEGER NOT NULL CHECK (step BETWEEN 0 AND 3),
  at            INTEGER NOT NULL,
  actor         TEXT NOT NULL CHECK (actor IN ('citizen', 'staff', 'system')),
  note          TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS complaint_events_c ON complaint_events(complaint_id, at);

CREATE TABLE IF NOT EXISTS evidence (      -- officials only: never sent to the public map
  complaint_id  TEXT PRIMARY KEY REFERENCES complaints(id) ON DELETE CASCADE,
  user_id       TEXT NOT NULL,
  who           TEXT NOT NULL DEFAULT '',
  who_id        TEXT NOT NULL DEFAULT '',  -- house number, vehicle number or staff ID given by the citizen
  photo_id      TEXT REFERENCES photos(id) ON DELETE SET NULL,
  is_video      INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL
);

-- ---------- "the auto didn't come" ----------
CREATE TABLE IF NOT EXISTS missed_reports (
  id          TEXT PRIMARY KEY,
  day         TEXT NOT NULL,               -- YYYY-MM-DD
  street      TEXT NOT NULL,
  street_key  TEXT NOT NULL,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at          INTEGER NOT NULL,
  simulated   INTEGER NOT NULL DEFAULT 0   -- demo button: "add a neighbour's report"
);
CREATE INDEX IF NOT EXISTS missed_day_street ON missed_reports(day, street_key);

CREATE TABLE IF NOT EXISTS missed_alerts ( -- one contractor alert per street per day (3 homes)
  day           TEXT NOT NULL,
  street_key    TEXT NOT NULL,
  street        TEXT NOT NULL,
  at            INTEGER NOT NULL,
  complaint_id  TEXT REFERENCES complaints(id) ON DELETE SET NULL,
  PRIMARY KEY (day, street_key)
);

-- ---------- collection vehicles ----------
CREATE TABLE IF NOT EXISTS vehicles (
  vehicle_no    TEXT PRIMARY KEY,
  kind          TEXT NOT NULL CHECK (kind IN ('auto', 'truck')),
  driver_name   TEXT NOT NULL,
  driver_phone  TEXT
);

CREATE TABLE IF NOT EXISTS route_runs (    -- today's door-to-door route
  day           TEXT PRIMARY KEY,
  vehicle_no    TEXT NOT NULL,
  driver        TEXT NOT NULL,
  started_at    INTEGER NOT NULL,
  duration_ms   INTEGER NOT NULL,
  started_by    TEXT NOT NULL CHECK (started_by IN ('citizen', 'staff', 'gps'))
);

CREATE TABLE IF NOT EXISTS vehicle_positions (  -- live GPS feed (from BSWML trackers in production)
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_no    TEXT NOT NULL REFERENCES vehicles(vehicle_no),
  at            INTEGER NOT NULL,
  lat           REAL NOT NULL,
  lng           REAL NOT NULL,
  speed_kmh     REAL
);
CREATE INDEX IF NOT EXISTS vehicle_positions_v ON vehicle_positions(vehicle_no, at);

-- ---------- pickups ----------
CREATE TABLE IF NOT EXISTS pickups (
  id              TEXT PRIMARY KEY,        -- PU-NNNN
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  waste_type      TEXT NOT NULL CHECK (waste_type IN ('wet', 'dry', 'garden', 'bulky')),
  ai_type         TEXT,                    -- what the AI saw in the photo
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
  contact_name    TEXT,
  contact_phone   TEXT,
  price_estimate  INTEGER NOT NULL,        -- Rs 20 for each kg short of 7 kg; free from 7 kg
  otp             TEXT NOT NULL,           -- shown to the driver at handover
  status          TEXT NOT NULL CHECK (status IN ('finding', 'scheduled', 'onway', 'arrived', 'done', 'cancelled')),
  driver_json     TEXT,
  assigned_by     TEXT,
  created_at      INTEGER NOT NULL,
  onway_at        INTEGER,
  arrived_at      INTEGER,
  done_at         INTEGER,
  cancelled_at    INTEGER,
  final_kg        REAL,                    -- weighed by the driver
  final_price     INTEGER,
  photo_id        TEXT REFERENCES photos(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS pickups_user ON pickups(user_id, created_at);
CREATE INDEX IF NOT EXISTS pickups_status ON pickups(status);

-- ---------- recyclables ----------
CREATE TABLE IF NOT EXISTS recycle_rates (
  material      TEXT PRIMARY KEY,          -- news, card, pet, hard, alu, books
  rate_per_kg   INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS recyclable_sales (
  id            TEXT PRIMARY KEY,          -- SL-NNNN
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  items_json    TEXT NOT NULL,             -- kg per material
  kg            REAL NOT NULL,
  amount        INTEGER NOT NULL,
  slot_at       INTEGER NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('booked', 'collected', 'paid')),
  contact_name  TEXT,
  contact_phone TEXT,
  address       TEXT,
  created_at    INTEGER NOT NULL,
  collected_at  INTEGER,
  paid_at       INTEGER,
  final_kg      REAL,
  final_amount  INTEGER,
  is_demo       INTEGER NOT NULL DEFAULT 0  -- sample history for a new demo citizen
);
CREATE INDEX IF NOT EXISTS sales_user ON recyclable_sales(user_id, created_at);

-- ---------- call-backs ----------
CREATE TABLE IF NOT EXISTS callbacks (
  id            TEXT PRIMARY KEY,          -- KT-CB-NNNN
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  contact_name  TEXT,
  contact_phone TEXT,
  street        TEXT,
  message       TEXT NOT NULL,
  category      TEXT NOT NULL CHECK (category IN ('missed', 'dumping', 'staff', 'billing', 'app', 'other')),
  urgency       TEXT NOT NULL CHECK (urgency IN ('low', 'medium', 'high')),
  department    TEXT NOT NULL DEFAULT '',
  summary       TEXT NOT NULL DEFAULT '',
  advice        TEXT NOT NULL DEFAULT '',
  ai_triaged    INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL CHECK (status IN ('open', 'called', 'closed')),
  note          TEXT NOT NULL DEFAULT '',
  created_at    INTEGER NOT NULL,
  closed_at     INTEGER
);

-- ---------- notifications (app, SMS, call) ----------
CREATE TABLE IF NOT EXISTS notifications (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title_key   TEXT NOT NULL,               -- translated in the app (English, Hindi, Kannada)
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

-- ---------- AI usage (rate limits and audit) ----------
CREATE TABLE IF NOT EXISTS ai_requests (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  kind        TEXT NOT NULL,               -- photo | weigh | spot | callback | chat
  subject_id  TEXT,
  at          INTEGER NOT NULL,
  ok          INTEGER NOT NULL,
  ms          INTEGER
);
CREATE INDEX IF NOT EXISTS ai_requests_at ON ai_requests(at);
