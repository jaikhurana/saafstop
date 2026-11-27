# SaafStop: 4½-minute demo click path

This covers the whole journey: onboarding → compare → decide → arrive → check in → score change → unlock → share → return hooks → /admin.

> **Prefer to watch first?** Click **Watch the demo video** at the top of the demo tools. It's a 4-minute recorded run of this exact path plus every optional beat, with chapters.

## Before you hit record (30 seconds)

1. Run `npm run dev` and open **http://localhost:3000** in a desktop browser window that's at least 1280 × 800. The phone sits in the centre, with the dark **Demo tools** panel beside it.
2. In Demo tools:
   - Click **Reset all data to seed**, then click it again to confirm. The app opens as a **New traveller** at **4:30 PM** on the demo clock.
   - Optional: switch **off** "Open Maps / WhatsApp in a new tab", so Go and Share don't pull you onto another tab. Leave it on if you want to show the real links opening.
3. Open **http://localhost:3000/admin** in a second tab, ready for the end.

Say once: *"The dark panel is demo tooling. It stands in for GPS, time and network on a laptop. Everything inside the phone is the product, running against a real local database."*

---

## 0:00 – 0:35 · Onboarding: no sign-up wall

| Click | Say |
|---|---|
| **Delhi → Chandigarh** | "No account, no sign-up. Pick the corridor and direction…" |
| **Group of friends** | "…who's in the car…" |
| **Yes, show safety details** | "…and one optional question. Ananya travels with women who want safety details, so the women-safety filter starts on. Three taps." |

## 0:35 – 1:20 · Compare the next stops

On the **Stops** tab, point at:

- **Women-safety filter** chips: lock works, well lit, women's washroom (attendant is optional).
- **Safe stops ahead → Gulmohar Food Plaza, 9.2.** It shows its distance and ETA, **Medium confidence · checked 40 min ago**, *Free for all*, and the **Women-safe** tag.
- **Other stops nearby** say what each one is missing:
  - *Paratha Point Dhaba:* customers only, lock unreliable.
  - *Kisan Highway Fuels:* **Not checked recently, 3 days ago**.
- Toggle the filter **off**. "Without it, it's simply the next three stops ahead on my side of the highway." Toggle it back **on**.

> "Ria, in the front seat, compares three stops once instead of pulling in and asking at each one."

## 1:20 – 1:50 · Decide

1. Tap the **Gulmohar Food Plaza** card. "The breakdown: water, lock, light and clean, plus toilet type, the access rule, *2 checks in the last 24 h*, and *checked 40 min ago*. Never 'live', always 'last checked'."
2. Tap **Go**. It opens Google Maps directions and records the pick.
3. On the **Heading to** card, tap **Share plan**, then **Send on WhatsApp**. "A WhatsApp message with the stop, its score, its freshness and a Maps link, for the car behind or the family group."

## 1:50 – 2:20 · Arrive

1. Demo tools → **Drive to my pick**. The car drives about 33 km; you'll see the toast "You've arrived at Gulmohar Food Plaza".
2. Point at the arrival card: **"Check-in opens in 1:5x"**, with a ring counting down. "The check-in only unlocks inside 150 metres, and after two minutes on site, so every report comes from someone who actually went in."
3. Optional, to show the error case: tap the stop name. The detail page's check-in button is disabled with the reason, then tap back.
4. Demo tools → **Skip dwell (+2 min)**. The card turns into **Rate the washroom · 5 taps**.

## 2:20 – 3:05 · Check in, verify once, see the score move

1. Tap **Rate the washroom · 5 taps**, then answer: **Running · Works · Bright · Clean · Free**. Optionally answer *Went in alone?* **Yes**. Tap **Post check-in**.
2. The OTP sheet appears: "We ask for a phone number only now, at the first check-in. No sign-up wall."
   - Type **98765 43210**, then **Send code**.
   - Type **1111**, then **Verify**. You get "That code didn't match. 4 tries left." *(the wrong-OTP case)*
   - Type **2468**, the demo code shown on screen.
3. The result sheet shows **9.2 → 9.5** counting up, and **Medium → High confidence · Checked just now**. "My check-in counts most because it's freshest. The anonymous session is now stitched to my phone number."

## 3:05 – 3:25 · Unlock and save the return trip

1. Tap **You unlocked the whole route**. The **Route** tab shows the schematic strip of all 12 stops, drawn on the phone, with no map tiles needed. "Give one, get the whole route." Gulmohar now reads *checked just now*.
2. Go to **Stops**, scroll down, and tap **Save** on *Coming back the same way?*. "The return trip lands on the home screen."

## 3:25 – 3:50 · Time: scores age and confidence drops

1. Demo tools → **+6 h**. It's 10:30 PM.
   - Tap **Gulmohar Food Plaza** in the *You're at* card: **Medium confidence · Checked 6 h ago**. Go back.
   - The safe list changes after dark. **Karnal Lakeside Food Court** is great by day but **poor after dark** (the safety filter now uses night-time checks), so nothing in the next 100 km qualifies. The app offers the **nearest alternatives** instead of an empty screen.
2. Demo tools → **+24 h**. Everything reads **Not checked recently**. "Stale data says so loudly; it never pretends."
3. Click **↺ 4:30 PM**.

## 3:50 – 4:05 · Return hooks for a returning user

Demo tools → switch user to **Ria**. "Ria's home screen: her saved *Sunday return* trip is one tap away, and **her check-ins helped 20 travellers**. That's why people come back and check in again."

> Switching to **New traveller** in the demo tools always starts a brand-new user, so do this beat after the clock beat.

## 4:05 – 4:45 · /admin metrics

Switch to the **/admin** tab.

1. **North Star: confident stops.** "Stops picked *and* reached, with a check under 24 h old when picked."
2. The other tiles:
   - first-pick rate
   - median time to choose (target: under a minute)
   - check-in rate per visit
   - solo-entry rate
   - mismatch rate
3. Click **This demo only**. The **live event log** shows exactly what we just did: `trip_started → stops_compared → stop_selected → plan_shared → stop_reached → otp_verified → checkin_submitted`. Each row carries its properties.
4. Click **Export events CSV**.

## 4:45 – 5:00 · Close

"Everything you saw ran against a real local database with tested scoring rules. Owner claims and moderation are honest stubs, labelled as such."

---

## Optional beats (for Q&A or a longer cut)

| Beat | Clicks |
|---|---|
| **No stop matches the safety filter** | Switch user to **Ananya**. Mid-trip after Mandi, she sees *"No stop in the next 100 km meets all your safety checks"*, the **nearest alternatives** with what each one misses, and a one-tap *Show stops without "Women's washroom"*. |
| **Offline check-in** | Drive to the next stop, **Skip dwell**, switch on **Simulate offline**, check in, and you get *"Saved on your phone"*. Switch it off: *"Back online: your check-in … is posted"*, and the result sheet shows the score change. |
| **Women-safe tag pulled at once** | As a new traveller at Gulmohar, check in with the **Door lock: Broken / none**. The tag is removed at once, a re-audit banner appears on the stop, and /admin → **Re-audit queue** gets an entry. Click **Passed · restore tag** there. |
| **Duplicate check-in** | After checking in, the arrival card reads *"You checked in here just now… next one after 10:32 PM"*. **+6 h** lets you check in again. |
| **Owners can't rate their own stop** | Switch user to **Stop owner**, then **Drive to next stop** (Lake View Dhaba) and **Skip dwell**. The card reads *"Owners can't rate their own stop."* |
| **Claim your stop (stub)** | On any stop detail, tap **Own this stop? Claim it**. The form records interest only, and the claim appears on /admin. |
| **Outside the geofence** | Open any stop that's still ahead. *"Check-in opens within 150 m of the stop. You're 33 km away."* |
