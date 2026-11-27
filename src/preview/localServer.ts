// The hosted preview's "server": the same Services class the Express API uses,
// running in the browser tab, with a route table that mirrors server/app.ts.
import { ApiError, Services } from '../../server/services';
import { DEMO_OTP, PERSONAS } from '../../server/seedData';
import { HOUR_MS, MINUTE_MS } from '../../shared/scoring';
import { DB } from './browserDb';

let svc: Services;

export async function startLocalServer() {
  const db = await DB.open(null);
  // The preview build resolves server/db.ts to browserDb.ts, so Services runs on this DB.
  svc = new Services(db as never);
  if (!svc.isSeeded()) svc.reset();
}

type Q = URLSearchParams;
type Handler = (p: string[], body: any, q: Q, uid: string) => unknown;

const routes: [string, RegExp, Handler][] = [
  ['GET', /^\/api\/health$/, () => ({ ok: true, now: svc.now() })],
  ['GET', /^\/api\/corridors$/, () => ({ now: svc.now(), corridors: svc.corridors() })],
  ['GET', /^\/api\/corridors\/([^/]+)\/stops$/, (p) => ({ now: svc.now(), stops: svc.stopsFor(p[0]) })],
  ['GET', /^\/api\/stops\/([^/]+)$/, (p) => ({ now: svc.now(), stop: svc.stop(p[0]), ...svc.stopStats(p[0]) })],
  ['POST', /^\/api\/users\/anon$/, () => svc.createAnonUser()],
  ['GET', /^\/api\/me$/, (_p, _b, _q, uid) => svc.me(uid)],
  ['POST', /^\/api\/otp\/send$/, (_p, b, _q, uid) => svc.sendOtp(uid, b?.phone)],
  ['POST', /^\/api\/otp\/verify$/, (_p, b, _q, uid) => svc.verifyOtp(uid, b?.requestId, b?.code)],
  ['POST', /^\/api\/trips$/, (_p, b, _q, uid) => svc.startTrip(uid, b ?? {})],
  ['PATCH', /^\/api\/trips\/([^/]+)$/, (p, b, _q, uid) => svc.updateTrip(uid, p[0], b ?? {})],
  ['POST', /^\/api\/trips\/([^/]+)\/position$/, (p, b, _q, uid) => svc.reportPosition(uid, p[0], b?.km)],
  ['POST', /^\/api\/trips\/([^/]+)\/compared$/, (p, b, _q, uid) => svc.logCompare(uid, p[0], b ?? {})],
  ['POST', /^\/api\/trips\/([^/]+)\/end$/, (p, _b, _q, uid) => svc.endTrip(uid, p[0])],
  ['POST', /^\/api\/picks$/, (_p, b, _q, uid) => svc.pick(uid, b ?? {})],
  ['POST', /^\/api\/checkins$/, (_p, b, _q, uid) => svc.submitCheckin(uid, b ?? {})],
  ['POST', /^\/api\/share$/, (_p, b, _q, uid) => svc.logShare(uid, b ?? {})],
  ['POST', /^\/api\/claims$/, (_p, b, _q, uid) => svc.claim(uid || null, b ?? {})],
  ['POST', /^\/api\/saved-trips$/, (_p, b, _q, uid) => svc.saveTrip(uid, b ?? {})],
  ['DELETE', /^\/api\/saved-trips\/([^/]+)$/, (p, _b, _q, uid) => svc.deleteSavedTrip(uid, p[0])],
  [
    'GET',
    /^\/api\/demo\/state$/,
    () => {
      const start = svc.db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'demo_start'");
      return {
        now: svc.now(),
        offsetMs: svc.clock.getOffset(),
        demoStart: start ? Number(start.value) : null,
        demoOtp: DEMO_OTP,
        personas: [
          { key: 'ria', id: PERSONAS.ria.id, label: 'Ria', blurb: 'Navigator · returning user' },
          { key: 'ananya', id: PERSONAS.ananya.id, label: 'Ananya', blurb: 'Safety-first · never checked in' },
          { key: 'new', id: null, label: 'New traveller', blurb: 'First open, no account' },
          { key: 'owner', id: PERSONAS.owner.id, label: 'Stop owner', blurb: 'Owns Lake View Dhaba' },
        ],
      };
    },
  ],
  [
    'POST',
    /^\/api\/demo\/clock$/,
    (_p, b) => {
      const allowed: Record<string, number> = { dwell: 2 * MINUTE_MS + 1000, '6h': 6 * HOUR_MS, '24h': 24 * HOUR_MS };
      const step = String(b?.step ?? '');
      if (step === 'reset') {
        const start = svc.db.get<{ value: string }>("SELECT value FROM settings WHERE key = 'demo_start'");
        if (start) svc.clock.setNow(Number(start.value));
      } else if (allowed[step]) {
        svc.clock.advance(allowed[step]);
      } else {
        throw new ApiError(400, 'BAD_STEP', 'Unknown clock step.');
      }
      return { now: svc.now(), offsetMs: svc.clock.getOffset() };
    },
  ],
  ['POST', /^\/api\/demo\/reset$/, () => ({ ok: true, now: svc.reset().anchor })],
  ['GET', /^\/api\/admin\/metrics$/, (_p, _b, q) => svc.metrics(q.get('scope') === 'live' ? 'live' : 'all')],
  [
    'GET',
    /^\/api\/admin\/events$/,
    (_p, _b, q) => ({
      now: svc.now(),
      events: svc.events({ after: Number(q.get('after') ?? 0), limit: Number(q.get('limit') ?? 80), scope: q.get('scope') ?? 'all' }),
    }),
  ],
  ['GET', /^\/api\/admin\/events\.csv$/, () => svc.eventsCsv()],
  ['GET', /^\/api\/admin\/moderation$/, () => ({ now: svc.now(), ...svc.moderation() })],
  ['POST', /^\/api\/admin\/reaudits\/([^/]+)\/resolve$/, (p, b) => svc.resolveReaudit(p[0], b?.outcome === 'failed' ? 'failed' : 'passed')],
];

export function handle(method: string, path: string, body: unknown, userId: string | null): { status: number; body: unknown; now: number } {
  const url = new URL(path, 'http://preview.local');
  for (const [m, re, fn] of routes) {
    if (m !== method) continue;
    const match = url.pathname.match(re);
    if (!match) continue;
    try {
      const out = fn(match.slice(1).map(decodeURIComponent), body, url.searchParams, (userId ?? '').trim());
      // Round-trip through JSON so the client sees exactly what the HTTP API would send.
      return { status: 200, body: out === undefined ? { ok: true } : JSON.parse(JSON.stringify(out)), now: svc.now() };
    } catch (e) {
      if (e instanceof ApiError) {
        return { status: e.status, body: { error: { code: e.code, message: e.message, ...e.extra } }, now: svc.now() };
      }
      console.error(e);
      return { status: 500, body: { error: { code: 'SERVER_ERROR', message: 'Something went wrong.' } }, now: svc.now() };
    }
  }
  return { status: 404, body: { error: { code: 'NOT_FOUND', message: 'Unknown API route.' } }, now: svc.now() };
}
