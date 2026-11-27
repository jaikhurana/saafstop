// Records the demo video shown by "Watch the demo video" in the demo tools.
// Optional tooling: needs Playwright (with Chromium) and ffmpeg (libx264) installed.
//   1. npm run dev            (in another terminal)
//   2. node scripts/record-demo.cjs
// Writes public/demo/saafstop-demo.mp4, public/demo/saafstop-demo.jpg and src/demo/videoChapters.ts.
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const BASE = process.env.BASE || 'http://localhost:3000';
const ROOT = path.resolve(__dirname, '..');
const W = 1280;
const H = 900;

const OVERLAY = () => {
  const install = () => {
    if (document.getElementById('demo-cursor')) return;
    const style = document.createElement('style');
    style.textContent = `
      #demo-cursor{position:fixed;left:640px;top:450px;width:26px;height:26px;margin:-13px 0 0 -13px;border-radius:50%;
        background:rgba(240,180,90,.35);border:3px solid #f0b45a;box-shadow:0 0 0 2px rgba(11,15,30,.35);z-index:2147483647;
        pointer-events:none;transition:left .55s cubic-bezier(.2,.7,.2,1),top .55s cubic-bezier(.2,.7,.2,1),transform .12s ease}
      #demo-cursor.press{transform:scale(.68);background:rgba(240,180,90,.8)}
      #demo-caption{position:fixed;z-index:2147483646;pointer-events:none;background:#fff;color:#111834;border-radius:14px;
        padding:11px 16px 12px;box-shadow:0 14px 34px -12px rgba(16,24,64,.45);border-left:6px solid #1E8C89;
        font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;transition:opacity .2s ease}
      #demo-caption .k{font-size:11.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#1E8C89}
      #demo-caption .t{font-size:20px;font-weight:800;margin-top:1px;letter-spacing:-.01em}
      #demo-caption .s{font-size:14px;color:#4b5373;margin-top:3px;line-height:1.38}
      .dp-video,.fab-row{display:none!important}`;
    document.head.appendChild(style);
    const cur = document.createElement('div');
    cur.id = 'demo-cursor';
    document.body.appendChild(cur);
    const cap = document.createElement('div');
    cap.id = 'demo-caption';
    cap.style.opacity = '0';
    document.body.appendChild(cap);
    const place = () => {
      const panel = document.querySelector('.panel-wrap');
      const r = panel && panel.getBoundingClientRect();
      if (r && r.width > 0) {
        cap.style.left = `${r.left}px`;
        cap.style.width = `${r.width}px`;
        cap.style.right = 'auto';
        const h = cap.offsetHeight;
        if (r.top - 14 >= h || r.top >= innerHeight - r.bottom) {
          cap.style.top = '14px';
          cap.style.bottom = 'auto';
        } else {
          cap.style.top = 'auto';
          cap.style.bottom = '14px';
        }
      } else {
        cap.style.left = 'auto';
        cap.style.right = '24px';
        cap.style.top = 'auto';
        cap.style.bottom = '24px';
        cap.style.width = '560px';
      }
    };
    setInterval(place, 300);
    window.__demo = {
      move(x, y) {
        cur.style.left = `${x}px`;
        cur.style.top = `${y}px`;
      },
      press() {
        cur.classList.add('press');
        setTimeout(() => cur.classList.remove('press'), 180);
      },
      caption(k, t, s) {
        cap.innerHTML = `<div class="k"></div><div class="t"></div><div class="s"></div>`;
        cap.querySelector('.k').textContent = k;
        cap.querySelector('.t').textContent = t;
        cap.querySelector('.s').textContent = s;
        cap.style.opacity = '1';
        place();
      },
    };
    if (window.__pendingCaption) window.__demo.caption(...window.__pendingCaption);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', install);
  else install();
};

(async () => {
  await fetch(`${BASE}/api/demo/reset`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  const videoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'saafstop-video-'));
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, recordVideo: { dir: videoDir, size: { width: W, height: H } } });
  await context.addInitScript(OVERLAY);
  const page = await context.newPage();
  context.on('page', (p) => p !== page && p.close().catch(() => {})); // Maps / WhatsApp tabs
  const t0 = Date.now();
  const chapters = [];
  let lastCaption = null;
  const wait = (ms) => page.waitForTimeout(ms);

  const TOTAL = 20;
  let stepNo = 0;
  async function caption(title, sub, { chapter = true } = {}) {
    if (chapter) {
      stepNo++;
      chapters.push({ t: Math.max(0, (Date.now() - t0) / 1000 - 0.2), title });
    }
    lastCaption = [`${stepNo} / ${TOTAL}`, title, sub];
    await page.evaluate((c) => {
      window.__pendingCaption = c;
      window.__demo && window.__demo.caption(...c);
    }, lastCaption);
  }
  async function point(loc) {
    await loc.scrollIntoViewIfNeeded();
    const b = await loc.boundingBox();
    if (!b) return;
    await page.evaluate(([x, y]) => window.__demo.move(x, y), [b.x + b.width / 2, b.y + b.height / 2]);
    await wait(600);
  }
  async function tap(target, after = 700) {
    const loc = typeof target === 'string' ? page.locator(target).first() : target;
    await loc.waitFor({ state: 'visible', timeout: 10000 });
    await point(loc);
    await page.evaluate(() => window.__demo.press());
    await loc.click();
    await wait(after);
  }
  async function type(selector, text) {
    const loc = page.locator(selector).first();
    await tap(loc, 200);
    await loc.pressSequentially(text, { delay: 95 });
    await wait(350);
  }
  async function scroll(selector, dy, after = 900) {
    await page.evaluate(([s, y]) => document.querySelector(s)?.scrollBy({ top: y, behavior: 'smooth' }), [selector, dy]);
    await wait(after);
  }
  async function answer(pairs) {
    for (const [q, a] of pairs) await tap(page.locator(`[aria-label="${q}"]`).getByText(a, { exact: true }), 250);
  }

  await page.goto(`${BASE}/`);
  await page.waitForSelector('.onb');
  await wait(400);

  // 1 Intro
  await caption('Know before you go', 'A stop guide for unfamiliar Indian highways: washroom water, lock, light, cleanliness and access rules, with when each was last checked.');
  await wait(5000);

  // 2 Onboarding
  await caption('Onboarding, no sign-up', 'Pick the route, who is travelling and one optional question. Travelling with women who want safety details turns the safety filter on.');
  await wait(1200);
  await tap('text=Delhi → Chandigarh', 900);
  await tap('text=Group of friends', 900);
  await wait(800);
  await tap('text=Yes, show safety details', 1400);

  // 3 Compare
  await caption('Compare the next stops', 'Each card: score, distance, last-checked time, confidence, access rule and safety tags. Stops that miss a safety check say what is missing.');
  await wait(2500);
  await point(page.locator('.stop-card').first());
  await wait(1500);
  await scroll('#app-scroll', 330, 1800);
  await scroll('#app-scroll', 360, 2200);
  await scroll('#app-scroll', -800, 1000);
  await tap('.filter-toggle', 1800);
  await caption('Compare the next stops', 'Filter off: simply the next three stops on your side of the highway, including the stale fuel pump ("Not checked recently").', { chapter: false });
  await wait(2600);
  await tap('.filter-toggle', 1200);

  // 4 Decide
  await caption('Decide on one stop', 'Score breakdown (water, lock, light, clean), toilet type, access, checks in the last 24 h, and "checked 40 min ago". Never "live".');
  await tap('.stop-card >> nth=0', 1600);
  await scroll('.page-scroll', 330, 2400);
  await scroll('.page-scroll', 380, 2400);
  await scroll('.page-scroll', 500, 1800);
  await scroll('.page-scroll', -1400, 800);

  // 5 Go + share
  await caption('Go, and share the plan', 'Go opens Google Maps directions and records the pick. Share plan builds a WhatsApp message with the stop, its score and a Maps link.');
  await tap('.btn-go', 1800);
  await tap('.heading-card >> text=Share plan', 1600);
  await wait(1800);
  await tap('text=Send on WhatsApp', 1500);

  // 6 Arrive
  await caption('Arrive: 150 m and 2 minutes', 'The demo tools stand in for GPS and time. Check-in opens only inside 150 m of the stop and after 2 minutes on site.');
  await tap('text=Drive to my pick', 3200);
  await wait(2200);
  await tap('.arrive-name', 1200);
  await scroll('.page-scroll', 2000, 2600);
  await tap('.page-bar .icon-btn', 900);
  await tap('text=Skip dwell (+2 min)', 1600);

  // 7 Check in + OTP
  await caption('Check in with five taps', 'Water, lock, light, clean, access, plus an optional "went in alone?". The phone number is asked only now, at the first check-in.');
  await tap('text=Rate the washroom · 5 taps', 900);
  await answer([['Water', 'Running'], ['Door lock', 'Works'], ['Lighting', 'Bright'], ['Cleanliness', 'Clean'], ['Who can use it', 'Free']]);
  await tap(page.locator('[aria-label="Went in alone"]').getByText('Yes', { exact: true }), 700);
  await tap('text=Post check-in', 1200);
  await type('.phone-input input', '98765 43210');
  await tap('text=Send code', 900);
  await type('.otp-input', '1111');
  await tap('text=Verify and post check-in', 1500);
  await caption('Check in with five taps', 'A wrong code gets a clear error and the number of tries left. The demo code is 2468; no SMS is sent.', { chapter: false });
  await wait(2200);
  await page.locator('.otp-input').fill('');
  await type('.otp-input', '2468');
  await tap('text=Verify and post check-in', 600);

  // 8 Score change
  await caption('The score updates at once', 'My fresh check-in counts most: 9.2 → 9.5, Medium → High confidence, "checked just now". The anonymous session is now tied to my phone.');
  await wait(5200);

  // 9 Route unlock
  await caption('Give one, get the whole route', 'The first check-in unlocks every stop on the corridor. The strip is drawn on the phone, so it works with no map tiles or internet.');
  await tap('text=You unlocked the whole route', 1500);
  await scroll('#app-scroll', 450, 1800);
  await scroll('#app-scroll', 500, 1600);
  await scroll('#app-scroll', -950, 600);

  // 10 Return trip
  await caption('Save the return trip', 'One tap puts Chandigarh → Delhi on the home screen for the drive back.');
  await tap('.tab >> text=Stops', 900);
  await tap('.return-prompt button', 2200);

  // 11 Offline
  await caption('Offline at a stale stop', 'The next stop has not been checked in 3 days. With no network, the check-in is saved on the phone and syncs on reconnect.');
  await tap('text=Leave stop', 600);
  await tap('text=Drive to next stop ▶', 3400);
  await tap('text=Skip dwell (+2 min)', 1200);
  await tap('text=Simulate offline', 1400);
  await scroll('#app-scroll', -2000, 500);
  await tap('text=Rate the washroom · 5 taps', 800);
  await answer([['Water', 'No water'], ['Door lock', 'Works'], ['Lighting', 'Dim'], ['Cleanliness', 'Dirty'], ['Who can use it', 'Free']]);
  await tap('text=Save check-in (offline)', 2600);
  await tap('text=Got it', 2000);
  await tap('text=Simulate offline', 3800);
  await tap('.sheet >> text=Done', 800);

  // 12 Re-audit
  await caption('Women-safe tag pulled at once', 'At a women-safe stop, a "lock broken" report removes the tag immediately and sends the stop to a re-audit queue.');
  await tap('text=Leave stop', 500);
  await tap('text=Drive to next stop ▶', 2900);
  await tap('text=Drive to next stop ▶', 2900);
  await tap('text=Drive to next stop ▶', 3200);
  await tap('text=Skip dwell (+2 min)', 1200);
  await tap('text=Rate the washroom · 5 taps', 800);
  await answer([['Water', 'Running'], ['Door lock', 'Broken / none'], ['Lighting', 'Bright'], ['Cleanliness', 'Okay'], ['Who can use it', 'Free']]);
  await tap('text=Post check-in', 4200);
  await tap('.sheet >> text=Done', 900);
  await tap('.arrive-name', 3200);
  await tap('.page-bar .icon-btn', 600);

  // 13 Time
  await caption('Time: scores age', 'Demo clock +6 h: it is night, confidence drops and this stop shows its poor after-dark record. +24 h: everything reads "Not checked recently".');
  await tap('.dp-btn >> text=+6 h', 1600);
  await tap('.arrive-name', 1000);
  await scroll('.page-scroll', 260, 2600);
  await tap('.page-bar .icon-btn', 600);
  await tap('.dp-btn >> text=+24 h', 1200);
  await scroll('#app-scroll', 560, 2600);
  await tap('text=↺ 4:30 PM', 1000);

  // 14 Ria
  await caption('Why people come back', 'Ria, a returning navigator: her saved return trip is one tap away, and her check-ins helped 20 travellers.');
  await tap('.dp-persona >> text=Ria', 3600);
  await point(page.locator('.helped-card'));
  await wait(1600);

  // 15 Ananya
  await caption('No stop meets the safety checks', 'Ananya, mid-trip after Mandi: the nearest alternatives say what each one is missing, and one tap relaxes a single check.');
  await tap('.dp-persona >> text=Ananya', 2600);
  await scroll('#app-scroll', 260, 2000);
  await tap(page.getByText('Show stops without', { exact: false }), 2600);
  await scroll('#app-scroll', -600, 500);

  // 16 Owner
  await caption('Owners cannot rate their own stop', 'The owner of Lake View Dhaba arrives at their own stop: the check-in stays locked.');
  await tap('.dp-persona >> text=Stop owner', 1500);
  await tap('text=Drive to next stop ▶', 3200);
  await tap('text=Skip dwell (+2 min)', 1200);
  await point(page.locator('.arrive-card'));
  await wait(1800);

  // 17 Claim (stub)
  await caption('Claim your stop (stub)', 'A short owner form that records interest only. There is no owner dashboard in this prototype.');
  await tap('.arrive-name', 800);
  await scroll('.page-scroll', 2400, 1200);
  await tap('text=Own this stop? Claim it', 900);
  await type('.sheet .field >> nth=0 >> input', 'Vikram Thakur');
  await type('.sheet .field >> nth=1 >> input', '98765 01234');
  await tap('text=Register interest', 2000);
  await tap('.sheet >> text=Close', 500);
  await tap('.page-bar .icon-btn', 400);

  // 18 Admin metrics
  await page.goto(`${BASE}/admin`);
  await page.waitForSelector('.adm-hero-value');
  await caption('/admin: the metrics', 'Logged events in the local database drive the North Star (confident stops), first-pick rate, time to choose, check-in rate, solo entry and mismatch.');
  await wait(1200);
  await point(page.locator('.adm-hero'));
  await wait(2400);
  await point(page.locator('.adm-tile').nth(1));
  await wait(1600);
  await page.evaluate(() => window.scrollTo({ top: 420, behavior: 'smooth' }));
  await wait(2600);

  // 19 Live log
  await caption('Every event from this run', '"This demo only" shows the events just generated, with their properties. Below: the re-audit queue and the flagged check-ins list.');
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  await wait(800);
  await tap('text=This demo only', 2400);
  await page.evaluate(() => window.scrollTo({ top: 760, behavior: 'smooth' }));
  await wait(4200);
  await page.evaluate(() => window.scrollTo({ top: 1500, behavior: 'smooth' }));
  await wait(1600);
  await tap(page.getByText('Passed · restore tag').first(), 2200);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  await wait(900);
  await point(page.locator('text=Export events CSV'));
  await wait(1200);

  // 20 Outro
  await caption('All real, honestly labelled', 'Everything ran against a real local SQLite database with tested scoring and check-in rules. Stubs: owner claims and moderation actions.');
  await wait(5000);

  const video = page.video();
  await context.close();
  await browser.close();
  const raw = await video.path();

  const outDir = path.join(ROOT, 'public', 'demo');
  fs.mkdirSync(outDir, { recursive: true });
  const mp4 = path.join(outDir, 'saafstop-demo.mp4');
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', raw, '-c:v', 'libx264', '-preset', 'slow', '-crf', '25', '-pix_fmt', 'yuv420p', '-r', '30', '-movflags', '+faststart', mp4]);
  const posterAt = (chapters[2]?.t ?? 10) + 3;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(posterAt), '-i', mp4, '-frames:v', '1', '-q:v', '4', path.join(outDir, 'saafstop-demo.jpg')]);
  const duration = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', mp4]).toString().trim());
  const ts = `// Generated by scripts/record-demo.cjs - chapter start times (seconds) in public/demo/saafstop-demo.mp4
export const VIDEO_DURATION_S = ${Math.round(duration)};
export const VIDEO_CHAPTERS: { t: number; title: string }[] = ${JSON.stringify(chapters.map((c) => ({ t: Math.round(c.t * 10) / 10, title: c.title })), null, 2)};
`;
  fs.writeFileSync(path.join(ROOT, 'src', 'demo', 'videoChapters.ts'), ts);
  fs.rmSync(videoDir, { recursive: true, force: true });
  console.log(`Wrote public/demo/saafstop-demo.mp4 (${(fs.statSync(mp4).size / 1e6).toFixed(1)} MB, ${Math.round(duration)} s, ${chapters.length} chapters)`);
})().catch((e) => {
  console.error('Recording failed:', e);
  process.exit(1);
});
