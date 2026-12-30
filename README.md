# KasaTrace: trace the cause, not the culprit

Built by **Team Invictus** (Sahithya, Jayanth, Narendra, Anjana) for **HackBites 4.0**, Dept. of ISE, Global Academy of Technology, RR Nagar, Bengaluru. Theme: Sustainability.

KasaTrace tackles Bengaluru's recurring garbage blackspots. Instead of trying to catch dumpers, it finds out *why* a spot keeps coming back (missed trucks, no bin, bulky waste with nowhere to go, shops closing after the last pickup) and fixes that cause.

It is one website with two versions, switched from the bar at the top of every page: **Citizen** and **Staff**.

## Citizen version

In **English, Hindi and Kannada**, built for ages 18 to 75: large text, read-aloud, voice typing, light and dark mode. It works on phones and on computers.

1. **Confirm your home, no ID needed.** Stand at home and tap *Use my current location*. If the phone's location is accurate to 100 m and close to a collection route, your home is confirmed at once and linked to that route's truck. If the phone can't share its location, tap your home on the map instead; the ward office checks that pin first. Your exact location is seen only by ward officials, never on the public map.
2. **Your area truck, live.** Confirmed homes see their own area's truck moving on the street map, with "reaches your home in about N minutes", a start alert and a 5-minute alert. If the truck breaks down, you are told at once, and when the ward office sends another truck, the map follows the new one.
3. **Report a problem** with a photo and "My location now". Track it as staff act on it, and get a 7-day "still clean?" check.
4. **Waste map** on Google Maps (OpenStreetMap until you add a key): green = give waste here, red = cleaned, no dumping, yellow = watched. A street where the pickup was missed is orange, with the number of reports today (dotted: earlier this week). Citizens' reports appear as anonymous pins. All of this is on every other map too, for citizens and staff.
5. **Book a pickup**: snap a photo and AI estimates the weight. Free from 7 kg; Rs 20 for each kg short of 7. The vehicle shows on the map on its way, and the driver's weighed kg sets the final price.
6. **The auto didn't come**: one report marks the street on every map; when 3 homes on a street report it, the collection team is alerted.
7. **Sell recyclables**, paid by UPI after weighing, and **KasaMitra**, the AI helper.

People who haven't confirmed their home yet can use everything except truck tracking. Moving house? Share the new location any time; a hand-placed pin keeps your current home (and its truck) until the office checks it.

## Staff version

Each staff member logs in with their own **staff ID and PIN**, and sees only what their role needs.

| Role | What they do |
|---|---|
| **Ward officer** | Live map of every truck; check the home pins citizens place by hand (and take back a wrong one); assign and close complaints; send a replacement when a truck breaks down; add and move map places; manage vehicles, routes (drawn on the map or taken from a day's GPS trail) and the weekly schedule; add staff; send notices; set recycling rates; turn simulated trucks on for presentations |
| **Driver** | The phone becomes the truck's GPS tracker: start and end collection, share location, report a breakdown, see their pickups with directions, weigh and finish |
| **Call-centre agent** | Call-backs, home checks, file a complaint for someone who phoned in, pickups, notices, and the live map to answer "where is the truck?" |
| **Marshal** | Complaints assigned to them, and cleaning up places, with a photo of the result |

## Run it on your laptop, with a public link for phones

The laptop runs the server; a free Cloudflare link lets anyone's phone open it.

**1. Install Node.js** 22.13 or newer (24 LTS recommended) from [nodejs.org](https://nodejs.org). There are no other packages to install.

**2. Get the code and start the server**

```bash
git clone https://github.com/jayanth029/Kasatrace.git
cd Kasatrace
npm start
```

Open **http://localhost:8080** on the laptop.

**3. Make the public link.** Install `cloudflared`:

- Windows: `winget install --id Cloudflare.cloudflared`
- macOS: `brew install cloudflared`
- Linux, or any other way: [Cloudflare's downloads page](https://developers.cloudflare.com/tunnel/downloads/) or the [cloudflared releases on GitHub](https://github.com/cloudflare/cloudflared/releases)

Then, in a second terminal, while the server is running:

```bash
cloudflared tunnel --url http://localhost:8080
```

It prints a link like `https://some-words.trycloudflare.com`. Share that link: citizens and staff open it on their phones. It is HTTPS, which phones need before they will share their location.

**4. First staff login.** Open the link, tap **Staff**, and log in with staff ID **admin** and PIN **4321**. Change the PIN at once (**Settings**). Then:

- **Staff**: add each person with their own ID and PIN. Link each driver to their vehicle.
- **Fleet and routes**: put in your real vehicle numbers, and draw each route along its streets (or have the driver run it once with location on, then use *Use today's GPS trail*).
- **Places**: check the 8 starting places and move their pins if needed.

**5. Citizens** open the link, choose a language, log in with their mobile number and the code **1234**, then tap *Confirm my home* and *Use my current location* while at home.

Good to know:

- Keep the laptop plugged in, awake and online while people use it. Data is saved in `server/data/` on the laptop.
- The free link changes every time `cloudflared` restarts. For a fixed address, set up a named Cloudflare tunnel with your own domain.
- The free link holds back the server's live stream, so the website checks for changes every few seconds instead. It does this by itself.
- Drivers keep the staff version open on their phone while driving, so the location keeps going. Most phones stop sharing it when the screen locks.
- SMS is not connected yet: the login code is always 1234, and SMS and call alerts show inside the website.

## Presentation tips

- **Simulated trucks**: in the staff version, *Live map*, switch on **Simulated trucks**. Vehicles without live GPS then drive their routes, so the citizen's map has a moving truck even when nobody is driving. Citizens see them marked *Simulated*. Switch it off for real use.
- **Clear test data**: *Settings* > *Clear test data* removes test complaints, pickups and notices, and keeps accounts, confirmed homes, vehicles and routes.

## Try it in 3 minutes (two phones, or two browser windows)

1. **Citizen:** log in, tap *Confirm my home*, then *Use my current location* and *Confirm my home*. Near a route, the home is confirmed at once and *Daily Kasa* shows the area truck. (On a computer without GPS, tap the home on the map instead and send it to the ward office.)
2. **Ward officer:** *Home checks* lists pins placed by hand. *Check the pin*: the pin, the nearest route and the address show. Move the pin if needed, pick the route, then *Confirm the home*. The citizen's phone updates at once.
3. **Driver** (add one in *Staff*, linked to KA 02 HF 2290): log in on a phone, *Start collection*. The citizen's *Daily Kasa* shows the truck and its ETA.
4. **Driver:** *Report breakdown*. The citizen is told. **Officer:** on *Live map* the route turns red; choose the spare and *Send this vehicle*. The citizen's map follows the new truck.
5. **Citizen:** *Report* > *My location now* with a photo. **Officer:** assign it to a marshal; the **marshal** resolves it with a photo.
6. **Citizen:** add your street in *Settings* (for example 3rd Cross), then *Map* > *Pickup missed* > *Report missed pickup*. The street turns orange on every map: the neighbours', the driver's and the officer's. The third home that reports alerts the collection team.

## Other ways to open it

| | AI | Data | Map |
|---|---|---|---|
| **Laptop server** (above) | On with your Claude API key | SQLite on the laptop, shared by everyone with the link | OpenStreetMap |
| **Claude-hosted link** | On (Claude) | The page's Claude database, shared and live. The page owner opens the staff version in any role. | Drawn map of the ward; turn on simulated trucks to see them move |
| **Any static host** (Netlify, GitHub Pages, or opening `index.html`) | Offline answers | This browser only (staff: admin / 4321) | Google Maps with your key, otherwise OpenStreetMap |

**AI on the server (optional).** Copy `.env.example` to `.env` and set `ANTHROPIC_API_KEY` (from console.anthropic.com). This turns on the photo check, weight estimate, cause analysis, call-back sorting and KasaMitra chat. Without a key everything else works, and KasaMitra gives offline answers.

**Google Maps (optional).** Paste a Google Maps key into `config.js`. Every map, citizen and staff, then uses Google Maps; without a key, or if Google refuses it, the site shows OpenStreetMap.

- To try it without a billing account, get a [Maps Demo Key](https://developers.google.com/maps/documentation/javascript/demo-key): free, 100 requests a day, for testing only. For real use, [create a key](https://developers.google.com/maps/documentation/javascript/get-api-key) with billing on.
- Visitors' browsers can see the key. Before using a key with billing, limit it in the Google Cloud console: *Websites* to your site's address (for example `https://kasatrace.netlify.app/*`), and *API restrictions* to the Maps JavaScript API. A demo key cannot be limited, but it cannot be charged for either: when its daily requests run out, the site shows OpenStreetMap until the next day.
- A visit normally uses one map load, however many map screens are opened.
- Still seeing OpenStreetMap after adding a key? The browser console says why.
- The laptop server's security policy allows only OpenStreetMap, so maps stay on OpenStreetMap there.

To start again with an empty database: `npm run db:reset`. A database from the earlier demo build is moved aside automatically the first time this version starts.

## Files

```
index.html  app.css  i18n.js  app.js    the citizen version (about 500 strings in en/hi/kn)
staff.js  staff.css                     the staff version: one screen set per role
config.js                               your Google Maps key
map.js                                  every map: Google Maps, OpenStreetMap tiles, or the drawn ward map
data.js                                 picks the backend: the server, Claude's database, or this browser
shared/service.js                       every business rule, run by all three backends
shared/seed.js                          the ward, the 8 starting places, starter vehicles and routes, rates, map geometry
shared/prompts.js                       the AI prompts (same for Claude in the page and the server)
server/index.js                         Node.js server: REST API, logins, roles, live updates, the website's files
server/store-sqlite.js  server/schema.sql   SQLite storage
server/ai.js                            Claude API calls (with your key)
db/postgres/schema.sql  test.sql        production PostgreSQL + PostGIS schema with row-level security, and its checks
docs/BACKEND.md                         architecture, data model, API, security
tests/                                  API, AI, browser and browser-only tests
```

## Tests

```bash
npm test                 # 40 API checks (citizen, 4 staff roles, home confirmation by location, GPS, breakdowns, privacy) + 5 AI request checks
npm run test:browser     # 19 checks in real browsers: citizen, officer, driver, agent and marshal at once; plus browser-only and Google Maps modes (needs Playwright)
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f db/postgres/schema.sql -f db/postgres/test.sql   # PostgreSQL rules and row-level security
```

## Privacy

- No ID is ever asked for or stored. A home is confirmed by its location, and exact home locations are seen only by ward officers and call-centre agents, never by drivers, marshals or other citizens.
- Proof photos and the house, vehicle or staff numbers citizens give are evidence for officials only.
- The public map shows anonymous reports: no names, phone numbers or photos, and never reports about a person or a staff member. A report sent from home is shown on the truck's route close by, never at the home.
- A missed pickup shows only the street and how many reports came in. A street that no route lists was typed by hand and could be an address, so only the ward office and the call centre see it.
- A citizen sees only their own area's truck, and only after their home is confirmed.
