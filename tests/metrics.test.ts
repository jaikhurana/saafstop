// Metric definitions on /admin, computed from the events table.
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { DB } from '../server/db';
import { Services } from '../server/services';
import { HOUR_MS } from '../shared/scoring';

let svc: Services;
before(async () => {
  svc = new Services(await DB.open(null));
  svc.reset();
});

function traveller() {
  const { userId } = svc.createAnonUser();
  const trip = svc.startTrip(userId, { corridorId: 'nh44', direction: 'up', partyType: 'solo', womenSafety: false });
  return { userId, tripId: trip.id };
}

describe('metrics from events', () => {
  it('seeded history has every core event and sensible rates', () => {
    const m = svc.metrics('all');
    for (const n of ['trip_started', 'stops_compared', 'stop_selected', 'stop_reached', 'checkin_submitted', 'plan_shared', 'stop_claimed']) {
      assert.ok(m.counts[n] > 0, `seed has ${n}`);
    }
    assert.ok(m.northStar.confidentStops > 0);
    assert.ok(m.mismatchRate.value! > 0 && m.mismatchRate.value! < 0.3);
  });

  it('counts a confident stop and a first pick when the picked stop is reached', () => {
    const { userId, tripId } = traveller();
    svc.logCompare(userId, tripId, { stopIds: ['d01', 'd02', 'd03'], positionKm: 0, filter: { enabled: false, lock: true, light: true, attendant: false, womensWashroom: true }, matches: 3, noMatch: false });
    svc.pick(userId, { tripId, stopId: 'd02', rank: 2 });
    svc.reportPosition(userId, tripId, 33);
    const m = svc.metrics('live');
    assert.equal(m.northStar.confidentStops, 1);
    assert.equal(m.firstPickRate.value, 1);
  });

  it('a switch to a different stop before arriving is not a first pick', () => {
    const { userId, tripId } = traveller();
    svc.pick(userId, { tripId, stopId: 'd01', rank: 1 });
    svc.pick(userId, { tripId, stopId: 'd02', rank: 2 });
    svc.reportPosition(userId, tripId, 33);
    const m = svc.metrics('live');
    assert.equal(m.firstPickRate.n, 2);
    assert.equal(m.firstPickRate.value, 0.5);
    assert.equal(m.northStar.confidentStops, 2, 'the d02 pick was still reached with fresh data');
  });

  it('a pick of a stop with no check-in in 24 h is not a confident stop', () => {
    const { userId, tripId } = traveller();
    svc.pick(userId, { tripId, stopId: 'd03', rank: 3 }); // stale stop, last checked ~3 days ago
    svc.reportPosition(userId, tripId, 45);
    const m = svc.metrics('live');
    assert.equal(m.northStar.confidentStops, 2);
    assert.equal(m.freshAtPick.n, 4);
  });

  it('the funnel only counts trips that started in scope, so no step exceeds 100%', () => {
    // Ananya's seeded trip started before the demo; her events now must not inflate the live funnel.
    svc.logCompare('u_ananya', 'trip_ananya', { stopIds: ['m09'], positionKm: 178, filter: { enabled: true, lock: true, light: true, attendant: false, womensWashroom: true }, matches: 0, noMatch: true });
    svc.reportPosition('u_ananya', 'trip_ananya', 192);
    for (const scope of ['live', 'all'] as const) {
      const f = svc.metrics(scope).funnel;
      for (const step of f) assert.ok(step.trips <= f[0].trips, `${scope}: ${step.step} ${step.trips} <= ${f[0].trips}`);
    }
  });

  it('scores age with the demo clock', () => {
    const now = svc.now();
    const fresh = svc.stop('d02', now).score;
    const later = svc.stop('d02', now + 24 * HOUR_MS).score;
    assert.equal(later.stale, true);
    assert.equal(later.confidence, 'low');
    assert.notEqual(fresh.confidence, 'low');
  });
});
