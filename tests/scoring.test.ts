import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  HOUR_MS,
  TRUST,
  checkinWeight,
  compareAnswers,
  confidenceFor,
  consensusOf,
  contradicts,
  dayNightSplit,
  mismatchAgainstShown,
  nextTrust,
  overallOf,
  pickAccess,
  scoreStop,
} from '../shared/scoring';
import type { Answers, ScoredCheckin } from '../shared/types';

const NOW = Date.UTC(2026, 10, 27, 11, 0, 0); // 4:30 PM IST
const close = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

function ck(hoursAgo: number, v: Partial<ScoredCheckin> = {}): ScoredCheckin {
  return { at: NOW - hoursAgo * HOUR_MS, trust: 1, water: 1, lock: 1, light: 1, clean: 1, access: 'free', ...v };
}

describe('check-in weight = trust x 0.5 ^ (hours / 6)', () => {
  it('is the trust value for a brand-new check-in', () => {
    close(checkinWeight(1, 0), 1);
    close(checkinWeight(1.4, 0), 1.4);
  });
  it('halves every 6 hours', () => {
    close(checkinWeight(1, 6), 0.5);
    close(checkinWeight(1, 12), 0.25);
    close(checkinWeight(1, 24), 0.0625);
  });
  it('scales linearly with trust', () => {
    close(checkinWeight(2, 6), 1);
    close(checkinWeight(0.5, 3), 0.5 * Math.pow(0.5, 0.5));
  });
  it('treats a slightly future timestamp as 0 h old', () => {
    close(checkinWeight(1, -2), 1);
  });
});

describe('stop score = weighted mean per attribute, then overall', () => {
  it('returns no score and Low confidence without check-ins', () => {
    const s = scoreStop([], NOW);
    assert.equal(s.overall, null);
    assert.equal(s.attrs, null);
    assert.equal(s.confidence, 'low');
    assert.equal(s.stale, true);
  });

  it('computes the weighted mean per attribute', () => {
    // fresh check (w=1) says no water; 6 h old check (w=0.5) says water
    const s = scoreStop([ck(0, { water: 0 }), ck(6, { water: 1 })], NOW);
    close(s.attrs!.water, 0.5 / 1.5);
    close(s.attrs!.lock, 1);
  });

  it('overall = mean of the four attribute scores on a 0-10 scale', () => {
    const s = scoreStop([ck(1, { water: 1, lock: 0, light: 0.5, clean: 0.5 })], NOW);
    close(s.overall!, ((1 + 0 + 0.5 + 0.5) / 4) * 10);
    close(overallOf({ water: 1, lock: 1, light: 1, clean: 0 }), 7.5);
  });

  it('weights by checker trust', () => {
    // same age; trust 2 says dirty, trust 1 says clean => 1/3 clean
    const s = scoreStop([ck(1, { clean: 0, trust: 2 }), ck(1, { clean: 1, trust: 1 })], NOW);
    close(s.attrs!.clean, 1 / 3);
  });

  it('lets a fresh report outweigh older ones as time passes', () => {
    const old = [ck(10, { light: 1 }), ck(11, { light: 1 }), ck(12, { light: 1 })];
    const fresh = ck(0, { light: 0 });
    const s = scoreStop([...old, fresh], NOW);
    assert.ok(s.attrs!.light < 0.5, `light ${s.attrs!.light} should be pulled below 0.5 by the fresh report`);
  });

  it('ignores check-ins that are later than now (demo clock)', () => {
    const s = scoreStop([ck(1), ck(-3, { water: 0 })], NOW);
    assert.equal(s.totalCount, 1);
    close(s.attrs!.water, 1);
  });

  it('picks the most-weighted access rule, ties go to the more restrictive one', () => {
    const s = scoreStop([ck(0, { access: 'customers' }), ck(6, { access: 'free' }), ck(6, { access: 'free' })], NOW);
    assert.equal(s.access, 'customers'); // 1.0 vs 0.5 + 0.5 = tie -> customers
    assert.equal(pickAccess({ free: 1, customers: 0.2, paid: 0 }), 'free');
    assert.equal(pickAccess({ free: 1, customers: 0, paid: 1 }), 'paid');
  });
});

describe('confidence from count and age of recent checks', () => {
  const t = (...hoursAgo: number[]) => hoursAgo.map((h) => NOW - h * HOUR_MS);
  it('High: 3+ checks in 24 h with the newest under 6 h', () => {
    assert.equal(confidenceFor(t(0.5, 3, 20), NOW).confidence, 'high');
  });
  it('Medium: 3+ checks in 24 h but the newest is 6 h or older', () => {
    assert.equal(confidenceFor(t(6, 8, 20), NOW).confidence, 'medium');
  });
  it('Medium: 2 checks in 24 h', () => {
    assert.equal(confidenceFor(t(0.7, 9), NOW).confidence, 'medium');
  });
  it('Medium: a single check under 6 h old', () => {
    assert.equal(confidenceFor(t(2), NOW).confidence, 'medium');
  });
  it('Low: a single check 6-24 h old', () => {
    const c = confidenceFor(t(10), NOW);
    assert.equal(c.confidence, 'low');
    assert.equal(c.stale, false);
  });
  it('Low and stale ("not checked recently") when nothing in 24 h', () => {
    const c = confidenceFor(t(25, 30, 50, 70), NOW);
    assert.equal(c.confidence, 'low');
    assert.equal(c.stale, true);
    assert.equal(c.recentCount, 0);
  });
  it('drops as the demo clock moves forward', () => {
    const times = t(0.5, 3, 20);
    assert.equal(confidenceFor(times, NOW).confidence, 'high');
    assert.equal(confidenceFor(times, NOW + 6 * HOUR_MS).confidence, 'medium');
    const later = confidenceFor(times, NOW + 24 * HOUR_MS);
    assert.equal(later.confidence, 'low');
    assert.equal(later.stale, true);
  });
});

describe('agreement, contradiction and mismatch', () => {
  const good: Answers = { water: 1, lock: 1, light: 1, clean: 1, access: 'free' };
  it('contradicts only when one side is clearly good and the other clearly bad', () => {
    assert.equal(contradicts(0.9, 0), true);
    assert.equal(contradicts(0.1, 1), true);
    assert.equal(contradicts(0.9, 0.5), false); // "okay" is not a contradiction
    assert.equal(contradicts(0.5, 0), false); // mixed scores are never contradicted
  });
  it('lists mismatched attributes against what was shown', () => {
    const shown = { water: 0.95, lock: 0.9, light: 0.2, clean: 0.6 };
    assert.deepEqual(mismatchAgainstShown({ ...good, water: 0 }, shown), ['water', 'light']);
    assert.deepEqual(mismatchAgainstShown(good, null), []);
  });
  it('can exempt safety reports (broken lock, dark) from the comparison', () => {
    const shown = { water: 0.9, lock: 0.9, light: 0.9, clean: 0.9 };
    const report: Answers = { ...good, lock: 0, light: 0 };
    assert.deepEqual(compareAnswers(report, shown).contradict, ['lock', 'light']);
    const exempt = compareAnswers(report, shown, { exemptSafetyReports: true });
    assert.deepEqual(exempt.contradict, []);
    assert.deepEqual(exempt.agree, ['water', 'clean']);
  });
});

describe('checker trust', () => {
  it('starts at 1.0', () => assert.equal(TRUST.start, 1.0));
  it('moves up when a check-in agrees with others', () => {
    const r = nextTrust(1, { agree: ['water', 'lock', 'light'], contradict: ['clean'] });
    assert.equal(r.outcome, 'agree');
    close(r.trust, 1.05);
  });
  it('moves down when it contradicts them', () => {
    const r = nextTrust(1, { agree: ['water'], contradict: ['lock', 'clean'] });
    assert.equal(r.outcome, 'contradict');
    close(r.trust, 0.9);
  });
  it('stays put on a tie or with no consensus', () => {
    assert.equal(nextTrust(1, { agree: ['water'], contradict: ['clean'] }).trust, 1);
    assert.equal(nextTrust(1, { agree: [], contradict: [] }).outcome, 'neutral');
  });
  it('is clamped to [0.2, 2.0]', () => {
    assert.equal(nextTrust(2, { agree: ['water'], contradict: [] }).trust, 2);
    assert.equal(nextTrust(0.25, { agree: [], contradict: ['water'] }).trust, 0.2);
  });
  it('needs at least 2 recent check-ins from others to form a consensus', () => {
    assert.equal(consensusOf([ck(1)], NOW), null);
    assert.ok(consensusOf([ck(1), ck(2)], NOW));
    assert.equal(consensusOf([ck(13), ck(14)], NOW), null); // older than 12 h
  });
});

describe('day vs after-dark split', () => {
  it('flags a stop that is good by day and poor after dark', () => {
    // NOW is 4:30 PM IST. 20-21 h ago = 7:30-8:30 PM IST yesterday (night). 2-5 h ago = day.
    const day = [ck(2), ck(3), ck(5)];
    const night = [20, 20.5, 21].map((h) => ck(h, { light: 0, lock: 0, clean: 0.5 }));
    const split = dayNightSplit([...day, ...night], NOW);
    assert.equal(split.day!.count, 3);
    assert.equal(split.night!.count, 3);
    assert.ok(split.night!.overall < 5);
    assert.equal(split.poorAfterDark, true);
  });
  it('does not flag a consistently good stop', () => {
    const split = dayNightSplit([ck(2), ck(21), ck(22)], NOW);
    assert.equal(split.poorAfterDark, false);
  });
});
