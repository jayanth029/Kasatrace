-- Checks for the production schema. Run after schema.sql on an empty database:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/postgres/schema.sql -f db/postgres/test.sql
-- Every check raises an error if it fails, so the run stops at the first problem.
SET search_path = kasatrace, public;

INSERT INTO wards (id, name, officer, contractor) VALUES ('rrn-ideal-homes', 'Ideal Homes Township, RR Nagar, Bengaluru', 'Prakash M.', 'Green Wheels Services');
INSERT INTO users (id, phone, name, street, ward_id) VALUES ('U00001', '9845012345', 'Shantha', '3rd Cross', 'rrn-ideal-homes'), ('U00002', '9000000002', 'Ravi', '  3rd   CROSS ', 'rrn-ideal-homes');
INSERT INTO staff (id, name, role, ward_id, pin_hash) VALUES ('admin', 'Ward officer (demo)', 'officer', 'rrn-ideal-homes', 'scrypt:...');
INSERT INTO spots (id, ward_id, kind, map_x, map_y, name, facts) VALUES
  ('y1', 'rrn-ideal-homes', 'y', 140, 106, '{"en": "Corner near RR Nagar Metro"}', 'Eateries close at 11 PM; waste collected at 7 AM.'),
  ('r2', 'rrn-ideal-homes', 'r', 172, 50, '{"en": "Footpath near RR Nagar Arch"}', 'Coconut seller, no bin.');
INSERT INTO vehicles (vehicle_no, kind, ward_id, driver_name) VALUES ('KA 02 HF 2290', 'auto', 'rrn-ideal-homes', 'Ravi K.');

DO $$
DECLARE cid text; n integer; k spot_kind; ok boolean;
BEGIN
  -- street grouping ignores spaces and case
  IF (SELECT count(DISTINCT street_key) FROM users) <> 1 THEN RAISE EXCEPTION 'street_key should group "3rd Cross" and "  3rd   CROSS "'; END IF;

  -- readable complaint ids and the timeline
  INSERT INTO complaints (user_id, category, place, spot_id, details) VALUES ('U00001', 'dumping', 'Corner near RR Nagar Metro', 'y1', 'Bags at night') RETURNING id INTO cid;
  IF cid !~ '^KT-[0-9]{4}-0451$' THEN RAISE EXCEPTION 'unexpected complaint id %', cid; END IF;
  IF (SELECT count(*) FROM complaint_events WHERE complaint_id = cid) <> 1 THEN RAISE EXCEPTION 'filing should log step 0'; END IF;

  PERFORM set_config('app.staff_id', 'admin', true); PERFORM set_config('app.note', 'Sent to Prakash M.', true);
  UPDATE complaints SET step = 1 WHERE id = cid;
  UPDATE complaints SET step = 3, resolved_at = now() WHERE id = cid;
  IF (SELECT count(*) FROM complaint_events WHERE complaint_id = cid AND actor = 'staff') <> 2 THEN RAISE EXCEPTION 'staff steps should be logged'; END IF;
  BEGIN UPDATE complaints SET step = 2, resolved_at = NULL WHERE id = cid; RAISE EXCEPTION 'went backwards';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM = 'went backwards' THEN RAISE; END IF; END;

  -- a report about a person needs proof
  ok := false;
  BEGIN INSERT INTO complaints (user_id, category) VALUES ('U00001', 'person'); EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'person report without proof was accepted'; END IF;
  INSERT INTO complaints (user_id, category, proof, place) VALUES ('U00001', 'person', 'photo', 'House 42 lane');

  -- a missed-pickup complaint opened by the system logs two steps
  INSERT INTO complaints (user_id, category, step, place) VALUES ('U00002', 'missed', 1, '3rd Cross') RETURNING id INTO cid;
  IF (SELECT count(*) FROM complaint_events WHERE complaint_id = cid) <> 2 THEN RAISE EXCEPTION 'missed complaint should log steps 0 and 1'; END IF;

  -- public map: no person reports, no user ids
  IF EXISTS (SELECT 1 FROM public_map_reports WHERE category = 'person') THEN RAISE EXCEPTION 'person report on the public map'; END IF;
  IF (SELECT count(*) FROM public_map_reports) <> 2 THEN RAISE EXCEPTION 'public map should show 2 reports'; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'kasatrace' AND table_name = 'public_map_reports' AND column_name IN ('user_id', 'details')) THEN
    RAISE EXCEPTION 'public map exposes private columns'; END IF;

  -- one contractor alert per street per day; one real report per home per day
  INSERT INTO missed_reports (street, street_key, user_id) VALUES ('3rd Cross', '3rd cross', 'U00001');
  ok := false;
  BEGIN INSERT INTO missed_reports (street, street_key, user_id) VALUES ('3rd Cross', '3rd cross', 'U00001'); EXCEPTION WHEN unique_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'the same home was counted twice'; END IF;
  INSERT INTO missed_reports (street, street_key, user_id, simulated) VALUES ('3rd Cross', '3rd cross', 'U00001', true);
  INSERT INTO missed_alerts (day, street_key, street, complaint_id) VALUES ((now() AT TIME ZONE 'Asia/Kolkata')::date, '3rd cross', '3rd Cross', cid);
  ok := false;
  BEGIN INSERT INTO missed_alerts (day, street_key, street) VALUES ((now() AT TIME ZONE 'Asia/Kolkata')::date, '3rd cross', '3rd Cross'); EXCEPTION WHEN unique_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'two alerts for one street on one day'; END IF;

  -- a cleaned (red) spot goes back under watch after 3 reports in 7 days
  INSERT INTO spot_reports (spot_id, text) VALUES ('r2', '7 PM: coconut shells'), ('r2', '8 PM: cups');
  SELECT kind INTO k FROM spots WHERE id = 'r2'; IF k <> 'r' THEN RAISE EXCEPTION 'spot changed too early'; END IF;
  INSERT INTO spot_reports (spot_id, text) VALUES ('r2', '7:30 PM: shells');
  SELECT kind INTO k FROM spots WHERE id = 'r2'; IF k <> 'y' THEN RAISE EXCEPTION 'spot should be yellow after 3 reports'; END IF;
  SELECT reports INTO n FROM spot_reports_7d WHERE spot_id = 'r2' AND day = (now() AT TIME ZONE 'Asia/Kolkata')::date;
  IF n <> 3 THEN RAISE EXCEPTION '7-day bars should count 3 today, got %', n; END IF;

  -- price rule
  IF pickup_price(5) <> 40 OR pickup_price(1) <> 120 OR pickup_price(7) <> 0 OR pickup_price(7.2) <> 0 THEN RAISE EXCEPTION 'price rule is wrong'; END IF;
  INSERT INTO pickups (user_id, waste, est_kg, est_min_kg, est_max_kg, est_source, vehicle, slot, address, price_estimate, otp, status)
  VALUES ('U00001', 'wet', 5, 4, 6, 'ai', 'auto', 'now', 'No. 24, 3rd Cross', pickup_price(5), '4821', 'finding');
  IF (SELECT id FROM pickups LIMIT 1) <> 'PU-0001' THEN RAISE EXCEPTION 'pickup id format'; END IF;

  INSERT INTO evidence (complaint_id, user_id, who, who_id) SELECT id, user_id, 'house', 'House 42' FROM complaints WHERE category = 'person';
  INSERT INTO notifications (user_id, title_key, body_key, vars, dedupe_key) VALUES ('U00001', 'nt_5_t', 'nt_5_b', '{"street": "3rd Cross"}', 'route:1:five:U00001');
  ok := false;
  BEGIN INSERT INTO notifications (user_id, title_key, body_key, dedupe_key) VALUES ('U00001', 'nt_5_t', 'nt_5_b', 'route:1:five:U00001'); EXCEPTION WHEN unique_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'a route alert was sent twice'; END IF;
  RAISE NOTICE 'rules: all checks passed';
END $$;

-- row-level security, as the API role sees it
RESET ALL;
SET search_path = kasatrace, public;
SET ROLE kasatrace_api;
SELECT set_config('app.user_id', 'U00002', false);
DO $$ BEGIN
  IF (SELECT count(*) FROM complaints) <> 1 THEN RAISE EXCEPTION 'citizen U00002 should see only their own complaint, saw %', (SELECT count(*) FROM complaints); END IF;
  IF (SELECT count(*) FROM users) <> 1 THEN RAISE EXCEPTION 'citizen should see only their own profile'; END IF;
  IF (SELECT count(*) FROM notifications) <> 0 THEN RAISE EXCEPTION 'citizen saw someone else''s notifications'; END IF;
  IF (SELECT count(*) FROM public_map_reports) < 1 THEN RAISE EXCEPTION 'the public map should still show everyone''s anonymous reports'; END IF;
END $$;
SELECT set_config('app.user_id', 'U00001', false);
DO $$ BEGIN
  IF (SELECT count(*) FROM evidence) <> 0 THEN RAISE EXCEPTION 'a citizen could read evidence back'; END IF;
  IF (SELECT count(*) FROM complaints) <> 2 THEN RAISE EXCEPTION 'citizen U00001 should see their 2 complaints'; END IF;
END $$;
SELECT set_config('app.user_id', '', false);
SELECT set_config('app.staff_id', 'admin', false);
DO $$ BEGIN
  IF (SELECT count(*) FROM complaints) <> 3 THEN RAISE EXCEPTION 'staff should see every complaint'; END IF;
  IF (SELECT count(*) FROM evidence) <> 1 THEN RAISE EXCEPTION 'staff should see evidence'; END IF;
  IF (SELECT open_complaints FROM staff_overview) <> 2 THEN RAISE EXCEPTION 'overview should count 2 open complaints'; END IF;
  RAISE NOTICE 'row-level security: all checks passed';
END $$;
RESET ROLE;
