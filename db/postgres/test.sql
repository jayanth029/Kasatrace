-- Checks for the production schema. Run after schema.sql on an empty database:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/postgres/schema.sql -f db/postgres/test.sql
-- Every check raises an error if it fails, so the run stops at the first problem.
SET search_path = kasatrace, public;

INSERT INTO wards (id, name) VALUES ('rrn-ideal-homes', 'Ideal Homes Township, RR Nagar, Bengaluru');
INSERT INTO users (id, phone, name, street, ward_id) VALUES ('U00001', '9845012345', 'Shantha', '3rd Cross', 'rrn-ideal-homes'), ('U00002', '9000000002', 'Ravi', '  3rd   CROSS ', 'rrn-ideal-homes');
INSERT INTO vehicles (vehicle_no, kind, ward_id, driver_name, pickups, status) VALUES ('KA 02 HF 2290', 'auto', 'rrn-ideal-homes', 'Ravi K', false, 'ok'), ('KA 02 HF 4120', 'auto', 'rrn-ideal-homes', '', true, 'spare');
INSERT INTO staff (id, name, role, ward_id, pin_hash, vehicle_no) VALUES
  ('admin', 'Ward officer', 'officer', 'rrn-ideal-homes', 'scrypt:...', NULL),
  ('ravi', 'Ravi K', 'driver', 'rrn-ideal-homes', 'scrypt:...', 'KA 02 HF 2290'),
  ('asha', 'Asha', 'agent', 'rrn-ideal-homes', 'scrypt:...', NULL),
  ('manju', 'Manju', 'marshal', 'rrn-ideal-homes', 'scrypt:...', NULL);
INSERT INTO routes (id, ward_id, name, streets, vehicle_no, path) VALUES
  ('rt1', 'rrn-ideal-homes', 'Ideal Homes, Block A', '{1st Cross,2nd Cross,3rd Cross,4th Cross}', 'KA 02 HF 2290', '[[12.9262,77.518],[12.9262,77.5235],[12.925,77.5235]]');
INSERT INTO spots (id, ward_id, kind, lat, lng, map_x, map_y, name, facts) VALUES
  ('y1', 'rrn-ideal-homes', 'y', 12.9361, 77.5191, 140, 106, '{"en": "Corner near RR Nagar Metro"}', 'Eateries close at 11 PM; waste collected at 7 AM.'),
  ('r2', 'rrn-ideal-homes', 'r', 12.9349, 77.5224, 172, 50, '{"en": "Footpath near RR Nagar Arch"}', 'Coconut seller, no bin.');

DO $$
DECLARE cid text; n integer; k spot_kind; ok boolean; ph uuid; vid bigint; vs verify_status;
BEGIN
  -- street grouping ignores spaces and case
  IF (SELECT count(DISTINCT street_key) FROM users) <> 1 THEN RAISE EXCEPTION 'street_key should group "3rd Cross" and "  3rd   CROSS "'; END IF;

  -- home confirmation by location, no ID: only an accurate phone location near a route confirms itself; one waiting pin
  -- per citizen; a pin not accepted always has a reason; a confirmed home always has its pin and route; no ID photo can be stored
  ok := false;
  BEGIN INSERT INTO photos (user_id, purpose, storage_key, mime, bytes) VALUES ('U00001', 'id', 'id/U00001/1.jpg', 'image/jpeg', 120000); EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'an ID photo was stored'; END IF;
  INSERT INTO verifications (user_id, method, proposed_lat, proposed_lng, near_route_id, near_route_m, street) VALUES ('U00001', 'map', 12.9233, 77.5207, 'rt1', 55, '3rd Cross') RETURNING id INTO vid;
  SELECT verify_status INTO vs FROM users WHERE id = 'U00001'; IF vs <> 'pending' THEN RAISE EXCEPTION 'a hand-placed pin should make the citizen pending'; END IF;
  ok := false;
  BEGIN INSERT INTO verifications (user_id, method, proposed_lat, proposed_lng) VALUES ('U00001', 'map', 12.9234, 77.5208); EXCEPTION WHEN unique_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'two waiting pins for one citizen'; END IF;
  ok := false;
  BEGIN INSERT INTO verifications (user_id, method, accuracy_m, proposed_lat, proposed_lng, near_route_id, near_route_m, status, auto, reviewed_at)
    VALUES ('U00002', 'gps', 250, 12.9255, 77.523, 'rt1', 30, 'verified', true, now()); EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'an inaccurate phone location confirmed itself'; END IF;
  ok := false;
  BEGIN INSERT INTO verifications (user_id, method, proposed_lat, proposed_lng, near_route_id, near_route_m, status, auto, reviewed_at)
    VALUES ('U00002', 'map', 12.9255, 77.523, 'rt1', 30, 'verified', true, now()); EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'a hand-placed pin confirmed itself'; END IF;
  ok := false;
  BEGIN INSERT INTO verifications (user_id, method, proposed_lat, proposed_lng, status, reviewed_at) VALUES ('U00002', 'map', 12.9255, 77.523, 'verified', now()); EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'a pin was confirmed by nobody'; END IF;
  ok := false;
  BEGIN UPDATE verifications SET status = 'rejected', reviewed_at = now(), reviewed_by = 'asha' WHERE id = vid; EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'a pin was not accepted without a reason'; END IF;
  ok := false;
  BEGIN UPDATE users SET verify_status = 'verified', verified_at = now() WHERE id = 'U00001'; EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'a home was confirmed without its pin and route'; END IF;
  UPDATE verifications SET status = 'verified', reviewed_at = now(), reviewed_by = 'asha' WHERE id = vid;
  UPDATE users SET verify_status = 'verified', verified_at = now(), home_lat = 12.9233, home_lng = 77.5207, route_id = 'rt1', street = '3rd Cross' WHERE id = 'U00001';
  INSERT INTO verifications (user_id, method, proposed_lat, proposed_lng) VALUES ('U00002', 'map', 12.9195, 77.524) RETURNING id INTO vid;
  UPDATE verifications SET status = 'rejected', reviewed_at = now(), reviewed_by = 'admin', reason = 'That is the depot, not a home' WHERE id = vid;
  SELECT verify_status INTO vs FROM users WHERE id = 'U00002'; IF vs <> 'rejected' THEN RAISE EXCEPTION 'a pin not accepted should reach the citizen'; END IF;
  -- an accurate phone location close to a route confirms itself
  INSERT INTO verifications (user_id, method, accuracy_m, proposed_lat, proposed_lng, near_route_id, near_route_m, status, auto, reviewed_at)
    VALUES ('U00002', 'gps', 20, 12.9255, 77.523, 'rt1', 30, 'verified', true, now());
  INSERT INTO photos (user_id, purpose, storage_key, mime, bytes) VALUES ('U00002', 'proof', 'proof/U00002/1.jpg', 'image/jpeg', 90000);

  -- fleet rules: a vehicle covers one route; a broken vehicle records when; one run per route per day; staff vehicle only for drivers
  ok := false;
  BEGIN INSERT INTO routes (name, vehicle_no) VALUES ('Block B', 'KA 02 HF 2290'); EXCEPTION WHEN unique_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'one vehicle was put on two routes'; END IF;
  ok := false;
  BEGIN UPDATE vehicles SET status = 'broken' WHERE vehicle_no = 'KA 02 HF 2290'; EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'a breakdown without a time was accepted'; END IF;
  INSERT INTO runs (day, route_id, vehicle_no, driver_id, source) VALUES ((now() AT TIME ZONE 'Asia/Kolkata')::date, 'rt1', 'KA 02 HF 2290', 'ravi', 'gps');
  ok := false;
  BEGIN INSERT INTO runs (day, route_id, vehicle_no, source) VALUES ((now() AT TIME ZONE 'Asia/Kolkata')::date, 'rt1', 'KA 02 HF 4120', 'sim'); EXCEPTION WHEN unique_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'two runs for one route on one day'; END IF;
  ok := false;
  BEGIN UPDATE staff SET vehicle_no = 'KA 02 HF 4120' WHERE id = 'asha'; EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'a call-centre agent was linked to a vehicle'; END IF;
  -- breakdown and replacement: the spare takes over the route
  UPDATE vehicles SET status = 'broken', broken_at = now(), broken_lat = 12.925, broken_lng = 77.52 WHERE vehicle_no = 'KA 02 HF 2290';
  UPDATE routes SET vehicle_no = 'KA 02 HF 4120' WHERE id = 'rt1';
  UPDATE runs SET vehicle_no = 'KA 02 HF 4120', replaced_from = 'KA 02 HF 2290' WHERE route_id = 'rt1';
  UPDATE vehicles SET status = 'ok' WHERE vehicle_no = 'KA 02 HF 4120';
  -- the latest GPS fix per vehicle
  INSERT INTO vehicle_positions (vehicle_no, at, lat, lng) VALUES ('KA 02 HF 4120', now() - interval '10 seconds', 12.9250, 77.5200), ('KA 02 HF 4120', now() - interval '5 minutes', 12.9262, 77.5180);
  IF (SELECT lat FROM vehicle_latest WHERE vehicle_no = 'KA 02 HF 4120') <> 12.9250 OR NOT (SELECT live FROM vehicle_latest WHERE vehicle_no = 'KA 02 HF 4120') THEN RAISE EXCEPTION 'vehicle_latest should give the newest, live fix'; END IF;

  -- readable complaint ids and the timeline
  INSERT INTO complaints (user_id, category, place, spot_id, details, lat, lng) VALUES ('U00001', 'dumping', 'Corner near RR Nagar Metro', 'y1', 'Bags at night', 12.9361, 77.5191) RETURNING id INTO cid;
  IF cid !~ '^KT-[0-9]{4}-0451$' THEN RAISE EXCEPTION 'unexpected complaint id %', cid; END IF;
  IF (SELECT count(*) FROM complaint_events WHERE complaint_id = cid) <> 1 THEN RAISE EXCEPTION 'filing should log step 0'; END IF;

  PERFORM set_config('app.staff_id', 'admin', true); PERFORM set_config('app.note', 'Sent to Manju', true);
  UPDATE complaints SET step = 1, assignee = 'manju' WHERE id = cid;
  PERFORM set_config('app.staff_id', 'manju', true); PERFORM set_config('app.note', 'Cleared', true);
  UPDATE complaints SET step = 3, resolved_at = now() WHERE id = cid;
  IF (SELECT count(*) FROM complaint_events WHERE complaint_id = cid AND actor = 'staff') <> 2 THEN RAISE EXCEPTION 'staff steps should be logged'; END IF;
  IF (SELECT staff_id FROM complaint_events WHERE complaint_id = cid AND step = 3) <> 'manju' THEN RAISE EXCEPTION 'the marshal should be on the timeline'; END IF;
  BEGIN UPDATE complaints SET step = 2, resolved_at = NULL WHERE id = cid; RAISE EXCEPTION 'went backwards';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM = 'went backwards' THEN RAISE; END IF; END;
  PERFORM set_config('app.staff_id', '', true); PERFORM set_config('app.note', '', true);

  -- a report about a person needs proof (unless a call-centre agent takes it on the phone)
  ok := false;
  BEGIN INSERT INTO complaints (user_id, category) VALUES ('U00001', 'person'); EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'person report without proof was accepted'; END IF;
  INSERT INTO complaints (user_id, category, proof, place) VALUES ('U00001', 'person', 'photo', 'House 42 lane');

  -- a missed-pickup complaint opened by the system logs two steps
  INSERT INTO complaints (user_id, category, step, place, filed_by) VALUES ('U00002', 'missed', 1, '3rd Cross', 'system') RETURNING id INTO cid;
  IF (SELECT count(*) FROM complaint_events WHERE complaint_id = cid) <> 2 THEN RAISE EXCEPTION 'missed complaint should log steps 0 and 1'; END IF;

  -- public map: no person reports, no user ids
  IF EXISTS (SELECT 1 FROM public_map_reports WHERE category = 'person') THEN RAISE EXCEPTION 'person report on the public map'; END IF;
  IF (SELECT count(*) FROM public_map_reports) <> 2 THEN RAISE EXCEPTION 'public map should show 2 reports'; END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'kasatrace' AND table_name = 'public_map_reports' AND column_name IN ('user_id', 'details', 'assignee')) THEN
    RAISE EXCEPTION 'public map exposes private columns'; END IF;

  -- one alert per street per day; one report per home per day
  INSERT INTO missed_reports (street, street_key, user_id) VALUES ('3rd Cross', '3rd cross', 'U00001');
  ok := false;
  BEGIN INSERT INTO missed_reports (street, street_key, user_id) VALUES ('3rd Cross', '3rd cross', 'U00001'); EXCEPTION WHEN unique_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'the same home was counted twice'; END IF;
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

  -- price rule; a pickup on its way always has a vehicle
  IF pickup_price(5) <> 40 OR pickup_price(1) <> 120 OR pickup_price(7) <> 0 OR pickup_price(7.2) <> 0 THEN RAISE EXCEPTION 'price rule is wrong'; END IF;
  INSERT INTO pickups (user_id, waste, est_kg, est_min_kg, est_max_kg, est_source, vehicle, slot, address, home_lat, home_lng, price_estimate, otp, status)
  VALUES ('U00001', 'wet', 5, 4, 6, 'ai', 'auto', 'now', 'No. 24, 3rd Cross', 12.9233, 77.5207, pickup_price(5), '4821', 'finding');
  IF (SELECT id FROM pickups LIMIT 1) <> 'PU-0001' THEN RAISE EXCEPTION 'pickup id format'; END IF;
  ok := false;
  BEGIN UPDATE pickups SET status = 'onway' WHERE id = 'PU-0001'; EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'a pickup went on its way without a vehicle'; END IF;
  UPDATE pickups SET status = 'onway', vehicle_no = 'KA 02 HF 4120', assigned_by = 'auto', onway_at = now() WHERE id = 'PU-0001';

  INSERT INTO evidence (complaint_id, user_id, who, who_id) SELECT id, user_id, 'house', 'House 42' FROM complaints WHERE category = 'person';
  INSERT INTO notifications (user_id, title_key, body_key, vars, dedupe_key) VALUES ('U00001', 'nt_5_t', 'nt_5_b', '{"street": "3rd Cross"}', 'run:2026-12-06:rt1:five:U00001');
  ok := false;
  BEGIN INSERT INTO notifications (user_id, title_key, body_key, dedupe_key) VALUES ('U00001', 'nt_5_t', 'nt_5_b', 'run:2026-12-06:rt1:five:U00001'); EXCEPTION WHEN unique_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'a truck alert was sent twice'; END IF;
  INSERT INTO notices (ward_id, route_id, message, sent_by, sent_to) VALUES ('rrn-ideal-homes', 'rt1', 'No collection on Friday (festival).', 'asha', 1);
  ok := false;
  BEGIN INSERT INTO notices (message, sent_by) VALUES ('', 'asha'); EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'an empty notice was accepted'; END IF;
  IF (SELECT pending_verifications FROM staff_overview) <> 0 OR (SELECT verified_homes FROM staff_overview) <> 1 OR (SELECT broken_vehicles FROM staff_overview) <> 1 THEN RAISE EXCEPTION 'overview counts are wrong'; END IF;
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
  IF (SELECT count(*) FROM verifications) <> 2 THEN RAISE EXCEPTION 'citizen should see only their own home pins'; END IF;
  IF (SELECT count(*) FROM photos) <> 1 THEN RAISE EXCEPTION 'citizen should see only their own photos'; END IF;
  IF (SELECT count(*) FROM public_map_reports) < 1 THEN RAISE EXCEPTION 'the public map should still show everyone''s anonymous reports'; END IF;
END $$;
SELECT set_config('app.user_id', 'U00001', false);
DO $$ BEGIN
  IF (SELECT count(*) FROM evidence) <> 0 THEN RAISE EXCEPTION 'a citizen could read evidence back'; END IF;
  IF (SELECT count(*) FROM complaints) <> 2 THEN RAISE EXCEPTION 'citizen U00001 should see their 2 complaints'; END IF;
END $$;
SELECT set_config('app.user_id', '', false);
SELECT set_config('app.staff_id', 'ravi', false);    -- a driver
DO $$ BEGIN
  IF (SELECT count(*) FROM verifications) <> 0 THEN RAISE EXCEPTION 'a driver could read citizens'' home pins'; END IF;
  IF (SELECT count(*) FROM evidence) <> 0 THEN RAISE EXCEPTION 'a driver could read complaint evidence'; END IF;
  IF (SELECT count(*) FROM pickups) <> 1 THEN RAISE EXCEPTION 'a driver should see pickups'; END IF;
END $$;
SELECT set_config('app.staff_id', 'manju', false);   -- a marshal
DO $$ BEGIN
  IF (SELECT count(*) FROM verifications) <> 0 THEN RAISE EXCEPTION 'a marshal could read citizens'' home pins'; END IF;
  IF (SELECT count(*) FROM evidence) <> 1 THEN RAISE EXCEPTION 'a marshal should see evidence for their work'; END IF;
END $$;
SELECT set_config('app.staff_id', 'asha', false);    -- a call-centre agent
DO $$ BEGIN
  IF (SELECT count(*) FROM verifications) <> 3 THEN RAISE EXCEPTION 'an agent should see the home pins to check them'; END IF;
END $$;
SELECT set_config('app.staff_id', 'admin', false);
DO $$ BEGIN
  IF (SELECT count(*) FROM complaints) <> 3 THEN RAISE EXCEPTION 'staff should see every complaint'; END IF;
  IF (SELECT count(*) FROM evidence) <> 1 THEN RAISE EXCEPTION 'the officer should see evidence'; END IF;
  IF (SELECT open_complaints FROM staff_overview) <> 2 THEN RAISE EXCEPTION 'overview should count 2 open complaints'; END IF;
  RAISE NOTICE 'row-level security: all checks passed';
END $$;
RESET ROLE;
UPDATE kasatrace.staff SET active = false WHERE id = 'asha';
SET ROLE kasatrace_api;
SELECT set_config('app.staff_id', 'asha', false);
DO $$ BEGIN
  IF (SELECT count(*) FROM verifications) <> 0 THEN RAISE EXCEPTION 'a removed staff member could still read home pins'; END IF;
  RAISE NOTICE 'removed staff: no access';
END $$;
RESET ROLE;
