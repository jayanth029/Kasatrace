-- KasaTrace production schema for PostgreSQL 15+ (works on Supabase, AWS RDS, or the city's own servers).
-- Same data model as the SQLite schema the laptop server uses (server/schema.sql), with:
--   * real types (timestamptz, jsonb, enums), foreign keys and checks
--   * map positions as lat/lng, plus PostGIS geography columns and spatial indexes when PostGIS is installed
--   * row-level security: a citizen sees only their own rows; staff see their ward;
--     the home pins citizens send (homes are confirmed by location, no ID) are seen only by ward officers and call-centre agents
--   * the business rules that belong in the database (7-day counts, red-to-yellow spots, one alert per street per day,
--     one collection run per route per day, a verified home always has a pin and a route)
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
  CREATE TYPE vehicle_status     AS ENUM ('ok', 'broken', 'spare', 'off');
  CREATE TYPE run_source         AS ENUM ('gps', 'sim');             -- a driver's phone, or the presentation simulation
  CREATE TYPE pickup_slot        AS ENUM ('now', 'eve', 'tmr');
  CREATE TYPE pickup_status      AS ENUM ('finding', 'scheduled', 'onway', 'arrived', 'done', 'cancelled');
  CREATE TYPE sale_status        AS ENUM ('booked', 'collected', 'paid');
  CREATE TYPE callback_status    AS ENUM ('open', 'called', 'closed');
  CREATE TYPE urgency            AS ENUM ('low', 'medium', 'high');
  CREATE TYPE channel            AS ENUM ('app', 'sms', 'call');
  CREATE TYPE staff_role         AS ENUM ('officer', 'driver', 'agent', 'marshal');
  CREATE TYPE verify_status      AS ENUM ('none', 'pending', 'verified', 'rejected');
  CREATE TYPE home_method        AS ENUM ('gps', 'map');   -- the phone's current location, or a pin placed by hand (no ID is ever used)
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------- wards and people ----------
CREATE TABLE IF NOT EXISTS wards (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  center_lat  double precision NOT NULL DEFAULT 12.9268,
  center_lng  double precision NOT NULL DEFAULT 77.5212,
  dry_days    smallint[] NOT NULL DEFAULT '{2,5}',      -- 0 = Sunday
  slot        text NOT NULL DEFAULT '7:30-7:50 AM',
  sim         boolean NOT NULL DEFAULT false,            -- simulated trucks for presentations
  timezone    text NOT NULL DEFAULT 'Asia/Kolkata'
);

CREATE TABLE IF NOT EXISTS users (                      -- citizens
  id          text PRIMARY KEY DEFAULT 'U' || substr(md5(random()::text), 1, 10),
  phone       text NOT NULL UNIQUE CHECK (phone ~ '^[0-9]{10}$'),
  name        text NOT NULL DEFAULT '' CHECK (length(name) <= 60),
  address     text NOT NULL DEFAULT '' CHECK (length(address) <= 300),
  street      text NOT NULL DEFAULT '' CHECK (length(street) <= 60),     -- the citizen's street: groups "auto didn't come" reports
  street_key  text GENERATED ALWAYS AS (lower(btrim(regexp_replace(street, '\s+', ' ', 'g')))) STORED,
  ward_id     text REFERENCES wards(id),
  lang        text NOT NULL DEFAULT 'en' CHECK (lang IN ('en', 'hi', 'kn')),
  prefs       jsonb NOT NULL DEFAULT '{"two": true, "start": true, "five": true, "via": "app"}',
  verify_status verify_status NOT NULL DEFAULT 'none',
  route_id    text,                                      -- the collection route: matched from the phone's location, or set by the ward office
  home_lat    double precision CHECK (home_lat BETWEEN -90 AND 90),
  home_lng    double precision CHECK (home_lng BETWEEN -180 AND 180),
  verified_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  -- only a verified home sees its truck, and a verified home always has its pin and route
  CHECK (verify_status <> 'verified' OR (home_lat IS NOT NULL AND home_lng IS NOT NULL AND route_id IS NOT NULL AND verified_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS users_street ON users (ward_id, street_key);
CREATE INDEX IF NOT EXISTS users_route ON users (route_id) WHERE verify_status = 'verified';

CREATE TABLE IF NOT EXISTS staff (
  id             text PRIMARY KEY CHECK (id ~ '^[a-z0-9._-]{2,30}$'),
  name           text NOT NULL,
  role           staff_role NOT NULL,
  ward_id        text REFERENCES wards(id),
  phone          text NOT NULL DEFAULT '' CHECK (phone = '' OR phone ~ '^[0-9]{10}$'),
  vehicle_no     text,                                   -- drivers: the vehicle whose tracker their phone is
  active         boolean NOT NULL DEFAULT true,
  pin_hash       text NOT NULL,                          -- scrypt or bcrypt, never the PIN
  created_at     timestamptz NOT NULL DEFAULT now(),
  last_login_at  timestamptz,
  CHECK (role = 'driver' OR vehicle_no IS NULL)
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

-- ---------- photos (object storage keys; the files live in S3, Supabase Storage, ...) ----------
CREATE TABLE IF NOT EXISTS photos (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     text REFERENCES users(id) ON DELETE SET NULL,
  staff_id    text REFERENCES staff(id) ON DELETE SET NULL,
  purpose     text NOT NULL CHECK (purpose IN ('proof', 'pickup', 'clean')),   -- no ID proofs are ever stored
  storage_key text NOT NULL,
  mime        text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp', 'video/mp4')),
  bytes       integer NOT NULL CHECK (bytes > 0 AND bytes <= 20 * 1024 * 1024),
  faces_blurred boolean NOT NULL DEFAULT false,          -- "trace the cause, not the culprit"
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ---------- home confirmation by location (no ID): the pin, how it was given, and the decision ----------
-- The phone's current location, accurate to 100 m and within 150 m of a route's path, confirms a home at once (auto).
-- A pin placed by hand, or a location far from every route, waits for a ward officer or call-centre agent.
CREATE TABLE IF NOT EXISTS verifications (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id       text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  method        home_method NOT NULL,
  accuracy_m    integer CHECK (accuracy_m >= 0),           -- what the phone reported, for 'gps'
  proposed_lat  double precision NOT NULL CHECK (proposed_lat BETWEEN -90 AND 90),
  proposed_lng  double precision NOT NULL CHECK (proposed_lng BETWEEN -180 AND 180),
  near_route_id text,                                      -- the route whose path passes closest, and how far
  near_route_m  integer CHECK (near_route_m >= 0),
  is_move       boolean NOT NULL DEFAULT false,            -- a confirmed citizen moving house: their current home stays until this is decided
  address       text NOT NULL DEFAULT '',
  street        text NOT NULL DEFAULT '',
  status        verify_status NOT NULL DEFAULT 'pending' CHECK (status <> 'none'),
  auto          boolean NOT NULL DEFAULT false,            -- confirmed at once from the phone's location
  submitted_at  timestamptz NOT NULL DEFAULT now(),
  reviewed_at   timestamptz,
  reviewed_by   text REFERENCES staff(id),
  reason        text NOT NULL DEFAULT '' CHECK (length(reason) <= 200),
  CHECK (status <> 'rejected' OR reason <> ''),          -- the citizen is always told why
  CHECK ((status = 'pending') = (reviewed_at IS NULL)),
  CHECK (method = 'gps' OR accuracy_m IS NULL),
  -- only an accurate phone location close to a route confirms itself; everything else is decided by a person
  CHECK (NOT auto OR (method = 'gps' AND accuracy_m <= 100 AND near_route_m <= 150 AND status = 'verified' AND reviewed_by IS NULL)),
  CHECK (auto OR status = 'pending' OR reviewed_by IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS verifications_one_pending ON verifications (user_id) WHERE status = 'pending';

-- ---------- the map ----------
CREATE TABLE IF NOT EXISTS spots (
  id             text PRIMARY KEY,
  ward_id        text REFERENCES wards(id),
  kind           spot_kind NOT NULL,
  lat            double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng            double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  map_x          real, map_y real,                       -- position on the drawn ward map (offline fallback)
  name           jsonb NOT NULL,                         -- {"en": ..., "hi": ..., "kn": ...}
  note           jsonb NOT NULL DEFAULT '{}',
  hours          jsonb,
  accepts        jsonb,
  facts          text NOT NULL DEFAULT '',               -- local facts for the AI cause analysis
  cleaned_at     timestamptz,
  clean_photo_id uuid REFERENCES photos(id) ON DELETE SET NULL,
  updated_at     timestamptz NOT NULL DEFAULT now(),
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
  lat           double precision, lng double precision,  -- the citizen's GPS, their home pin, or the place
  map_x         real, map_y real,
  assignee      text REFERENCES staff(id) ON DELETE SET NULL,
  filed_by      text NOT NULL DEFAULT 'citizen' CHECK (filed_by IN ('citizen', 'agent', 'system')),
  filed_at      timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  resolved_at   timestamptz,
  CHECK (category <> 'person' OR proof IS NOT NULL OR filed_by = 'agent'),   -- a report about a person needs proof
  CHECK ((step = 3) = (resolved_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS complaints_user ON complaints (user_id, filed_at DESC);
CREATE INDEX IF NOT EXISTS complaints_open ON complaints (ward_id, filed_at) WHERE step < 3;
CREATE INDEX IF NOT EXISTS complaints_assignee ON complaints (assignee) WHERE step < 3;

CREATE TABLE IF NOT EXISTS complaint_events (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  complaint_id  text NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  step          smallint NOT NULL CHECK (step BETWEEN 0 AND 3),
  at            timestamptz NOT NULL DEFAULT now(),
  actor         actor_kind NOT NULL,
  staff_id      text REFERENCES staff(id),
  photo_id      uuid REFERENCES photos(id) ON DELETE SET NULL,   -- e.g. the marshal's photo of the cleaned place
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
  at          timestamptz NOT NULL DEFAULT now()
);
-- one report per home per street per day
CREATE UNIQUE INDEX IF NOT EXISTS missed_one_per_home ON missed_reports (day, street_key, user_id);
CREATE INDEX IF NOT EXISTS missed_day_street ON missed_reports (day, street_key);

CREATE TABLE IF NOT EXISTS missed_alerts (
  day           date NOT NULL,
  street_key    text NOT NULL,
  street        text NOT NULL,
  at            timestamptz NOT NULL DEFAULT now(),
  complaint_id  text REFERENCES complaints(id) ON DELETE SET NULL,
  PRIMARY KEY (day, street_key)                           -- at most one alert per street per day
);

-- ---------- fleet, routes and live tracking ----------
CREATE TABLE IF NOT EXISTS vehicles (
  vehicle_no    text PRIMARY KEY CHECK (vehicle_no ~ '^[A-Z0-9 ]{4,20}$'),
  kind          vehicle_kind NOT NULL,
  ward_id       text REFERENCES wards(id),
  driver_name   text NOT NULL DEFAULT '',
  driver_phone  text NOT NULL DEFAULT '',
  pickups       boolean NOT NULL DEFAULT false,          -- also used for home pickups
  status        vehicle_status NOT NULL DEFAULT 'ok',
  broken_at     timestamptz,
  broken_lat    double precision, broken_lng double precision,
  note          text NOT NULL DEFAULT '',
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'broken') = (broken_at IS NOT NULL))
);

CREATE SEQUENCE IF NOT EXISTS route_seq;
CREATE TABLE IF NOT EXISTS routes (                      -- collection routes: streets, the vehicle on it, its path
  id          text PRIMARY KEY DEFAULT 'rt' || nextval('kasatrace.route_seq'),
  ward_id     text REFERENCES wards(id),
  name        text NOT NULL CHECK (length(name) BETWEEN 2 AND 60),
  streets     text[] NOT NULL DEFAULT '{}',
  vehicle_no  text UNIQUE REFERENCES vehicles(vehicle_no) ON DELETE SET NULL,   -- a vehicle covers one route at a time
  color       text NOT NULL DEFAULT '#0B7A47' CHECK (color ~ '^#[0-9A-Fa-f]{6}$'),
  path        jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(path) = 'array'),  -- [[lat, lng], ...] in driving order
  active      boolean NOT NULL DEFAULT true,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS runs (                        -- one collection run per route per day
  day            date NOT NULL,
  route_id       text NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  vehicle_no     text REFERENCES vehicles(vehicle_no) ON DELETE SET NULL,
  driver_id      text REFERENCES staff(id) ON DELETE SET NULL,
  started_at     timestamptz NOT NULL DEFAULT now(),
  ended_at       timestamptz,
  source         run_source NOT NULL,
  replaced_from  text,                                   -- the vehicle that broke down, when a replacement took over
  PRIMARY KEY (day, route_id),
  CHECK (ended_at IS NULL OR ended_at >= started_at)
);

CREATE TABLE IF NOT EXISTS vehicle_positions (           -- GPS from drivers' phones (later, BSWML's trackers); partition by month at city scale
  vehicle_no    text NOT NULL REFERENCES vehicles(vehicle_no) ON DELETE CASCADE,
  at            timestamptz NOT NULL,
  lat           double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng           double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  speed_kmh     real,
  heading       real,
  accuracy_m    real,
  PRIMARY KEY (vehicle_no, at)
);

-- links that need the tables above
DO $$ BEGIN
  ALTER TABLE users ADD CONSTRAINT users_route_fk FOREIGN KEY (route_id) REFERENCES routes(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE staff ADD CONSTRAINT staff_vehicle_fk FOREIGN KEY (vehicle_no) REFERENCES vehicles(vehicle_no) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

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
  home_lat        double precision, home_lng double precision,
  price_estimate  integer NOT NULL CHECK (price_estimate >= 0),
  otp             text NOT NULL CHECK (otp ~ '^[0-9]{4}$'),
  status          pickup_status NOT NULL,
  vehicle_no      text REFERENCES vehicles(vehicle_no) ON DELETE SET NULL,
  driver_id       text REFERENCES staff(id) ON DELETE SET NULL,
  assigned_by     text,                                   -- 'auto' or a staff id
  created_at      timestamptz NOT NULL DEFAULT now(),
  onway_at        timestamptz, arrived_at timestamptz, done_at timestamptz, cancelled_at timestamptz,
  final_kg        numeric(7,1),
  final_price     integer,
  photo_id        uuid REFERENCES photos(id) ON DELETE SET NULL,
  CHECK (est_min_kg <= est_kg AND est_kg <= est_max_kg),
  CHECK (status NOT IN ('onway', 'arrived') OR vehicle_no IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS pickups_active ON pickups (status, created_at) WHERE status IN ('finding', 'scheduled', 'onway', 'arrived');
CREATE INDEX IF NOT EXISTS pickups_vehicle ON pickups (vehicle_no) WHERE status IN ('onway', 'arrived');

-- ---------- recyclables ----------
CREATE TABLE IF NOT EXISTS recycle_rates (
  material      text PRIMARY KEY,
  rate_per_kg   integer NOT NULL CHECK (rate_per_kg BETWEEN 0 AND 1000),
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
  collected_by  text REFERENCES staff(id) ON DELETE SET NULL,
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

-- ---------- notifications and notices ----------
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

CREATE TABLE IF NOT EXISTS notices (                     -- messages staff send to a route's verified citizens
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ward_id     text REFERENCES wards(id),
  route_id    text REFERENCES routes(id) ON DELETE SET NULL,   -- NULL: every route
  message     text NOT NULL CHECK (length(message) BETWEEN 3 AND 300),
  sent_by     text NOT NULL REFERENCES staff(id),
  sent_to     integer NOT NULL DEFAULT 0,
  at          timestamptz NOT NULL DEFAULT now()
);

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
    EXECUTE $q$CREATE OR REPLACE FUNCTION kasatrace.path_line(p jsonb) RETURNS geography LANGUAGE sql IMMUTABLE AS
      'SELECT CASE WHEN jsonb_array_length(p) < 2 THEN NULL ELSE ST_MakeLine(ARRAY(SELECT ST_SetSRID(ST_MakePoint((e->>1)::float8, (e->>0)::float8), 4326) FROM jsonb_array_elements(p) e))::geography END'$q$;
    EXECUTE $q$ALTER TABLE kasatrace.spots ADD COLUMN IF NOT EXISTS geog geography(Point, 4326)
      GENERATED ALWAYS AS (ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography) STORED$q$;
    EXECUTE $q$ALTER TABLE kasatrace.complaints ADD COLUMN IF NOT EXISTS geog geography(Point, 4326)
      GENERATED ALWAYS AS (CASE WHEN lat IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography END) STORED$q$;
    EXECUTE $q$ALTER TABLE kasatrace.users ADD COLUMN IF NOT EXISTS home_geog geography(Point, 4326)
      GENERATED ALWAYS AS (CASE WHEN home_lat IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint(home_lng, home_lat), 4326)::geography END) STORED$q$;
    EXECUTE $q$ALTER TABLE kasatrace.routes ADD COLUMN IF NOT EXISTS line geography(LineString, 4326)
      GENERATED ALWAYS AS (kasatrace.path_line(path)) STORED$q$;
    EXECUTE 'CREATE INDEX IF NOT EXISTS spots_geog ON kasatrace.spots USING gist (geog)';
    EXECUTE 'CREATE INDEX IF NOT EXISTS complaints_geog ON kasatrace.complaints USING gist (geog)';
    EXECUTE 'CREATE INDEX IF NOT EXISTS users_home_geog ON kasatrace.users USING gist (home_geog)';
    EXECUTE 'CREATE INDEX IF NOT EXISTS vehicle_positions_geog ON kasatrace.vehicle_positions USING gist ((ST_SetSRID(ST_MakePoint(lng, lat), 4326)::geography))';
  END IF;
END $$;

-- ---------- rules that live in the database ----------
CREATE OR REPLACE FUNCTION touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS complaints_touch ON complaints;
CREATE TRIGGER complaints_touch BEFORE UPDATE ON complaints FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
DROP TRIGGER IF EXISTS vehicles_touch ON vehicles;
CREATE TRIGGER vehicles_touch BEFORE UPDATE ON vehicles FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
DROP TRIGGER IF EXISTS routes_touch ON routes;
CREATE TRIGGER routes_touch BEFORE UPDATE ON routes FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

-- Every step change is recorded on the timeline; steps only move forward.
CREATE OR REPLACE FUNCTION complaint_step_log() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO complaint_events (complaint_id, step, at, actor, staff_id)
    VALUES (NEW.id, 0, NEW.filed_at, CASE WHEN NEW.filed_by = 'agent' THEN 'staff' WHEN NEW.filed_by = 'system' THEN 'system' ELSE 'citizen' END::actor_kind,
            NULLIF(current_setting('app.staff_id', true), ''));
    IF NEW.step > 0 THEN   -- e.g. a missed-pickup complaint opened by the system already at "collection team alerted"
      INSERT INTO complaint_events (complaint_id, step, at, actor, note) VALUES (NEW.id, NEW.step, NEW.filed_at, 'system', 'Opened automatically');
    END IF;
  ELSIF NEW.step < OLD.step THEN
    RAISE EXCEPTION 'complaint % cannot go back from step % to %', OLD.id, OLD.step, NEW.step;
  ELSIF NEW.step > OLD.step THEN
    INSERT INTO complaint_events (complaint_id, step, actor, staff_id, note, photo_id)
    VALUES (NEW.id, NEW.step, CASE WHEN current_setting('app.staff_id', true) <> '' THEN 'staff' ELSE 'system' END::actor_kind,
            NULLIF(current_setting('app.staff_id', true), ''), COALESCE(current_setting('app.note', true), ''),
            NULLIF(current_setting('app.photo_id', true), '')::uuid);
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

-- A home pin waiting for the ward office makes the citizen 'pending', and one not accepted makes them 'rejected',
-- unless their home is already confirmed (moving house keeps the current home until the new pin is decided).
-- Confirming a home (at once from the phone's location, or by the office) sets the citizen's pin and route in the same transaction.
CREATE OR REPLACE FUNCTION verification_decided() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' AND NEW.status = 'pending' THEN
    UPDATE users SET verify_status = 'pending' WHERE id = NEW.user_id AND verify_status <> 'verified';
  ELSIF TG_OP = 'UPDATE' AND NEW.status <> OLD.status AND NEW.status = 'rejected' THEN
    UPDATE users SET verify_status = 'rejected' WHERE id = NEW.user_id AND verify_status <> 'verified';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS verifications_decided ON verifications;
CREATE TRIGGER verifications_decided AFTER INSERT OR UPDATE OF status ON verifications FOR EACH ROW EXECUTE FUNCTION verification_decided();

-- Price rule: Rs 20 for each kg short of 7 kg; free from 7 kg.
CREATE OR REPLACE FUNCTION pickup_price(kg numeric) RETURNS integer LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN kg >= 7 THEN 0 ELSE round((7 - kg) * 20)::integer END $$;

-- ---------- views ----------
-- The public map: anonymous reports from the last 7 days. No user id, no details, no evidence,
-- and never reports about a person or a staff member.
CREATE OR REPLACE VIEW public_map_reports WITH (security_barrier) AS
  SELECT id, category, place, spot_id, step, filed_at, map_x, map_y, lat, lng, ai ->> 'summary' AS summary
  FROM complaints
  WHERE category IN ('dumping', 'missed', 'other') AND filed_at >= now() - interval '7 days';

-- Reports per spot per day for the last 7 days (the bars in the app).
CREATE OR REPLACE VIEW spot_reports_7d AS
  SELECT s.id AS spot_id, d.day::date AS day,
         count(r.id) AS reports
  FROM spots s
  CROSS JOIN generate_series((now() AT TIME ZONE 'Asia/Kolkata')::date - 6, (now() AT TIME ZONE 'Asia/Kolkata')::date, interval '1 day') AS d(day)
  LEFT JOIN spot_reports r ON r.spot_id = s.id AND (r.at AT TIME ZONE 'Asia/Kolkata')::date = d.day::date
  GROUP BY s.id, d.day;

-- Where each vehicle is now: its latest GPS fix.
CREATE OR REPLACE VIEW vehicle_latest AS
  SELECT DISTINCT ON (vehicle_no) vehicle_no, at, lat, lng, speed_kmh, heading, accuracy_m, (now() - at) < interval '2 minutes' AS live
  FROM vehicle_positions
  ORDER BY vehicle_no, at DESC;

-- The staff overview numbers.
CREATE OR REPLACE VIEW staff_overview AS
  SELECT
    (SELECT count(*) FROM users)                                                        AS citizens,
    (SELECT count(*) FROM users WHERE verify_status = 'verified')                       AS verified_homes,
    (SELECT count(*) FROM verifications WHERE status = 'pending')                       AS pending_verifications,
    (SELECT count(*) FROM complaints WHERE step < 3)                                    AS open_complaints,
    (SELECT count(*) FROM complaints WHERE step = 3 AND resolved_at > now() - interval '7 days') AS in_clean_check,
    (SELECT count(*) FROM spots WHERE kind = 'y')                                       AS watched_spots,
    (SELECT count(*) FROM vehicles WHERE status = 'broken')                             AS broken_vehicles,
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
-- The asking staff member's role (only while their account is active).
CREATE OR REPLACE FUNCTION staff_role() RETURNS text LANGUAGE sql STABLE AS $$
  SELECT role::text FROM kasatrace.staff WHERE id = nullif(current_setting('app.staff_id', true), '') AND active $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['users', 'complaints', 'evidence', 'pickups', 'recyclable_sales', 'callbacks', 'notifications', 'missed_reports', 'verifications', 'photos'] LOOP
    EXECUTE format('ALTER TABLE kasatrace.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS own_rows ON kasatrace.%I', t);
    EXECUTE format('DROP POLICY IF EXISTS staff_rows ON kasatrace.%I', t);
    EXECUTE format('CREATE POLICY own_rows ON kasatrace.%I TO kasatrace_api USING (%s = kasatrace.me()) WITH CHECK (%s = kasatrace.me())',
                   t, CASE WHEN t = 'users' THEN 'id' ELSE 'user_id' END, CASE WHEN t = 'users' THEN 'id' ELSE 'user_id' END);
    EXECUTE format('CREATE POLICY staff_rows ON kasatrace.%I TO kasatrace_api USING (kasatrace.staff_role() IS NOT NULL) WITH CHECK (kasatrace.staff_role() IS NOT NULL)', t);
  END LOOP;
END $$;
-- Evidence (house numbers, vehicle numbers, proof photos) is for officials: a citizen may add it but never read it back,
-- and drivers do not see it.
DROP POLICY IF EXISTS own_rows ON evidence;
DROP POLICY IF EXISTS own_insert ON evidence;
CREATE POLICY own_insert ON evidence FOR INSERT TO kasatrace_api WITH CHECK (user_id = kasatrace.me());
DROP POLICY IF EXISTS staff_rows ON evidence;
CREATE POLICY staff_rows ON evidence TO kasatrace_api USING (kasatrace.staff_role() IN ('officer', 'agent', 'marshal')) WITH CHECK (kasatrace.staff_role() IN ('officer', 'agent', 'marshal'));
-- Home pins: ward officers and call-centre agents only. A citizen sees their own, not anyone else's.
DROP POLICY IF EXISTS staff_rows ON verifications;
CREATE POLICY staff_rows ON verifications TO kasatrace_api USING (kasatrace.staff_role() IN ('officer', 'agent')) WITH CHECK (kasatrace.staff_role() IN ('officer', 'agent'));

COMMIT;
