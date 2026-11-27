# SaafStop: know before you go

SaafStop is a mobile-web stop guide for road trips on unfamiliar Indian highways. For each dhaba, café, fuel pump or food plaza ahead, it shows what maps don't: the washroom's **water, lock, lighting and cleanliness**, the **toilet type**, the **access rule** (free, customers only, paid), **when it was last checked**, and **how confident** we are.

This repository is a working **localhost prototype** for a product demo. The whole core loop runs against a real local SQLite database; no screen is hard-coded.

> **Demo data.** Every stop name is invented and every score is made up. Place names (Murthal, Karnal, Mandi…) are only used as landmarks.

---

## Setup

You need **Node.js 18.18 or newer** (tested on Node 22) and npm. No API keys, no accounts, no paid services. Once `npm install` has run, the app needs no internet.

```bash
npm install
```

```bash
npm run dev
```

Then open:

- **App:** http://localhost:3000. On a desktop it shows inside a phone frame, with the demo tools beside it. On a phone-width window it fills the screen.
- **Admin and metrics:** http://localhost:3000/admin

The first start creates and seeds `data/saafstop.sqlite`. It's a normal SQLite file you can open with any SQLite tool.

| Command | What it does |
|---|---|
| `npm run dev` | Starts the API and the Vite dev server on one port (3000). To use another port: `PORT=3001 npm run dev` |
| `npm test` | Runs 68 tests: the scoring engine, the check-in rules, metric definitions, and end-to-end API tests over HTTP |
| `npm run typecheck` | Runs the TypeScript compiler on everything |
| `npm run seed` | Resets the database to the demo seed. Stop the server first, or use **Reset all data** in the demo tools instead |
| `npm run build:preview` | Builds `dist-preview/SaafStop.html`, a single self-contained page for hosting as a static preview (see below) |
| `npm run build:web` | Builds `dist-web/`, the same in-browser version as a static site. Vercel runs this (see below) |

### Hosted preview (optional)

`npm run build:preview` bundles the same app and the same server code (services, scoring, rules, seed) into one HTML file. The API runs inside the browser tab, on sql.js's pure-JavaScript SQLite build, and the database is saved in that browser's `localStorage`. It needs no server and no WebAssembly.

Use it to share a clickable link. The localhost build is still the reference: in the preview, /admin opens at `#admin` in the same tab, and the events CSV is copied rather than downloaded.

### Deploy on Vercel

`vercel.json` deploys the same in-browser build as a normal static site: `npm run build:web` writes `dist-web/`, and `/admin` is rewritten to the app. On Vercel each visitor gets their own database, stored in their browser.

The Express and SQLite-file version needs a long-running Node process, which Vercel's serverless functions don't provide. Run that one locally, or on a host such as Render or Fly.io.

---

## What is real, and what is stubbed

| Area | Status | Notes |
|---|---|---|
| Onboarding: no sign-up, corridor, direction, party, optional women-safety question | **Real** | Three taps. A "yes" to the safety question turns the women-safety filter on. |
| Compare the next 2–3 stops | **Real** | Computed from your position, direction and carriageway, and the scores in the database. |
| Women-safety filter (lock, lighting, attendant, separate women's washroom) | **Real** | "No match" shows the nearest alternatives, what each one is missing, and which single filter to relax. |
| Stop detail: score breakdown, toilet type, access, check counts, freshness | **Real** | |
| Go button | **Real** | Opens a Google Maps directions link (`maps/dir/?api=1&destination=lat,lng`) and records the pick. |
| Geofence arrival (150 m) and dwell (2 min) | **Real** | Enforced on the server. On a laptop, the demo driving slider stands in for GPS. |
| Five-tap check-in, plus optional "went in alone?" | **Real** | |
| Phone OTP at first check-in, anonymous session stitched to the user | **Real logic, demo code** | No SMS is sent. The code is always **2468**, and the UI says so. Verifying a number that already has an account merges the anonymous session's trips, check-ins and events into that account. |
| Score updates at once after a check-in | **Real** | |
| Give-to-get route unlock, WhatsApp "Share plan" link, "helped N travellers" counter, saved return trip | **Real** | |
| Telemetry events and /admin metrics, CSV export | **Real** | |
| Offline check-in queue | **Real** | Stored in `localStorage` with the time it was made. It syncs on reconnect and is idempotent. Use the demo tools' **Simulate offline** switch. |
| Women-safe tag pulled on a "not lockable" or "not lit" report, plus re-audit queue | **Real** | /admin can mark a re-audit as passed (tag restored) or failed (tag removed). |
| "Claim your stop" | **Stub** | A short form that records interest only. There is no owner dashboard. |
| Moderation | **Stub** | /admin lists automatically flagged check-ins. Review actions are not built. |
| Hindi / English toggle | **Not built** | Out of time. All strings are plain English. |
| Map tiles | **Not used** | The route view is a schematic strip drawn on the phone, so it works with no internet. |
| Native apps, payments, ads, bus schedules, AI photo checks | Out of scope | |

---

## The rules, exactly

All scoring and check-in rules live in pure functions in `shared/`. The server enforces them, the client mirrors them, and `tests/` covers them.

### Scoring (`shared/scoring.ts`)

- **Answers.** Each check-in records water (yes 1 / no 0), lock (works 1 / broken 0), light (bright 1 / dim 0.5 / dark 0), clean (clean 1 / okay 0.5 / dirty 0), and access (free / customers / paid).
- **Weight.** Each check-in's weight = `checker trust × 0.5 ^ (hours since check / 6)`. Checker trust is the checker's *current* trust, so a checker who loses trust loses weight on all their past reports.
- **Stop score.** The weighted mean of each attribute. The **overall** score is the mean of the four attribute scores, shown on a 0–10 scale. The access rule shown is the weighted most common answer; ties go to the more restrictive rule.
- **Confidence**, from the count and age of recent checks:
  - **High:** 3+ checks in the last 24 h, and the newest is under 6 h old.
  - **Medium:** 2+ checks in the last 24 h, or 1 check under 6 h old.
  - **Low:** anything else.
  - **No check in 24 h** means Low, plus a visible **"Not checked recently"** state.
- **Checker trust.** Trust starts at **1.0**. Each new check-in is compared with the consensus of *other* travellers' check-ins at that stop in the previous 12 h (at least 2 are needed for a consensus):
  - An attribute **agrees** when both sides are clearly good (≥ 0.7) or clearly bad (≤ 0.3), and **contradicts** when one is clearly good and the other clearly bad.
  - Mostly agreeing moves trust **+0.05**; mostly contradicting moves it **−0.10**. Trust is clamped to **[0.2, 2.0]**.
  - Safety reports (broken lock, dark washroom) never lower trust.
- **One check-in per stop per user every 6 hours.** **Owners cannot rate their own stop.**
- **Women-safe tag.** A report that a women-safe stop was **not lockable** (lock = broken) or **not lit** (light = dark) pulls the tag at once and opens a re-audit. Dim light alone doesn't pull it.

### Check-in eligibility (`shared/rules.ts`)

The rules are checked in this order: **owner**, then **duplicate within 6 h**, then **outside the 150 m geofence**, then **under 2 minutes on site**. Each block returns a plain-language message and, where it applies, the time when the traveller can try again.

An offline check-in keeps the time and position it was made at. It must sync within 24 h. Its idempotency key stops it being posted twice.

### After dark (an extra, built on the same weights)

The detail page splits checks into day and after dark (7 PM–6 AM IST). A stop is flagged **"Poor after dark"** when its after-dark score is under 5 and at least 2 points below its daytime score. For those stops only, the safety filter uses after-dark checks at night.

### Mismatch

A check-in is a **mismatch** when at least one attribute clearly contradicts the score the app was showing just before it.

---

## Telemetry and metrics (/admin)

Events are stored in the `events` table. Each has properties, the demo-clock time, and the wall-clock time.

| Event | Logged when | Key properties |
|---|---|---|
| `trip_started` | Onboarding finishes, or a saved trip starts | corridor, direction, party type, women-safety |
| `stops_compared` | The set of cards on screen changes (debounced) | stop ids, position, filter, matches, no-match |
| `stop_selected` | **Go** is tapped | stop, card rank, score, confidence, last-checked time, `fresh` (check < 24 h), time to choose |
| `stop_reached` | The traveller enters a stop's 150 m geofence | stop, whether it was the picked stop, distance |
| `checkin_submitted` | A check-in is accepted | answers, went alone, mismatch and which attributes, trust before/after, queued offline, tag pulled |
| `plan_shared` | The WhatsApp share is sent or copied | stop, channel |
| `stop_claimed` | The owner interest form is submitted | stop, role |

There are two extra events, `otp_verified` and `return_trip_saved`.

**Metric definitions:**

- **Confident stops (North Star):** `stop_selected` events with `fresh = true` that are followed by a `stop_reached` at the same stop on the same trip.
- **First-pick rate:** of trips with a pick, the share where the first stop reached after the first pick is that stop, with no switch to a different stop in between.
- **Solo-entry rate:** of check-ins that answered "went in alone?", the share that said yes.
- **Check-in rate per visit:** `checkin_submitted` ÷ `stop_reached`.
- **Mismatch rate:** check-ins flagged as mismatches ÷ all check-ins.
- **Median time to choose:** wall-clock time from the first `stops_compared` after the trip started (or after the previous pick) to `stop_selected`. The share under 60 s is shown too.

**Scope.** /admin can show **all data** (including a few days of seeded history built around the seeded check-ins) or **this demo only** (events you generate). Use **Export events CSV** to download every event.

---

## Demo tools

The dark panel beside the phone is labelled **"Demo tools, not part of the product"**. It stands in for things a laptop can't do:

- **Switch user:**
  - **Ria:** a returning navigator, verified, with a saved return trip and a "helped 20 travellers" counter.
  - **Ananya:** safety-first, mid-trip near Mandi with the filter on, never checked in.
  - **New traveller:** first open, no data.
  - **Stop owner:** to show the owner rule.
- **Simulate driving:**
  - A slider moves the phone's position along the corridor, which drives geofence arrival on a laptop.
  - **Drive to next stop** and **Drive to my pick** animate the trip.
- **Demo clock:** **Skip dwell (+2 min)**, **+6 h**, **+24 h**, and **↺ 4:30 PM**. The server holds the clock, so score decay, confidence, dwell time and the 6 h limit all follow it. Every reset starts the clock at **4:30 PM IST today**, so recordings repeat.
- **Simulate offline:** the app's API calls fail as they would with no network.
- **Open Maps / WhatsApp in a new tab:** switch this off while recording to stay on one tab.
- **Reset all data to seed** and **Open /admin**.
- **Watch the demo video:** a 4-minute recorded walkthrough of the whole prototype, with clickable chapters. The file is `public/demo/saafstop-demo.mp4`. To re-record it, keep `npm run dev` running and run `node scripts/record-demo.cjs`. That script is optional tooling and needs Playwright with Chromium and ffmpeg.

### Seeded stops worth knowing

12 stops per corridor. On Delhi → Chandigarh:

| Stop | Shows |
|---|---|
| **Paratha Point Dhaba** (km 27) | Famous and busy, **customers only**, unreliable lock |
| **Gulmohar Food Plaza** (km 33) | The hero: 9.2, **women-safe**, checked 40 min ago, **Medium** confidence until you check in (then **High**) |
| **Kisan Highway Fuels** (km 45) | **Stale data:** last checked about 3 days ago |
| **Highway Brew Café** (km 70) | Only reachable from the Delhi-bound carriageway |
| **Karnal Lakeside Food Court** (km 104) | **Good by day, poor after dark**: the attendant leaves and the lights go off |
| **Nilokheri Truckers Point** (km 128) | Poor washroom |

On Chandigarh → Manali:

| Stop | Shows |
|---|---|
| **Pine Grove Dhaba** | Stale data |
| **Lake View Dhaba** | Owned by the owner persona |
| The stretch after Mandi | No stop meets the safety filter, so you get nearest alternatives and a "relax" suggestion |

---

## How it's built

```
server/   Express API + Vite middleware (one process, one port)
  index.ts      start-up, seeds an empty DB
  app.ts        HTTP routes (thin)
  services.ts   domain logic: trips, geofence visits, picks, check-ins, OTP + stitching, telemetry, metrics
  db.ts         sql.js (SQLite compiled to WebAssembly), persisted to data/saafstop.sqlite
  schema.ts     tables
  seed.ts       deterministic seed (fixed random streams), anchored to 4:30 PM IST
  seedData.ts   corridors, stops and their quality profiles
shared/   pure TypeScript used by server, client and tests
  scoring.ts    weights, scores, confidence, trust, mismatch, day/night split
  rules.ts      geofence, dwell, cooldown, owner, women-safe pull
  compare.ts    next stops ahead, carriageway, women-safety filter, alternatives
  geo.ts, format.ts, share.ts
src/      React client (Vite)
  screens/      onboarding, home, stops, stop detail, check-in + OTP + result sheets, route, you
  demo/         phone frame + demo tools panel
  admin/        /admin page
  lib/          store and actions, API client (offline simulation), demo clock mirror
tests/    node:test suites (run through tsx)
scripts/  reset.ts (npm run seed), inspect.ts (prints every seeded stop's score and confidence: npx tsx scripts/inspect.ts),
          build-preview.mjs (npm run build:preview), record-demo.cjs (re-records the demo video)
public/demo/  the recorded demo video and its poster frame
```

### Decisions and trade-offs

- **sql.js instead of a native SQLite driver.** It installs on any OS without a compiler. The database lives in memory and is written to disk about 250 ms after each change. That's fine for one presenter. A real deployment would use Postgres.
- **Node's built-in test runner, not Vitest.** Vitest 4 crashes npm 10's installer through an optional peer dependency, and Vitest 3 carries open security advisories. `node:test` needs no extra dependency.
- **The server owns the clock and the rules.** The client mirrors the rules only for instant feedback.
- **Position is reported by the phone.** On a laptop, the slider is that phone. The server opens and closes geofence visits from these reports. Offline check-ins carry the position and arrival time saved on the phone. In production that evidence would need device attestation; here it is trusted.

---

## Known limitations

- There is no real authentication beyond the demo OTP. The user id lives in `localStorage`.
- One process, one presenter: there are no websockets, so the app and /admin poll every few seconds.
- The "helped N travellers" counter only grows when other users compare or pick your stop. In a solo demo, show it with Ria (seeded with 20).
- Road distances come from straight lines between waypoints with real-ish km markers, so the route is schematic and not survey-accurate.
