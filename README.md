# KasaTrace: trace the cause, not the culprit

Built by **Team Invictus** (Sahithya, Jayanth, Narendra, Anjana) for **HackBites 4.0**, Dept. of ISE, Global Academy of Technology, RR Nagar, Bengaluru. Theme: Sustainability.

KasaTrace tackles Bengaluru's recurring garbage blackspots. Instead of trying to catch dumpers, it finds out *why* a spot keeps coming back (missed autos, no bin, bulky waste with nowhere to go, shops closing after the last pickup) and fixes that cause.

## What's in it

**Citizen app.** A phone-style web app in **English, Hindi and Kannada**, built for ages 18 to 75: large text, read-aloud, voice typing, light and dark mode.

1. **Report a problem**: photo proof, AI photo check, a tracker that updates as staff act, a call-back request, and a 7-day "still clean?" check.
2. **Waste map** of Ideal Homes, RR Nagar: green = give waste here, red = cleaned, no dumping, yellow = watched. Citizens' reports appear as anonymous pins.
3. **Book a pickup**: choose wet or dry, snap a photo, and AI estimates the weight and suggests the vehicle. Free from 7 kg; Rs 20 for each kg short of 7. The driver weighs it and the final price follows.
4. **Daily Kasa**: the schedule, the live garbage auto, and start and 5-minute alerts by app, SMS or call. Plus "The auto didn't come": 3 homes on a street alert the contractor.
5. **Sell recyclables** to the corporation, paid by UPI after weighing.
6. **KasaMitra**, the AI helper, answering from the citizen's own data in all three languages.

**Staff panel** (`#staff`) for the ward office: an overview, the complaints queue with officials-only evidence, pickup dispatch and weighing, recyclables, call-backs, map places with AI cause analysis, today's route and missed-auto alerts.

**Backend.** One set of business rules (`shared/service.js`) that runs on three backends:

| | AI | Data | Who it's for |
|---|---|---|---|
| **Claude-hosted link** | On (Claude) | Claude's database, shared and live | The demo: open the link while signed in to Claude |
| **Node.js server** (`npm start`) | On with your Claude API key, otherwise offline answers | SQLite (`server/data/kasatrace.db`) | Running it yourself, on a laptop or in the cloud |
| **Any static host** (GitHub Pages) | Offline answers | This browser only | A quick look, no setup |

For the city's own servers there is a production **PostgreSQL + PostGIS** schema with row-level security (`db/postgres/`). How it all fits together, the data model and the API: **[docs/BACKEND.md](docs/BACKEND.md)**.

## Run the server

Needs **Node.js 22.13 or newer** (Node 24 LTS recommended). There are no packages to install: the server uses Node's built-in HTTP and SQLite.

```bash
git clone https://github.com/jayanth029/Kasatrace.git
cd Kasatrace
npm start
```

Then open:

- **Citizen app:** http://localhost:8080. Log in with any 10-digit number; the OTP is **1234**.
- **Staff panel:** http://localhost:8080/#staff (or the link beside the phone). Staff ID **admin**, PIN **4321**.

Open both side by side. Whatever staff do appears on the citizen's phone straight away, and the reverse.

**AI on the server (optional).** Copy `.env.example` to `.env` and set `ANTHROPIC_API_KEY` (from console.anthropic.com). This turns on the photo check, weight estimate, cause analysis and KasaMitra chat. Without a key, everything else works and KasaMitra gives its offline answers.

Other settings are in `.env.example`: port, staff ID and PIN, demo OTP, AI model and hourly limit. To start with an empty database: `npm run db:reset`.

## Try it in 2 minutes

1. Citizen: **Map**, tap *Corner near RR Nagar Metro*, then *Report a problem here*, and send.
2. Staff panel: **Complaints**, then *Assign to ward officer*. The citizen's phone shows the update.
3. Citizen: **Book a pickup**, *Wet waste*, a photo or a size, then confirm. A driver is assigned. In the staff panel, *Mark arrived*; on the phone, hand it over; in the staff panel, *Confirm weight*.
4. Citizen: on Home, tap *Report missed pickup*, then add two neighbours' reports. The contractor is alerted and the street turns amber on the map.
5. Staff panel: **Map places**, then *Find the cause with AI* on a yellow spot.

Before showing it, open the staff panel, then **Demo tools**, then **Reload map demo data**, so the map's 7-day report bars end today.

## Files

```
index.html  app.css  i18n.js  app.js     the citizen app (unchanged look; about 400 strings in en/hi/kn)
staff.js  staff.css                      the staff panel
data.js                                  picks the backend: Claude database, the server, or this browser
shared/service.js                        every business rule, run by all three backends
shared/seed.js                           the ward, map places, rates, route geometry, demo data
shared/prompts.js                        the AI prompts (same for Claude in the page and the server)
server/index.js                          Node.js server: REST API, logins, live updates, staff routes, the app's files
server/store-sqlite.js  server/schema.sql   SQLite storage
server/ai.js                             Claude API calls (with your key)
db/postgres/schema.sql  test.sql         production PostgreSQL + PostGIS schema and its checks
docs/BACKEND.md                          architecture, data model, API, security
tests/                                   API, AI, browser and browser-only tests
```

## Tests

```bash
npm test                                        # 21 API checks: citizen and staff flows, privacy, rules
node tests/ai-mock.test.js                      # AI requests against a stand-in Claude API
node tests/browser.test.js                      # 18 checks in a real browser: phone and staff panel side by side (needs Playwright)
node tests/local.test.js                        # browser-only mode, two tabs (needs Playwright)
psql "$DATABASE_URL" -f db/postgres/schema.sql -f db/postgres/test.sql   # PostgreSQL rules and row-level security
```

## Privacy

Proof photos and the house, vehicle or staff numbers citizens give are **evidence for officials only**. The public map shows anonymous reports: no names, phone numbers or photos, and never reports about a person or a staff member. Demo logins send no SMS, and no real payments are made.
