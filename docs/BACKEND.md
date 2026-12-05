# KasaTrace backend

How the data, the business rules and the servers fit together. For running the app, see the [README](../README.md).

## The big picture

```mermaid
flowchart LR
  subgraph Phone["Citizen app (index.html)"]
    A[app.js<br/>screens, en/hi/kn]
  end
  subgraph Desk["Staff panel (index.html#staff)"]
    S[staff.js]
  end
  A --> D[data.js<br/>picks a backend]
  S --> D
  D -->|Claude-hosted page| SVC1[shared/service.js<br/>business rules]
  D -->|plain browser| SVC2[shared/service.js]
  D -->|REST + live updates| API[server/index.js<br/>Node.js HTTP API]
  API --> SVC3[shared/service.js]
  SVC1 --> CDB[(Claude database<br/>+ photo storage)]
  SVC2 --> LS[(localStorage)]
  SVC3 --> SQL[(SQLite<br/>server/data/kasatrace.db)]
  API --> AI[Claude API<br/>photo check, weight, cause, chat]
  A -. Claude-hosted .-> CAI[Claude in the page<br/>AI, read-aloud, voice]
```

One set of business rules, `shared/service.js`, runs in all three places. It reads and writes only through a small **store** interface, and each place supplies its own store:

| Where it runs | Store | Used for |
|---|---|---|
| Node.js server | `server/store-sqlite.js`: SQLite tables (`server/schema.sql`) | Laptop or cloud server; the "real backend" |
| Claude-hosted page | `ClaudeStore` in `data.js`: Claude's database, photos in the page's file storage | The demo link: shared, live, AI included |
| Any browser | `LocalStore` in `data.js`: localStorage | GitHub Pages, or opening the file directly |

For the city's own servers, `db/postgres/schema.sql` is the production PostgreSQL + PostGIS version of the same data model. Its checks are in `db/postgres/test.sql`.

## Business rules (shared/service.js)

| Rule | Where |
|---|---|
| Login: 10-digit mobile number + OTP. Demo OTP is `1234`, and no SMS is sent. New citizens get the sample history so the app looks lived-in (`KT_DEMO=off` turns that off). | `signIn` |
| A report about a person needs a photo or video. House, vehicle or staff IDs and proof photos are **evidence**: officials only. | `fileComplaint` |
| A report at a map spot adds a sighting to that spot. A cleaned (red) spot turns yellow again after 3 sightings in 7 days. | `addSpotReport` |
| The public map shows anonymous reports from the last 7 days: no name, phone, details or photo, and never reports about a person or a staff member. | `mapReportsView` |
| Complaint steps only move forward: submitted, assigned, in progress, resolved. Each step is logged on the timeline and the citizen is notified. Resolving starts the 7-day clean check. | `staffSetStep` |
| "The auto didn't come": one report per home per day. At 3 homes on one street, the contractor is alerted once, a complaint opens at "contractor alerted", and every home on the street is told. | `reportMissed` |
| Pickup price: Rs 20 for each kg short of 7 kg; free from 7 kg. The estimate comes from the AI photo check or the size chosen. The driver's weighed kg sets the final price. | `bookPickup`, `staffPickup` |
| "Now" pickups get a driver automatically after a few seconds, and arrive after the travel time (demo: 30 seconds). Staff can assign scheduled ones, mark arrival and weigh. | `tick`, `staffPickup` |
| Morning route: when it starts, citizens get a start alert, then a 5-minute alert by app, SMS or call, as each chose. Each alert is sent once. | `startRoute`, `tickRoute` |
| Recyclables: amount worked out on the server from the rate card (the client's amount is ignored). Booked, then collected (weighed), then paid by UPI with a notification. | `bookSale`, `staffSale` |
| Call-back requests are sorted by AI (category, urgency, department) when AI is on, and staff mark them called. | `requestCallback`, `staffCallback` |

## Data model

| What | SQLite table (server) | PostgreSQL (production) | Claude database path |
|---|---|---|---|
| Citizens | `users` | `users` (RLS: own row) | `profiles/{uid}` |
| Staff | `staff` | `staff` | owner and editors of the page |
| Login codes, sessions | `otp_requests`, `sessions` | same | Claude sign-in |
| Complaints | `complaints` | `complaints` (RLS: own rows) | `complaints/{id}` |
| Complaint timeline | `complaint_events` | `complaint_events` (filled by trigger) | `events` list inside the complaint |
| Evidence (officials only) | `evidence` + `photos` | `evidence` (citizen can add, not read back) + `photos` | `evidence/{uid}/items/{id}` + page file storage |
| Map places | `spots` | `spots` (+ PostGIS `geog`) | `spots/{id}` |
| Sightings at a place | `spot_reports` | `spot_reports` (+ red-to-yellow trigger) | `spot_reports/{id}` |
| "Auto didn't come" | `missed_reports`, `missed_alerts` | same, with one-per-home and one-alert-per-street keys | `missed/{id}`, `missed_alerts/{day_street}` |
| Collection route | `route_runs`, `vehicles`, `vehicle_positions` | same | `routes/{day}` |
| Pickups | `pickups` | `pickups` | `pickups/{id}` |
| Recyclables | `recyclable_sales`, `recycle_rates` | same | `sales/{id}` |
| Call-backs | `callbacks` | `callbacks` | `callbacks/{id}` |
| Notifications | `notifications` (with dedupe key) | same | `profiles/{uid}/notifs/{id}` |
| AI usage | `ai_requests` (rate limit) | `ai_requests` | (Claude's own limits) |

IDs people read out on the phone stay short: `KT-1206-0453` (complaint), `PU-0012` (pickup), `SL-0003` (recyclables), `KT-CB-0001` (call-back).

## REST API (Node server)

All bodies are JSON. Citizens and staff log in with separate HttpOnly cookies.

| Method and path | Who | What |
|---|---|---|
| `GET /api/health` | anyone | `{app, ai, demo}`: the app uses it to find the server |
| `POST /api/auth/otp` `{phone}` | anyone | Start login (demo code 1234, no SMS) |
| `POST /api/auth/verify` `{phone, otp}` | anyone | Log in; creates the account on first login |
| `POST /api/auth/logout` | citizen | |
| `GET /api/me/bootstrap` | citizen | Everything the app shows: profile, complaints, notifications, pickup, sales, map, route, missed status |
| `PATCH /api/me`, `PATCH /api/me/prefs` | citizen | Profile; alert settings (`two`, `start`, `five`, `via`) |
| `POST /api/complaints` | citizen | File a report (photo as a data URL) |
| `POST /api/missed` `{add}` | citizen | "The auto didn't come" |
| `POST /api/route/start` | citizen (demo) or staff | Start today's route |
| `POST /api/notifications`, `POST /api/notifications/read` | citizen | Test alert; mark all read |
| `POST /api/pickups`, `/api/pickups/:id/cancel`, `/api/pickups/:id/handover` | citizen | Book, cancel, hand over |
| `POST /api/sales` | citizen | Book a recyclables pickup |
| `POST /api/callbacks` | citizen | Ask for a call back |
| `POST /api/me/reset-demo` | citizen | Put back the sample history |
| `GET /api/map` | anyone | Public map: places, 7-day counts, anonymous reports |
| `POST /api/ai/:kind` (`photo`, `weigh`, `spot`, `callback`, `chat`) | citizen or staff | AI, only with `ANTHROPIC_API_KEY`; limited per person per hour |
| `GET /api/stream` | citizen or staff | Live updates (Server-Sent Events) |
| `POST /api/staff/login` `{id, pin}`, `/api/staff/logout`, `GET /api/staff/me` | staff | |
| `GET /api/staff/snapshot` | staff | Overview numbers and every list |
| `GET /api/staff/complaints/:id/evidence`, `GET /api/staff/photos/:id` | staff | Officials-only evidence and photos |
| `POST /api/staff/complaints/:id/step` `{step, note}` | staff | Move a complaint forward |
| `POST /api/staff/spots/:id` `{k, cleaned}` | staff | Green, red (cleaned) or yellow |
| `POST /api/staff/pickups/:id/(assign\|arrive\|weigh\|cancel)` | staff | Dispatch and weighing |
| `POST /api/staff/sales/:id/(collect\|pay)` | staff | Recyclables |
| `POST /api/staff/callbacks/:id/close` | staff | Mark called |
| `POST /api/staff/route/start`, `POST /api/staff/reset-demo` `{scope}` | staff | Route; reload demo data (`map`) or erase activity (`all`) |

Errors come back as `{error: {code, message}}` with a matching HTTP status.

## Security and privacy

- Session cookies are random 32-byte tokens; only their SHA-256 is stored. Staff PINs are hashed with scrypt. OTP attempts are limited.
- Content Security Policy, `nosniff`, same-origin referrer and frame protection on every response. The server only serves the app's own files: never `server/`, `.env` or the database.
- Every input is checked and trimmed on the server. Amounts and prices are always computed on the server.
- Evidence (house, vehicle or staff numbers, proof photos) is visible only to staff, everywhere: in the API, in the Claude database rules, and in PostgreSQL row-level security.
- The public map never carries a citizen's name, phone, user ID, details or photo, and never shows reports about a person or a staff member. That is "trace the cause, not the culprit" in code.
- In the Claude-hosted page, the database rules are: shared data for people who can use the page; citizens' own profiles and inboxes private to them (staff can reach them); evidence write-only for citizens and readable by staff only. Anyone who can only view the page gets the full demo in their own browser instead.

## Adding another database

Write a store with the methods in `server/store-sqlite.js` (`getUser`, `saveComplaint`, `listSpotReports`, `addNotif`, `nextId`, `putPhoto` and the rest). The objects it takes and returns are plain JSON, so `shared/service.js` and the whole app work unchanged. `db/postgres/schema.sql` already has the tables for a PostgreSQL store.

## Going to production

1. **Database:** PostgreSQL with PostGIS (`db/postgres/schema.sql`), on Supabase or the city's servers. The API sets `app.user_id` or `app.staff_id` per request so row-level security applies.
2. **Photos:** object storage (S3 or Supabase Storage), with faces and number plates blurred before saving.
3. **SMS, calls and OTP:** an Indian provider such as MSG91 or Exotel, used for login codes and for notifications whose channel is `sms` or `call`.
4. **Live auto:** BSWML's vehicle GPS feed into `vehicle_positions`, in place of the 90-second demo route. This needs a data-sharing agreement with BSWML.
5. **AI:** the Claude API key stays on the server; prompts are in `shared/prompts.js`.
