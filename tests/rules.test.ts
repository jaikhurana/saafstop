import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildCompare, safetyCheck } from '../shared/compare';
import { COOLDOWN_MS, DWELL_MS, GEOFENCE_M, checkEligibility, validateAnswers, womenSafePullReason } from '../shared/rules';
import { HOUR_MS, MINUTE_MS } from '../shared/scoring';
import { DEFAULT_SAFETY_FILTER, type Answers, type StopView } from '../shared/types';

const NOW = Date.UTC(2026, 10, 27, 11, 0, 0);
const base = { distanceM: 40, arrivedAt: NOW - 3 * MINUTE_MS, at: NOW, lastCheckinAt: null, isOwner: false };

describe('check-in eligibility', () => {
  it('allows a traveller inside 150 m after 2+ minutes', () => {
    assert.deepEqual(checkEligibility(base), { ok: true });
    assert.deepEqual(checkEligibility({ ...base, distanceM: GEOFENCE_M }), { ok: true });
    assert.deepEqual(checkEligibility({ ...base, arrivedAt: NOW - DWELL_MS }), { ok: true });
  });
  it('blocks outside the 150 m geofence', () => {
    const r = checkEligibility({ ...base, distanceM: 151 });
    assert.equal(r.ok, false);
    assert.equal(!r.ok && r.code, 'OUTSIDE_GEOFENCE');
  });
  it('blocks under 2 minutes on site and says how long is left', () => {
    const r = checkEligibility({ ...base, arrivedAt: NOW - 30_000 });
    assert.equal(!r.ok && r.code, 'DWELL_TOO_SHORT');
    assert.equal(!r.ok && r.remainingMs, 90_000);
  });
  it('blocks when the traveller was never seen arriving', () => {
    const r = checkEligibility({ ...base, arrivedAt: null });
    assert.equal(!r.ok && r.code, 'NOT_ARRIVED');
  });
  it('allows one check-in per stop per user every 6 hours', () => {
    const dup = checkEligibility({ ...base, lastCheckinAt: NOW - 5 * HOUR_MS });
    assert.equal(!dup.ok && dup.code, 'DUPLICATE');
    assert.equal(!dup.ok && dup.retryAt, NOW - 5 * HOUR_MS + COOLDOWN_MS);
    assert.deepEqual(checkEligibility({ ...base, lastCheckinAt: NOW - 6 * HOUR_MS }), { ok: true });
  });
  it('never lets owners rate their own stop', () => {
    const r = checkEligibility({ ...base, isOwner: true });
    assert.equal(!r.ok && r.code, 'OWNER');
  });
  it('reports the most decisive block first (owner > duplicate > geofence > dwell)', () => {
    const all = { distanceM: 5000, arrivedAt: null, at: NOW, lastCheckinAt: NOW - HOUR_MS, isOwner: true };
    assert.equal((checkEligibility(all) as { code: string }).code, 'OWNER');
    assert.equal((checkEligibility({ ...all, isOwner: false }) as { code: string }).code, 'DUPLICATE');
    assert.equal((checkEligibility({ ...all, isOwner: false, lastCheckinAt: null }) as { code: string }).code, 'OUTSIDE_GEOFENCE');
  });
});

describe('answer validation', () => {
  const ok: Answers = { water: 1, lock: 0, light: 0.5, clean: 1, access: 'customers' };
  it('accepts the five taps', () => assert.equal(validateAnswers(ok), null));
  it('rejects out-of-range values', () => {
    assert.ok(validateAnswers({ ...ok, water: 0.5 }));
    assert.ok(validateAnswers({ ...ok, light: 2 }));
    assert.ok(validateAnswers({ ...ok, access: 'maybe' }));
    assert.ok(validateAnswers(null));
  });
});

describe('women-safe tag', () => {
  const good: Answers = { water: 1, lock: 1, light: 1, clean: 1, access: 'free' };
  it('is pulled at once by a "not lockable" report', () => {
    assert.match(womenSafePullReason(true, { ...good, lock: 0 })!, /lock not working/);
  });
  it('is pulled at once by a "not lit" report', () => {
    assert.match(womenSafePullReason(true, { ...good, light: 0 })!, /not lit/);
  });
  it('stays for dim light or a dirty washroom', () => {
    assert.equal(womenSafePullReason(true, { ...good, light: 0.5, clean: 0 }), null);
  });
  it('does nothing at stops without the tag', () => {
    assert.equal(womenSafePullReason(false, { ...good, lock: 0 }), null);
  });
});

function stop(id: string, km: number, extra: Partial<StopView> = {}, attrs = { water: 0.9, lock: 0.9, light: 0.9, clean: 0.9 }): StopView {
  return {
    id, corridorId: 'c', name: id, kind: 'dhaba', foodType: '', landmark: '', km, lat: 0, lng: 0, side: 'both',
    toiletType: 'both', listedAccess: 'free', paidFee: null, hasAttendant: true, hasWomensWashroom: true,
    womenSafeTag: true, reauditOpen: false, reauditReason: null, reauditAt: null, ownerUserId: null, openHours: '24 h',
    score: { attrs, overall: 9, access: 'free', confidence: 'high', stale: false, lastCheckedAt: NOW, recentCount: 3, totalCount: 3 },
    dayNight: { day: null, night: null, poorAfterDark: false },
    ...extra,
  };
}

describe('compare and the women-safety filter', () => {
  const stops = [
    stop('behind', 5),
    stop('a', 20, { hasAttendant: false }),
    stop('b', 30, {}, { water: 1, lock: 0.4, light: 0.9, clean: 0.8 }),
    stop('c', 40, { side: 'down' }),
    stop('d', 50),
    stop('e', 60),
  ];
  const on = { ...DEFAULT_SAFETY_FILTER, enabled: true };
  it('shows the next 3 reachable stops ahead without a filter', () => {
    const r = buildCompare(stops, 10, 'up', DEFAULT_SAFETY_FILTER, NOW, 60);
    assert.deepEqual(r.cards.map((c) => c.stop.id), ['a', 'b', 'd']); // c is on the other carriageway
    assert.equal(r.cards[0].distanceKm, 10);
    assert.equal(r.cards[0].etaMin, 10);
  });
  it('works in the down direction', () => {
    const r = buildCompare(stops, 45, 'down', DEFAULT_SAFETY_FILTER, NOW, 60);
    assert.deepEqual(r.cards.map((c) => c.stop.id), ['c', 'b', 'a']);
  });
  it('filters by lock, lighting, attendant and separate women\'s washroom', () => {
    assert.deepEqual(safetyCheck(stops[2], on, NOW).missing, ['lock']);
    assert.deepEqual(safetyCheck(stops[1], { ...on, attendant: true }, NOW).missing, ['attendant']);
    const r = buildCompare(stops, 10, 'up', { ...on, attendant: true }, NOW, 60);
    assert.deepEqual(r.cards.map((c) => c.stop.id), ['d', 'e']);
  });
  it('excludes stops under re-audit', () => {
    assert.deepEqual(safetyCheck(stop('x', 1, { reauditOpen: true }), on, NOW).missing, ['reaudit']);
  });
  it('after dark, judges lock and light on night-time checks for stops that are poor after dark', () => {
    const nightStop = stop('n', 20, {
      dayNight: {
        day: { attrs: { water: 1, lock: 0.95, light: 0.95, clean: 0.9 }, overall: 9.5, count: 6 },
        night: { attrs: { water: 0.8, lock: 0.2, light: 0.1, clean: 0.3 }, overall: 3.5, count: 4 },
        poorAfterDark: true,
      },
    });
    const day = Date.UTC(2026, 10, 27, 9, 0); // 2:30 PM IST
    const night = Date.UTC(2026, 10, 27, 16, 30); // 10 PM IST
    assert.deepEqual(safetyCheck(nightStop, on, day).missing, []);
    assert.deepEqual(safetyCheck(nightStop, on, night).missing, ['lock', 'light']);
    const steady = stop('s', 30, { dayNight: { ...nightStop.dayNight, poorAfterDark: false } });
    assert.deepEqual(safetyCheck(steady, on, night).missing, [], 'stops without a night pattern keep their overall scores');
  });
  it('offers the nearest alternatives when nothing matches', () => {
    const bad = [stop('p', 20, { hasWomensWashroom: false }), stop('q', 30, { hasWomensWashroom: false, hasAttendant: false })];
    const r = buildCompare(bad, 10, 'up', on, NOW, 60);
    assert.equal(r.noMatch, true);
    assert.equal(r.cards.length, 0);
    assert.deepEqual(r.alternatives.map((c) => c.stop.id), ['p', 'q']);
    assert.deepEqual(r.relax, { key: 'womensWashroom', matches: 2 });
  });
});
