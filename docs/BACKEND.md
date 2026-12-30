# KasaTrace backend

How the data, the business rules, the roles and the live tracking fit together. For running the website, see the [README](../README.md).

## The big picture

```mermaid
flowchart LR
  subgraph Site["One website (index.html)"]
    A[app.js<br/>citizen version, en/hi/kn]
    S[staff.js<br/>staff version, 4 roles]
    M[map.js<br/>Google Maps, OpenStreetMap or drawn map]
  end
  P[Drivers' phones<br/>staff version, GPS] -->|position every few seconds| API
  A --> D[data.js<br/>picks a backend]
  S --> D
  D -->|REST + live updates| API[server/index.js<br/>Node.js HTTP API on the laptop]
  D -->|Claude-hosted page| SVC1[shared/service.js]
  D -->|plain browser| SVC2[shared/service.js]
  API --> SVC3[shared/service.js<br/>business rules]
  SVC3 --> SQL[(SQLite<br/>server/data/kasatrace.db<br/>+ uploaded photos)]
  SVC1 --> CDB[(Claude database<br/>+ photo storage)]
  SVC2 --> LS[(localStorage)]
  API --> AI[Claude API<br/>photo check, weight, cause, chat]
  CF[Cloudflare link<br/>https://….trycloudflare.com] --> API
```

One set of business rules, `shared/service.js`, runs in all three places. It reads and writes only through a small **store** interface, and each place supplies its own store:

| Where it runs | Store | Used for |
|---|---|---|
| Node.js server | `server/store-sqlite.js`: SQLite tables (`server/schema.sql`), photos in `server/data/uploads/` | The laptop server with its public link: the real website |
| Claude-hosted page | `ClaudeStore` in `data.js`: Claude's database, photos in the page's file storage | The Claude link: shared, live, AI included |
| Any browser | `LocalStore` in `data.js`: localStorage | GitHub Pages, or opening the file directly |

On the server, the service keeps the clock: every 1.5 seconds it dispatches "now" pickups, marks arrivals, and sends start and 5-minute alerts. In the other two modes the open pages do it.

For the city's own servers, `db/postgres/schema.sql` is the production PostgreSQL + PostGIS version of the same data model, with row-level security. Its checks are in `db/postgres/test.sql`.

## Roles

Citizens log in with a mobile number and a code (1234 until an SMS provider is connected). Staff log in with a staff ID and a PIN; the first account is the ward officer `admin`, who adds everyone else. Each staff call checks the role on the server (`needStaff` in `shared/service.js`); a ward officer can do everything.

| | Officer | Agent | Marshal | Driver |
|---|---|---|---|---|
| Live fleet map | yes | view | view | own vehicle |
| Check home pins (confirm, not accepted, take back) | yes | yes | no | no |
| Complaints | assign, move steps | view, file for callers | move steps (photo to mark cleaned) | no |
| Complaint evidence | yes | yes | yes | no |
| Places | add, move, delete, clean | no | clean (with photo), watch | no |
| Pickups | all | send a vehicle, cancel | no | own vehicle: arrived, weigh |
| Vehicles, routes, schedule, rates, staff accounts, simulation | yes | no | no | no |
| Vehicle status | any | no | no | own vehicle: report broken down |
| Notices to a route | yes | yes | no | no |
| Share GPS, start and end a run | no | no | no | yes |

## Business rules (shared/service.js)

| Rule | Where |
|---|---|
| **Home confirmation by location, no ID.** The citizen shares the phone's current location from home. If it is accurate to 100 m (`GPS_VERIFY_ACC_M`) and within 150 m of a route's path (`ROUTE_MATCH_M`), the home is confirmed at once and linked to the nearest route. A pin placed by hand, a weaker fix, or a location far from every route waits for an officer or agent, who moves the pin if needed, picks the route and confirms it, or says why not. A place more than 1.5 km from the ward centre is refused. Citizens can share a new location any time: by phone location it applies at once; a hand pin waits while the current home keeps its truck. The office can take back a confirmation, with a reason. | `submitVerification`, `staffVerify` |
| **Only confirmed homes track a truck, and only their own area's.** Tracking returns the citizen's route, the vehicle on it now, its position and an ETA. | `myTracking` |
| **Live position.** A driver's phone sends GPS every few seconds while collecting (at most one fix every 2.5 s per vehicle is kept). A fix up to 2 minutes old counts as live. Without one, the vehicle shows "last seen", or, with simulated trucks on, moves along its route. A broken-down vehicle stays where it stopped. | `driverGps`, `livePos` |
| **ETA.** The truck and the home are both projected onto the route's path; the distance along it at an average 10 km/h gives the minutes. "Near" is within 150 m. | `etaFor` |
| **Alerts.** When a route's run starts, its confirmed homes get a start alert; when the truck is 5 minutes away, a 5-minute alert by app, SMS or call, as each chose. Each alert goes once per day per home. | `tickRoutes` |
| **Breakdown and replacement.** A driver (or the officer) marks a vehicle broken down: the route's citizens are told. The officer sends another vehicle: the route, today's run and every citizen's tracking switch to it at once, and citizens are told. | `staffVehicleStatus`, `staffReplaceVehicle` |
| A report about a person needs a photo or video. House, vehicle or staff IDs and proof photos are **evidence**: officials only. | `fileComplaint` |
| A report at a map place adds a sighting to it. A cleaned (red) place turns yellow again after 3 sightings in 7 days. A marshal needs a photo to mark a place cleaned. | `fileComplaint`, `staffSetSpot` |
| The public map shows anonymous reports from the last 7 days: no name, phone, details or photo, and never reports about a person or a staff member. A report sent from home goes on the nearest collection route, rounded to 100 m, under the street name the route lists: never at the home. | `mapReportsView`, `publicPlace` |
| **Streets where the pickup was missed** are on every map for 7 days: reports a day, the state of the alert, and the stretch of the route to mark; never who reported. Confirmed homes on the street show which stretch (its ends are rounded). Without any, the street gets its share of the route that lists it, in the order the truck drives, so the place is approximate. Only officers and call-centre agents see a street that no route lists: a citizen typed it, and it could be an address. | `missedStreets`, `streetOnRoute` |
| Complaint steps only move forward: submitted, assigned, in progress, resolved. Each step is logged with who did it, and the citizen is told. Resolving starts the 7-day clean check. | `staffSetStep`, `staffAssign` |
| "The auto didn't come": one report per home per day. At 3 homes on one street, the collection team is alerted once, a complaint opens, and every home on the street is told. | `reportMissed` |
| Pickup price: Rs 20 for each kg short of 7 kg; free from 7 kg. "Now" pickups get a free pickup vehicle automatically (a vehicle covering a route is the last choice). A pickup on a driver's vehicle arrives when the driver taps "arrived" or their GPS is within 60 m. The driver's weighed kg sets the final price. | `bookPickup`, `tickPickups`, `staffPickup` |
| Recyclables: the amount is worked out on the server from the ward's rates. Booked, collected (weighed), then paid by UPI. | `bookSale`, `staffSale` |
| Notices go to the confirmed homes on a route (or every route). | `staffNotice` |

## Data model

| What | SQLite table (server) | PostgreSQL (production) | Claude database path |
|---|---|---|---|
| Citizens (with home confirmation, home pin, route) | `users` (`verify_json`, `home_lat/lng`, `route_id`) | `users` + `verifications` (every home pin and decision) | `profiles/{uid}` |
| Staff | `staff` (role, phone, vehicle, active) | `staff` | `staff/{id}` (page owner and editors) |
| Login codes, sessions | `otp_requests`, `sessions` | same | Claude sign-in |
| Photos | `photos` (`proof`, `pickup`) + files; no ID photos | `photos` (object storage keys) | page file storage; a visitor's photo (they may not upload files there) goes to `photos/{uid}/items/{id}` as a small JPEG |
| Complaints, timeline, evidence | `complaints`, `complaint_events`, `evidence` | same, timeline by trigger | `complaints/{id}`, `evidence/{uid}/items/{id}` |
| Map places and sightings | `spots`, `spot_reports` | same (+ PostGIS) | `spots/{id}`, `spot_reports/{id}` |
| "Auto didn't come" | `missed_reports`, `missed_alerts` | same | `missed/{id}`, `missed_alerts/{day_street}` |
| Vehicles | `vehicles` (status, latest fix) | `vehicles` + `vehicle_latest` view | `vehicles/{no}` |
| Routes | `routes` (streets, vehicle, colour, path) | `routes` (+ PostGIS line) | `route_defs/{id}` |
| Runs (one per route per day) | `runs` | `runs` | `runs/{day_route}` |
| GPS trail | `vehicle_positions` (30 days kept) | `vehicle_positions` | `positions/{no_at}` |
| Pickups | `pickups` | `pickups` | `pickups/{id}` |
| Recyclables | `recyclable_sales` | `recyclable_sales`, `recycle_rates` | `sales/{id}` |
| Call-backs | `callbacks` | `callbacks` | `callbacks/{id}` |
| Notifications, notices | `notifications`, `notices` | same | `profiles/{uid}/notifs/{id}`, `notices/{id}` |
| Settings (simulation, schedule, rates) | `meta` | `wards`, `recycle_rates` | `meta/{key}` |

IDs people read out on the phone stay short: `KT-1206-0453` (complaint), `PU-0012` (pickup), `SL-0003` (recyclables), `KT-CB-0001` (call-back).

## REST API (Node server)

All bodies are JSON. Citizens and staff log in with separate HttpOnly cookies. Errors come back as `{error: {code, message}}` with a matching HTTP status.

| Method and path | Who | What |
|---|---|---|
| `GET /api/health` | anyone | `{app, mode, ai}`: the website uses it to find the server |
| `POST /api/auth/otp` `{phone}`, `POST /api/auth/verify` `{phone, otp}`, `POST /api/auth/logout` | citizen | Log in (code 1234 for now); the account is made on first login |
| `GET /api/me/bootstrap` | citizen | Profile and home confirmation, complaints, notifications, pickup, sales, map, route, schedule, rates |
| `GET /api/me/track` | citizen | My area's truck: route, vehicle, position, ETA, state; and my pickup vehicle |
| `PATCH /api/me`, `PATCH /api/me/prefs` | citizen | Profile (name, address, street); alert settings |
| `POST /api/me/verify` `{method: gps\|map, lat, lng, acc, address, street}` | citizen | Confirm the home by location: an accurate phone location near a route is confirmed at once (the answer names the route); a hand pin waits for the office |
| `POST /api/complaints`, `POST /api/missed` | citizen | Report (with GPS or a place); "the auto didn't come" |
| `POST /api/pickups`, `/api/pickups/:id/cancel`, `/api/pickups/:id/handover` | citizen | Book, cancel, hand over |
| `POST /api/sales`, `POST /api/callbacks`, `POST /api/notifications/read` | citizen | Recyclables, call-back request, mark notifications read |
| `GET /api/map` | anyone | Public map: places, 7-day counts, anonymous reports, streets where the pickup was missed |
| `POST /api/ai/:kind` (`photo`, `weigh`, `spot`, `callback`, `chat`) | citizen or staff | AI, only with `ANTHROPIC_API_KEY`; limited per person per hour |
| `GET /api/stream`, `GET /api/changes?since=` | citizen or staff | Live updates: Server-Sent Events, or a change feed to poll where a link buffers the stream |
| `POST /api/staff/login` `{id, pin}`, `/api/staff/logout`, `GET /api/staff/me`, `POST /api/staff/me/pin` | staff | Log in and out, change own PIN |
| `GET /api/staff/snapshot` | staff | Everything the role's screens show |
| `GET /api/staff/fleet` | staff | Vehicles with live positions, runs, routes (drivers: own vehicle) |
| `GET /api/staff/citizens?q=&status=`, `POST /api/staff/citizens/:uid/verify` `{action: approve\|reject\|remove, routeId, lat, lng, street, reason}` | officer, agent | Search citizens; confirm a home pin with its route, say why not, or take back a confirmation |
| `GET /api/staff/complaints/:id/evidence`, `POST /api/staff/complaints` | officer, agent, marshal; agent | Evidence; file for a caller |
| `POST /api/staff/complaints/:id/step` `{step, note, photo}`, `POST /api/staff/complaints/:id/assign` | marshal, officer; officer | Move forward; assign |
| `POST /api/staff/spots`, `PUT /api/staff/spots/:id`, `DELETE /api/staff/spots/:id`, `POST /api/staff/spots/:id` | officer; marshal | Add, move, delete places; clean or watch |
| `POST /api/staff/pickups/:id/(assign\|arrive\|weigh\|cancel)` | officer, agent, driver (own) | Dispatch and weighing |
| `POST /api/staff/sales/:id/(collect\|pay)`, `POST /api/staff/callbacks/:id/close` | driver, officer; agent | Recyclables; call-backs |
| `POST /api/staff/vehicles`, `DELETE /api/staff/vehicles/:no`, `POST /api/staff/vehicles/:no/status` | officer; driver (own, broken only) | Fleet; breakdowns |
| `POST /api/staff/routes`, `DELETE /api/staff/routes/:id`, `POST /api/staff/routes/:id/vehicle`, `POST /api/staff/routes/:id/trail` | officer | Routes; send a replacement; path from today's GPS trail |
| `POST /api/staff/gps` `{lat, lng, speed, heading, acc}`, `POST /api/staff/run/(start\|end)` | driver | The phone as the vehicle's tracker |
| `POST /api/staff/staff`, `/api/staff/notices`, `/api/staff/settings`, `/api/staff/rates`, `/api/staff/reset` | officer (notices: agent too) | Accounts, notices, simulation and schedule, rates, clear test data |
| `GET /api/staff/photos/:id` | staff | A stored photo (drivers: pickup photos only) |

## Running behind the Cloudflare link

- `cloudflared tunnel --url http://localhost:8080` gives a free `https://….trycloudflare.com` address with no account. The address changes each time it restarts.
- The link holds back `text/event-stream` responses, so the website waits 4 seconds for the stream's first message and otherwise polls `GET /api/changes` every 2.5 seconds. Truck positions are fetched every 3 seconds either way.
- Phones share their location only on HTTPS pages (or on `localhost`). The link is HTTPS, so drivers can share GPS through it.
- The server reads `X-Forwarded-Proto` to mark cookies Secure, and its Content Security Policy allows only its own files plus OpenStreetMap tiles, so maps served from it use OpenStreetMap even with a Google Maps key in `config.js`.

## Security and privacy

- Session cookies are random 32-byte tokens; only their SHA-256 is stored. Staff PINs are hashed with scrypt. OTP attempts are limited. A staff member whose account is switched off is logged out at their next request.
- Content Security Policy, `nosniff`, same-origin referrer and frame protection on every response. The server only serves the website's own files: never `server/`, `.env` or the database.
- Every input is checked and trimmed on the server. Amounts, prices and ETAs are always computed on the server.
- No ID is asked for or stored: homes are confirmed by location. The home pins citizens send are seen only by ward officers and call-centre agents: in the API, and in PostgreSQL row-level security. Evidence is visible only to officers, agents and marshals. ID photos from the earlier ID-proof version are deleted when the server starts or an officer opens the staff version.
- The public map never carries a citizen's name, phone, user ID, details or photo, and never shows reports about a person or a staff member. That is "trace the cause, not the culprit" in code.
- On the Claude-hosted page, the database rules keep staff accounts to the page owner and editors, citizens' profiles and inboxes private to them, and evidence write-only for citizens. Photos a citizen sends there can be opened only by that citizen and the page owner and editors. The page owner works in the staff version with their Claude sign-in, in any role.

## Going to production

1. **Database:** PostgreSQL with PostGIS (`db/postgres/schema.sql`), on Supabase or the city's servers. The API sets `app.user_id` or `app.staff_id` per request so row-level security applies.
2. **Photos:** object storage (S3 or Supabase Storage), with faces and number plates blurred before saving.
3. **SMS, calls and OTP:** an Indian provider such as MSG91 or Exotel, for login codes and for alerts whose channel is `sms` or `call`.
4. **Trucks:** BSWML's vehicle GPS feed into `vehicle_positions`, alongside the drivers' phones. This needs a data-sharing agreement with BSWML.
5. **Hosting:** a named Cloudflare tunnel with the ward's own domain, or any cloud server; the same `npm start`.
6. **AI:** the Claude API key stays on the server; prompts are in `shared/prompts.js`.
