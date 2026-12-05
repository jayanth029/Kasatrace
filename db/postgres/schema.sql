-- KasaTrace production schema for PostgreSQL 15+ (works on Supabase, AWS RDS, or the city's own servers).
-- Same data model as the SQLite schema the demo server uses (server/schema.sql), with:
--   * real types (timestamptz, jsonb, enums), foreign keys and checks
--   * map positions as lat/lng, plus a PostGIS geography column and spatial index when PostGIS is installed
--   * row-level security: a citizen sees only their own rows; staff see their ward
--   * the business rules that belong in the database (7-day counts, red-to-yellow spots, one alert per street per day)
-- The API sets who is asking at the start of each request:
--   SELECT set_config('app.user_id', '<citizen id>', true);   or   SELECT set_config('app.staff_id', '<staff id>', true);
-- Run with:  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/postgres/schema.sql

BEGIN;

CREATE SCHEMA IF NOT EXISTS kasatrace;
SET search_path = kasatrace, public;

-- PostGIS is optional: everything works without it, and spatial queries switch on when it is there.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'postgis') THEN
    CREATE EXTENSION IF NOT EXISTS postgis;
  END IF;
END $$;

-- ---------- types ----------
DO $$ BEGIN
  CREATE TYPE complaint_category AS ENUM ('dumping', 'person', 'staff', 'missed', 'other');
  CREATE TYPE spot_kind          AS ENUM ('g', 'r', 'y');            -- give waste here / cleaned, no dumping / watched
  CREATE TYPE actor_kind         AS ENUM ('citizen', 'staff', 'system');
  CREATE TYPE waste_type         AS ENUM ('wet', 'dry', 'garden', 'bulky');
  CREATE TYPE vehicle_kind       AS ENUM ('auto', 'truck');
  CREATE TYPE pickup_slot        AS ENUM ('now', 'eve', 'tmr');
  CREATE TYPE pickup_status      AS ENUM ('finding', 'scheduled', 'onway', 'arrived', 'done', 'cancelled');
  CREATE TYPE sale_status        AS ENUM ('booked', 'collected', 'paid');
  CREATE TYPE callback_status    AS ENUM ('open', 'called', 'closed');
  CREATE TYPE urgency            AS ENUM ('low', 'medium', 'high');
  CREATE TYPE channel            AS ENUM ('app', 'sms', 'call');
  CREATE TYPE staff_role         AS ENUM ('officer', 'driver', 'marshal', 'admin');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------- wards and people ----------
CREATE TABLE IF NOT EXISTS wards (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  dry_days    smallint[] NOT NULL DEFAULT '{2,5}',      -- 0 = Sunday
  slot        text NOT NULL DEFAULT '7:30-7:50 AM',
  officer     text,
  contractor  text,
  timezone    text NOT NULL DEFAULT 'Asia/Kolkata'
);

CREATE TABLE IF NOT EXISTS users (                      -- citizens
  id          text PRIMARY KEY DEFAULT 'U' || substr(md5(random()::text), 1, 10),
  phone       text NOT NULL UNIQUE CHECK (phone ~ '^[0-9]{10}$'),
  name        text NOT NULL DEFAULT '' CHECK (length(name) <= 60),
  address     text NOT NULL DEFAULT '' CHECK (length(address) <= 300),
  street      text NOT NULL DEFAULT '' CHECK (length(street) <= 60),
  street_key  text GENERATED ALWAYS AS (lower(btrim(regexp_replace(street, '\s+', ' ', 'g')))) STORED,
  ward_id     text REFERENCES wards(id),
  lang        text NOT NULL DEFAULT 'en' CHECK (lang IN ('en', 'hi', 'kn')),
  prefs       jsonb NOT NULL DEFAULT '{"two": true, "start": true, "five": true, "via": "app"}',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS users_street ON users (ward_id, street_key);

CREATE TABLE IF NOT EXISTS staff (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  role        staff_role NOT NULL,
  ward_id     text REFERENCES wards(id),
  pin_hash    text NOT NULL,                             -- scrypt or bcrypt, never the PIN
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  text PRIMARY KEY,                          -- sha256 of the cookie value
  user_id     text REFERENCES users(id) ON DELETE CASCADE,
  staff_id    text REFERENCES staff(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  CHECK ((user_id IS NULL) <> (staff_id IS NULL))
);

CREATE TABLE IF NOT EXISTS otp_requests (
  phone       text PRIMARY KEY,
  code_hash   text NOT NULL,
  expires_at  timestamptz NOT NULL,
  attempts    smallint NOT NULL DEFAULT 0 CHECK (attempts <= 10)
);

-- ---------- the map ----------
CREATE TABLE IF NOT EXISTS spots (
  id          text PRIMARY KEY,
  ward_id     text REFERENCES wards(id),
  kind        spot_kind NOT NULL,
  lat         double precision CHECK (lat BETWEEN -90 AND 90),
  lng         double precision CHECK (lng BETWEEN -180 AND 180),
  map_x       real, map_y real,                          -- position on the drawn ward map in the app
  name        jsonb NOT NULL,                            -- {"en": ..., "hi": ..., "kn": ...}
  note        jsonb NOT NULL DEFAULT '{}',
  hours       jsonb,
  accepts     jsonb,
  facts       text NOT NULL DEFAULT '',                  -- local facts for the AI cause analysis
  cleaned_at  timestamptz,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (name ? 'en')
);

CREATE TABLE IF NOT EXISTS spot_reports (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  spot_id       text NOT NULL REFERENCES spots(id) ON DELETE CASCADE,
  at            timestamptz NOT NULL DEFAULT now(),
  text          text NOT NULL CHECK (length(text) <= 200),
  source        actor_kind NOT NULL DEFAULT 'citizen',
  complaint_id  text
);
CREATE INDEX IF NOT EXISTS spot_reports_spot_at ON spot_reports (spot_id, at DESC);

-- ---------- complaints ----------
CREATE SEQUENCE IF NOT EXISTS complaint_seq START 451;

CREATE TABLE IF NOT EXISTS photos (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     text REFERENCES users(id) ON DELETE SET NULL,
  purpose     text NOT NULL CHECK (purpose IN ('proof', 'pickup')),
  storage_key text NOT NULL,                             -- object-storage key (S3, Supabase Storage, ...)
  mime        text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp', 'video/mp4')),
  bytes       integer NOT NULL CHECK (bytes > 0 AND bytes <= 20 * 1024 * 1024),
  faces_blurred boolean NOT NULL DEFAULT false,          -- "trace the cause, not the culprit"
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS complaints (
  id            text PRIMARY KEY DEFAULT 'KT-' || to_char(now() AT TIME ZONE 'Asia/Kolkata', 'MMDD') || '-' || lpad(nextval('kasatrace.complaint_seq')::text, 4, '0'),
  user_id       text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ward_id       text REFERENCES wards(id),
  category      complaint_category NOT NULL,
  place         text NOT NULL DEFAULT '' CHECK (length(place) <= 160),
  street        text NOT NULL DEFAULT '',
  spot_id       text REFERENCES spots(id) ON DELETE SET NULL,
  details       text NOT NULL DEFAULT '' CHECK (length(details) <= 1000),
  details_key   text,
  details_vars  jsonb,
  who           text NOT NULL DEFAULT '' CHECK (who IN ('', 'unknown', 'house', 'vehicle', 'collector', 'sweeper', 'official')),
  proof         text CHECK (proof IN ('photo', 'video')),
  ai            jsonb,                                   -- AI photo check: {summary, types, severity}
  step          smallint NOT NULL DEFAULT 0 CHECK (step BETWEEN 0 AND 3),
  lat           double precision, lng double precision,
  map_x         real, map_y real,
  filed_at      timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  resolved_at   timestamptz,
  is_demo       boolean NOT NULL DEFAULT false,
  CHECK (category <> 'person' OR proof IS NOT NULL),     -- a report about a person needs proof
  CHECK ((step = 3) = (resolved_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS complaints_user ON complaints (user_id, filed_at DESC);
CREATE INDEX IF NOT EXISTS complaints_open ON complaints (ward_id, filed_at) WHERE step < 3;

CREATE TABLE IF NOT EXISTS complaint_events (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  complaint_id  text NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  step          smallint NOT NULL CHECK (step BETWEEN 0 AND 3),
  at            timestamptz NOT NULL DEFAULT now(),
  actor         actor_kind NOT NULL,
  staff_id      text REFERENCES staff(id),
  note          text NOT NULL DEFAULT '' CHECK (length(note) <= 300)
);
CREATE INDEX IF NOT EXISTS complaint_events_c ON complaint_events (complaint_id, at);

CREATE TABLE IF NOT EXISTS evidence (                    -- officials only
  complaint_id  text PRIMARY KEY REFERENCES complaints(id) ON DELETE CASCADE,
  user_id       text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  who           text NOT NULL DEFAULT '',
  who_id        text NOT NULL DEFAULT '' CHECK (length(who_id) <= 80),
  photo_id      uuid REFERENCES photos(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- ---------- "the auto didn't come" ----------
CREATE TABLE IF NOT EXISTS missed_reports (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  day         date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::date,
  ward_id     text REFERENCES wards(id),
  street      text NOT NULL,
  street_key  text NOT NULL,
  user_id     text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at          timestamptz NOT NULL DEFAULT now(),
  simulated   boolean NOT NULL DEFAULT false
);
-- one real report per home per street per day
CREATE UNIQUE INDEX IF NOT EXISTS missed_one_per_home ON missed_reports (day, street_key, user_id) WHERE NOT simulated;
CREATE INDEX IF NOT EXISTS missed_day_street ON missed_reports (day, street_key);

CREATE TABLE IF NOT EXISTS missed_alerts (
  day           date NOT NULL,
  street_key    text NOT NULL,
  street        text NOT NULL,
  at            timestamptz NOT NULL DEFAULT now(),
  complaint_id  text REFERENCES complaints(id) ON DELETE SET NULL,
  PRIMARY KEY (day, street_key)                           -- at most one contractor alert per street per day
);

-- ---------- vehicles ----------
CREATE TABLE IF NOT EXISTS vehicles (
  vehicle_no    text PRIMARY KEY,
  kind          vehicle_kind NOT NULL,
  ward_id       text REFERENCES wards(id),
  driver_name   text NOT NULL,
  driver_phone  text
);
CREATE TABLE IF NOT EXISTS route_runs (
  day           date NOT NULL,
  vehicle_no    text NOT NULL REFERENCES vehicles(vehicle_no),
  started_at    timestamptz NOT NULL,
  finished_at   timestamptz,
  started_by    actor_kind NOT NULL DEFAULT 'staff',
  PRIMARY KEY (day, vehicle_no)
);
CREATE TABLE IF NOT EXISTS vehicle_positions (           -- GPS feed from BSWML's trackers (partition by month at city scale)
  vehicle_no    text NOT NULL REFERENCES vehicles(vehicle_no),
  at            timestamptz NOT NULL,
  lat           double precision NOT NULL,
  lng           double precision NOT NULL,
  speed_kmh     real,
  PRIMARY KEY (vehicle_no, at)
);

-- ---------- pickups ----------
CREATE SEQUENCE IF NOT EXISTS pickup_seq;
CREATE TABLE IF NOT EXISTS pickups (
  id              text PRIMARY KEY DEFAULT 'PU-' || lpad(nextval('kasatrace.pickup_seq')::text, 4, '0'),
  user_id         text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  waste           waste_type NOT NULL,
  ai_waste        waste_type,
  est_kg          numeric(7,1) NOT NULL CHECK (est_kg > 0),
  est_min_kg      numeric(7,1) NOT NULL,
  est_max_kg      numeric(7,1) NOT NULL,
  est_items       jsonb NOT NULL DEFAULT '[]',
  est_source      text NOT NULL CHECK (est_source IN ('ai', 'size')),
  vehicle         vehicle_kind NOT NULL,
  slot            pickup_slot NOT NULL,
  address         text NOT NULL,
  price_estimate  integer NOT NULL CHECK (price_estimate >= 0),
  otp             text NOT NULL CHECK (otp ~ '^[0-9]{4}$'),
  status          pickup_status NOT NULL,
  driver_vehicle  text REFERENCES vehicles(vehicle_no),
  created_at      timestamptz NOT NULL DEFAULT now(),
  onway_at        timestamptz, arrived_at timestamptz, done_at timestamptz, cancelled_at timestamptz,
  final_kg        numeric(7,1),
  final_price     integer,
  photo_id        uuid REFERENCES photos(id) ON DELETE SET NULL,
  CHECK (est_min_kg <= est_kg AND est_kg <= est_max_kg)
);
CREATE INDEX IF NOT EXISTS pickups_active ON pickups (status, created_at) WHERE status IN ('finding', 'scheduled', 'onway', 'arrived');

-- ---------- recyclables ----------
CREATE TABLE IF NOT EXISTS recycle_rates (
  material      text PRIMARY KEY,
  rate_per_kg   integer NOT NULL CHECK (rate_per_kg >= 0),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE SEQUENCE IF NOT EXISTS sale_seq;
CREATE TABLE IF NOT EXISTS recyclable_sales (
  id            text PRIMARY KEY DEFAULT 'SL-' || lpad(nextval('kasatrace.sale_seq')::text, 4, '0'),
  user_id       text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  items         jsonb NOT NULL,                          -- {"news": 5, "alu": 1, ...} in kg
  kg            numeric(7,1) NOT NULL CHECK (kg > 0),
  amount        integer NOT NULL CHECK (amount >= 0),
  slot_at       timestamptz NOT NULL,
  status        sale_status NOT NULL DEFAULT 'booked',
  created_at    timestamptz NOT NULL DEFAULT now(),
  collected_at  timestamptz, paid_at timestamptz,
  final_kg      numeric(7,1), final_amount integer,
  upi_ref       text
);

-- ---------- call-backs ----------
CREATE SEQUENCE IF NOT EXISTS callback_seq;
CREATE TABLE IF NOT EXISTS callbacks (
  id            text PRIMARY KEY DEFAULT 'KT-CB-' || lpad(nextval('kasatrace.callback_seq')::text, 4, '0'),
  user_id       text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message       text NOT NULL CHECK (length(message) BETWEEN 5 AND 1500),
  category      text NOT NULL CHECK (category IN ('missed', 'dumping', 'staff', 'billing', 'app', 'other')),
  urgency       urgency NOT NULL DEFAULT 'medium',
  department    text NOT NULL DEFAULT '',
  summary       text NOT NULL DEFAULT '',
  advice        text NOT NULL DEFAULT '',
  ai_triaged    boolean NOT NULL DEFAULT false,
  status        callback_status NOT NULL DEFAULT 'open',
  handled_by    text REFERENCES staff(id),
  note          text NOT NULL DEFAULT '',
  created_at    timestamptz NOT NULL DEFAULT now(),
  closed_at     timestamptz
);

-- ---------- notifications ----------
CREATE TABLE IF NOT EXISTS notifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title_key   text NOT NULL,                             -- translated by the app (en, hi, kn)
  body_key    text NOT NULL,
  vars        jsonb NOT NULL DEFAULT '{}',
  channel     channel NOT NULL DEFAULT 'app',
  icon        text NOT NULL DEFAULT 'bell',
  is_read     boolean NOT NULL DEFAULT false,
  dedupe_key  text,
  sent_at     timestamptz,                               -- when the SMS / call provider confirmed it
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user ON notifications (user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe ON notifications (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS ai_requests (                 -- AI usage: rate limits and audit
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind        text NOT NULL CHECK (kind IN ('photo', 'weigh', 'spot', 'callback', 'chat')),
  user_id     text REFERENCES users(id) ON DELETE SET NULL,
  staff_id    text REFERENCES staff(id) ON DELETE SET NULL,
  at          timestamptz NOT NULL DEFAULT now(),
  ok          boolean NOT NULL,
  ms          integer
);

-- ---------- spatial columns (only with PostGIS) ----------
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'postgis') THEN
    EXECUTE $q$ALTER TABLE kasatrace.spots ADD COLUMN IF NOT EXISTS geog geography(Point, 4326)
      GENERATED ALWAYS AS (CASE WHEN lat IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography END) STORED$q$;
    EXECUTE $q$ALTER TABLE kasatrace.complaints ADD COLUMN IF NOT EXISTS geog geography(Point, 4326)
      GENERATED ALWAYS AS (CASE WHEN lat IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography END) STORED$q$;
    EXECUTE 'CREATE INDEX IF NOT EXISTS spots_geog ON kasatrace.spots USING gist (geog)';
    EXECUTE 'CREATE INDEX IF NOT EXISTS complaints_geog ON kasatrace.complaints USING gist (geog)';
    EXECUTE 'CREATE INDEX IF NOT EXISTS vehicle_positions_geog ON kasatrace.vehicle_positions USING gist ((ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography))';
  END IF;
END $$;

-- ---------- rules that live in the database ----------
CREATE OR REPLACE FUNCTION touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS complaints_touch ON complaints;
CREATE TRIGGER complaints_touch BEFORE UPDATE ON complaints FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Every step change is recorded on the timeline; steps only move forward.
CREATE OR REPLACE FUNCTION complaint_step_log() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO complaint_events (complaint_id, step, at, actor) VALUES (NEW.id, 0, NEW.filed_at, 'citizen');
    IF NEW.step > 0 THEN   -- e.g. a missed-pickup complaint opened by the system already at "contractor alerted"
      INSERT INTO complaint_events (complaint_id, step, at, actor, note) VALUES (NEW.id, NEW.step, NEW.filed_at, 'system', 'Opened automatically');
    END IF;
  ELSIF NEW.step < OLD.step THEN
    RAISE EXCEPTION 'complaint % cannot go back from step % to %', OLD.id, OLD.step, NEW.step;
  ELSIF NEW.step > OLD.step THEN
    INSERT INTO complaint_events (complaint_id, step, actor, staff_id, note)
    VALUES (NEW.id, NEW.step, CASE WHEN current_setting('app.staff_id', true) <> '' THEN 'staff' ELSE 'system' END::actor_kind,
            NULLIF(current_setting('app.staff_id', true), ''), COALESCE(current_setting('app.note', true), ''));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS complaints_step_log ON complaints;
CREATE TRIGGER complaints_step_log AFTER INSERT OR UPDATE OF step ON complaints FOR EACH ROW EXECUTE FUNCTION complaint_step_log();

-- A cleaned (red) spot goes back under watch (yellow) after 3 reports in 7 days.
CREATE OR REPLACE FUNCTION spot_rewatch() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s spots%ROWTYPE; n integer;
BEGIN
  SELECT * INTO s FROM spots WHERE id = NEW.spot_id;
  IF s.kind = 'r' THEN
    SELECT count(*) INTO n FROM spot_reports
     WHERE spot_id = NEW.spot_id AND at >= greatest(now() - interval '7 days', coalesce(s.cleaned_at, '-infinity'));
    IF n >= 3 THEN UPDATE spots SET kind = 'y', updated_at = now() WHERE id = s.id; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS spot_reports_rewatch ON spot_reports;
CREATE TRIGGER spot_reports_rewatch AFTER INSERT ON spot_reports FOR EACH ROW EXECUTE FUNCTION spot_rewatch();

-- Price rule: Rs 20 for each kg short of 7 kg; free from 7 kg.
CREATE OR REPLACE FUNCTION pickup_price(kg numeric) RETURNS integer LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN kg >= 7 THEN 0 ELSE round((7 - kg) * 20)::integer END $$;

-- ---------- views ----------
-- The public map: anonymous reports from the last 7 days. No user id, no details, no evidence,
-- and never reports about a person or a staff member.
CREATE OR REPLACE VIEW public_map_reports WITH (security_barrier) AS
  SELECT id, category, place, spot_id, step, filed_at, map_x, map_y, lat, lng, ai ->> 'summary' AS summary
  FROM complaints
  WHERE NOT is_demo AND category IN ('dumping', 'missed', 'other') AND filed_at >= now() - interval '7 days';

-- Reports per spot per day for the last 7 days (the bars in the app).
CREATE OR REPLACE VIEW spot_reports_7d AS
  SELECT s.id AS spot_id, d.day::date AS day,
         count(r.id) AS reports
  FROM spots s
  CROSS JOIN generate_series((now() AT TIME ZONE 'Asia/Kolkata')::date - 6, (now() AT TIME ZONE 'Asia/Kolkata')::date, interval '1 day') AS d(day)
  LEFT JOIN spot_reports r ON r.spot_id = s.id AND (r.at AT TIME ZONE 'Asia/Kolkata')::date = d.day::date
  GROUP BY s.id, d.day;

-- The staff overview numbers.
CREATE OR REPLACE VIEW staff_overview AS
  SELECT
    (SELECT count(*) FROM users)                                                        AS citizens,
    (SELECT count(*) FROM complaints WHERE NOT is_demo AND step < 3)                    AS open_complaints,
    (SELECT count(*) FROM complaints WHERE NOT is_demo AND step = 3 AND resolved_at > now() - interval '7 days') AS in_clean_check,
    (SELECT count(*) FROM spots WHERE kind = 'y')                                       AS watched_spots,
    (SELECT count(*) FROM pickups WHERE status IN ('finding', 'scheduled', 'onway', 'arrived')) AS active_pickups,
    (SELECT coalesce(sum(final_kg), 0) FROM pickups WHERE status = 'done' AND done_at > now() - interval '30 days') AS kg_collected_30d,
    (SELECT count(*) FROM callbacks WHERE status = 'open')                              AS open_callbacks,
    (SELECT count(*) FROM missed_alerts WHERE day = (now() AT TIME ZONE 'Asia/Kolkata')::date) AS missed_alerts_today;

-- ---------- row-level security ----------
-- The API connects as role kasatrace_api and sets app.user_id (citizen) or app.staff_id (staff) per request.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kasatrace_api') THEN CREATE ROLE kasatrace_api NOLOGIN; END IF;
END $$;
GRANT USAGE ON SCHEMA kasatrace TO kasatrace_api;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA kasatrace TO kasatrace_api;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA kasatrace TO kasatrace_api;

CREATE OR REPLACE FUNCTION is_staff() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('app.staff_id', true), '') <> '' $$;
CREATE OR REPLACE FUNCTION me() RETURNS text LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.user_id', true), '') $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['users', 'complaints', 'evidence', 'pickups', 'recyclable_sales', 'callbacks', 'notifications', 'missed_reports'] LOOP
    EXECUTE format('ALTER TABLE kasatrace.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS own_rows ON kasatrace.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS staff_rows ON kasatrace.%I', t);
    EXECUTE format('CREATE POLICY own_rows ON kasatrace.%I TO kasatrace_api USING (%s = kasatrace.me()) WITH CHECK (%s = kasatrace.me())',
                   t, CASE WHEN t = 'users' THEN 'id' ELSE 'user_id' END, CASE WHEN t = 'users' THEN 'id' ELSE 'user_id' END);
    EXECUTE format('CREATE POLICY staff_rows ON kasatrace.%I TO kasatrace_api USING (kasatrace.is_staff()) WITH CHECK (kasatrace.is_staff())', t);
  END LOOP;
END $$;
-- Evidence (house numbers, vehicle numbers, proof photos) is for officials: a citizen may add it but never read it back.
DROP POLICY IF EXISTS own_rows ON evidence;
DROP POLICY IF EXISTS own_insert ON evidence;
CREATE POLICY own_insert ON evidence FOR INSERT TO kasatrace_api WITH CHECK (user_id = kasatrace.me());

COMMIT;
