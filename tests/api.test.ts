// End-to-end tests of the check-in loop through the real HTTP API and an
// in-memory SQLite database seeded exactly like the demo.
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../server/app';
import { DB } from '../server/db';
import { Services } from '../server/services';

let base = '';
let svc: Services;
let server: ReturnType<ReturnType<typeof createApp>['listen']>;

before(async () => {
  const db = await DB.open(null);
  svc = new Services(db);
  svc.reset();
  server = createApp(svc).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

async function call(method: string, path: string, user: string | null, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(user ? { 'x-user-id': user } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  return { status: res.status, body: json as any };
}

const good = { water: 1, lock: 1, light: 1, clean: 1, access: 'free' };

describe('core loop for a fresh traveller', () => {
  let user = '';
  let tripId = '';

  it('starts without sign-up and gets the next stops', async () => {
    user = (await call('POST', '/api/users/anon', null)).body.userId;
    assert.match(user, /^anon_/);
    const trip = await call('POST', '/api/trips', user, { corridorId: 'nh44', direction: 'up', partyType: 'friends', womenSafety: true });
    assert.equal(trip.status, 200);
    tripId = trip.body.id;
    assert.equal(trip.body.filter.enabled, true, 'women-safety answer turns the filter on');
    const stops = await call('GET', '/api/corridors/nh44/stops', user);
    assert.equal(stops.body.stops.length, 12);
  });

  it('records the comparison and the pick, with time to choose', async () => {
    await call('POST', `/api/trips/${tripId}/compared`, user, { stopIds: ['d01', 'd02', 'd03'], positionKm: 0, filter: { enabled: true }, matches: 1, noMatch: false });
    const pick = await call('POST', '/api/picks', user, { tripId, stopId: 'd02', rank: 2 });
    assert.equal(pick.status, 200);
    assert.match(pick.body.mapsUrl, /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=/);
    assert.equal(pick.body.fresh, true);
    assert.equal(typeof pick.body.timeToChooseMs, 'number');
  });

  it('asks for OTP only at the first check-in', async () => {
    const r = await call('POST', '/api/checkins', user, { tripId, stopId: 'd02', answers: good });
    assert.equal(r.status, 401);
    assert.equal(r.body.error.code, 'OTP_REQUIRED');
  });

  it('rejects a wrong OTP and accepts the demo code', async () => {
    const send = await call('POST', '/api/otp/send', user, { phone: '98765 43210' });
    assert.equal(send.status, 200);
    const wrong = await call('POST', '/api/otp/verify', user, { requestId: send.body.requestId, code: '0000' });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body.error.code, 'OTP_WRONG');
    assert.equal(wrong.body.error.attemptsLeft, 4);
    const ok = await call('POST', '/api/otp/verify', user, { requestId: send.body.requestId, code: send.body.demoCode });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.userId, user, 'new phone: the anonymous user is upgraded in place');
    assert.equal((await call('GET', '/api/me', user)).body.user.verified, true);
  });

  it('blocks check-in outside the 150 m geofence', async () => {
    const r = await call('POST', '/api/checkins', user, { tripId, stopId: 'd02', answers: good });
    assert.equal(r.status, 409);
    assert.equal(r.body.error.code, 'OUTSIDE_GEOFENCE');
    assert.ok(r.body.error.distanceM > 30_000);
  });

  it('logs stop_reached on arrival and blocks check-in under 2 minutes', async () => {
    const pos = await call('POST', `/api/trips/${tripId}/position`, user, { km: 33 });
    assert.equal(pos.body.visit.stopId, 'd02');
    assert.equal(pos.body.arrivedNow, true);
    const r = await call('POST', '/api/checkins', user, { tripId, stopId: 'd02', answers: good });
    assert.equal(r.body.error.code, 'DWELL_TOO_SHORT');
    assert.ok(r.body.error.remainingMs > 100_000 && r.body.error.remainingMs <= 120_000);
  });

  it('accepts the check-in after 2 minutes and updates the score at once', async () => {
    await call('POST', '/api/demo/clock', null, { step: 'dwell' });
    const r = await call('POST', '/api/checkins', user, { tripId, stopId: 'd02', answers: good, wentAlone: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.before.confidence, 'medium');
    assert.equal(r.body.after.confidence, 'high');
    assert.ok(r.body.after.overall > r.body.before.overall, 'a clean report lifts the score');
    assert.ok(r.body.after.lastCheckedAt > r.body.before.lastCheckedAt);
    assert.equal(r.body.firstCheckin, true);
    const me = await call('GET', '/api/me', user);
    assert.equal(me.body.stats.routeUnlocked, true, 'first check-in unlocks the whole-route view');
  });

  it('allows one check-in per stop every 6 hours', async () => {
    await call('POST', '/api/demo/clock', null, { step: 'dwell' });
    const dup = await call('POST', '/api/checkins', user, { tripId, stopId: 'd02', answers: good });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error.code, 'DUPLICATE');
    await call('POST', '/api/demo/clock', null, { step: '6h' });
    const again = await call('POST', '/api/checkins', user, { tripId, stopId: 'd02', answers: good });
    assert.equal(again.status, 200, JSON.stringify(again.body));
  });

  it('counts a confident stop (picked, reached, fresh) in the live metrics', async () => {
    const m = await call('GET', '/api/admin/metrics?scope=live', null);
    assert.equal(m.body.northStar.confidentStops, 1);
    assert.equal(m.body.firstPickRate.value, 1);
    assert.equal(m.body.soloEntryRate.value, 1);
    assert.equal(m.body.counts.checkin_submitted, 2);
  });
});

describe('safety, owners, offline and stitching', () => {
  async function verifiedTraveller(phone: string, corridorId = 'nh44', direction = 'up') {
    const user = (await call('POST', '/api/users/anon', null)).body.userId;
    const send = await call('POST', '/api/otp/send', user, { phone });
    const v = await call('POST', '/api/otp/verify', user, { requestId: send.body.requestId, code: '2468' });
    const id = v.body.userId;
    const trip = (await call('POST', '/api/trips', id, { corridorId, direction, partyType: 'solo', womenSafety: false })).body;
    return { user: id, tripId: trip.id as string };
  }

  it('pulls the women-safe tag at once on a "not lockable" report and opens a re-audit', async () => {
    const { user, tripId } = await verifiedTraveller('9000000001');
    const before = (await call('GET', '/api/stops/d05', user)).body.stop;
    assert.equal(before.womenSafeTag, true);
    const t = await call('POST', '/api/trips', user, { corridorId: 'nh44', direction: 'down', partyType: 'solo', womenSafety: true });
    await call('POST', `/api/trips/${t.body.id}/position`, user, { km: 70 });
    await call('POST', '/api/demo/clock', null, { step: 'dwell' });
    const r = await call('POST', '/api/checkins', user, { tripId: t.body.id, stopId: 'd05', answers: { ...good, lock: 0 } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.match(r.body.tagPulled, /lock not working/);
    assert.equal(r.body.stop.womenSafeTag, false);
    assert.equal(r.body.stop.reauditOpen, true);
    assert.equal(r.body.trust.outcome !== 'contradict', true, 'safety reports never lower trust');
    const mod = await call('GET', '/api/admin/moderation', null);
    assert.ok(mod.body.reaudits.some((x: any) => x.stop_id === 'd05' && !x.resolved_at));
    assert.ok(mod.body.flagged.some((x: any) => x.stop_id === 'd05'));
    void tripId;
  });

  it("does not let owners rate their own stop", async () => {
    const trip = (await call('GET', '/api/me', 'u_owner')).body.trip;
    await call('POST', `/api/trips/${trip.id}/position`, 'u_owner', { km: 118 });
    await call('POST', '/api/demo/clock', null, { step: 'dwell' });
    const r = await call('POST', '/api/checkins', 'u_owner', { tripId: trip.id, stopId: 'm05', answers: good });
    assert.equal(r.status, 403);
    assert.equal(r.body.error.code, 'OWNER');
  });

  it('accepts an offline check-in queued on the phone, once (idempotent)', async () => {
    const { user, tripId } = await verifiedTraveller('9000000002', 'chd-manali', 'up');
    const pos = await call('POST', `/api/trips/${tripId}/position`, user, { km: 74 });
    const madeAt = pos.body.visit.arrivedAt + 3 * 60_000;
    await call('POST', '/api/demo/clock', null, { step: '6h' }); // synced much later
    const payload = {
      tripId, stopId: 'm03', answers: good, queued: true, clientTs: madeAt, position: pos.body.position,
      arrivedAt: pos.body.visit.arrivedAt, idempotencyKey: 'q-test-1',
    };
    const r = await call('POST', '/api/checkins', user, payload);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.queued, true);
    const again = await call('POST', '/api/checkins', user, payload);
    assert.equal(again.status, 200);
    assert.equal(again.body.duplicateDelivery, true);
    const row = svc.db.get<{ created_at: number; queued: number }>("SELECT created_at, queued FROM checkins WHERE idem_key = 'q-test-1'");
    assert.equal(row!.created_at, madeAt, 'the check-in keeps the time it was made, not the sync time');
    assert.equal(row!.queued, 1);
  });

  it('stitches an anonymous session into an existing account on OTP', async () => {
    const anon = (await call('POST', '/api/users/anon', null)).body.userId;
    const trip = await call('POST', '/api/trips', anon, { corridorId: 'chd-manali', direction: 'up', partyType: 'family', womenSafety: false });
    const send = await call('POST', '/api/otp/send', anon, { phone: '+91 98100 00001' }); // Ria's number
    const v = await call('POST', '/api/otp/verify', anon, { requestId: send.body.requestId, code: '2468' });
    assert.equal(v.body.userId, 'u_ria');
    assert.equal(v.body.stitched, true);
    const me = await call('GET', '/api/me', anon); // the old id now resolves to Ria
    assert.equal(me.body.user.id, 'u_ria');
    assert.equal(me.body.trip.id, trip.body.id, "the anonymous trip now belongs to Ria");
  });

  it('exports events as CSV', async () => {
    const r = await call('GET', '/api/admin/events.csv', null);
    assert.equal(r.status, 200);
    const lines = (r.body as string).trim().split('\n');
    assert.match(lines[0], /^id,name,demo_time_iso/);
    assert.ok(lines.length > 100);
    for (const name of ['trip_started', 'stops_compared', 'stop_selected', 'stop_reached', 'checkin_submitted', 'plan_shared', 'stop_claimed']) {
      assert.ok(lines.some((l) => l.includes(`,${name},`)), `CSV has ${name}`);
    }
  });
});
