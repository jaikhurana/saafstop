// SaafStop scoring engine. Pure functions only, so the same rules run on the
// server, in the client, and in the unit tests.
import {
  ACCESS_VALUES,
  ATTRS,
  type Access,
  type Answers,
  type Attr,
  type AttrScores,
  type Confidence,
  type DayNightSplit,
  type ScoredCheckin,
  type SplitScore,
  type StopScore,
} from './types';

export const HOUR_MS = 3_600_000;
export const MINUTE_MS = 60_000;

/** Half-life of a check-in's weight, in hours. */
export const HALF_LIFE_HOURS = 6;
/** A check-in older than this does not count as "recent" for confidence. */
export const RECENT_WINDOW_MS = 24 * HOUR_MS;

/** Checker trust bounds and step sizes. */
export const TRUST = {
  start: 1.0,
  min: 0.2,
  max: 2.0,
  up: 0.05,
  down: 0.1,
} as const;

/** Thresholds that turn a 0..1 score into "clearly good" / "clearly bad". */
export const GOOD_AT = 0.7;
export const BAD_AT = 0.3;

/**
 * Weight of one check-in = checker trust x 0.5 ^ (hours since check / 6).
 * Negative ages (a check-in stamped slightly in the future) are treated as 0 h.
 */
export function checkinWeight(trust: number, hoursSince: number): number {
  const h = Math.max(0, hoursSince);
  return trust * Math.pow(0.5, h / HALF_LIFE_HOURS);
}

/** Weighted mean of each attribute, plus the weighted most-common access answer. */
export function weightedAttrs(
  checkins: ScoredCheckin[],
  now: number,
): { attrs: AttrScores; access: Access; totalWeight: number } | null {
  if (checkins.length === 0) return null;
  const sums: AttrScores = { water: 0, lock: 0, light: 0, clean: 0 };
  const accessW: Record<Access, number> = { free: 0, customers: 0, paid: 0 };
  let total = 0;
  for (const c of checkins) {
    const w = checkinWeight(c.trust, (now - c.at) / HOUR_MS);
    total += w;
    for (const a of ATTRS) sums[a] += w * c[a];
    accessW[c.access] += w;
  }
  let attrs: AttrScores;
  if (total > 0) {
    attrs = {
      water: sums.water / total,
      lock: sums.lock / total,
      light: sums.light / total,
      clean: sums.clean / total,
    };
  } else {
    // Every weight underflowed to 0 (checks many months old): fall back to a plain mean.
    const n = checkins.length;
    attrs = { water: 0, lock: 0, light: 0, clean: 0 };
    for (const c of checkins) for (const a of ATTRS) attrs[a] += c[a] / n;
    for (const c of checkins) accessW[c.access] += 1;
  }
  return { attrs, access: pickAccess(accessW), totalWeight: total };
}

/**
 * Most-weighted access answer. Ties go to the more restrictive rule, so we
 * never promise "free" when travellers are split.
 */
export function pickAccess(weights: Record<Access, number>): Access {
  const restrictiveness: Record<Access, number> = { customers: 2, paid: 1, free: 0 };
  let best: Access = 'free';
  let bestW = -1;
  for (const a of ACCESS_VALUES) {
    const w = weights[a];
    if (w > bestW + 1e-12 || (Math.abs(w - bestW) <= 1e-12 && restrictiveness[a] > restrictiveness[best])) {
      best = a;
      bestW = w;
    }
  }
  return best;
}

/** Overall score on a 0..10 scale = mean of the four attribute scores. */
export function overallOf(attrs: AttrScores): number {
  return ((attrs.water + attrs.lock + attrs.light + attrs.clean) / 4) * 10;
}

/**
 * Confidence from the count and age of recent checks.
 *  High:   3+ checks in the last 24 h and the newest is under 6 h old
 *  Medium: 2+ checks in the last 24 h, or 1 check under 6 h old
 *  Low:    anything else. No check in 24 h also sets `stale` ("not checked recently").
 */
export function confidenceFor(
  times: number[],
  now: number,
): { confidence: Confidence; stale: boolean; recentCount: number; lastCheckedAt: number | null } {
  const past = times.filter((t) => t <= now);
  if (past.length === 0) return { confidence: 'low', stale: true, recentCount: 0, lastCheckedAt: null };
  const newest = Math.max(...past);
  const recentCount = past.filter((t) => now - t < RECENT_WINDOW_MS).length;
  const newestAgeH = (now - newest) / HOUR_MS;
  let confidence: Confidence;
  if (recentCount >= 3 && newestAgeH < 6) confidence = 'high';
  else if (recentCount >= 2 || newestAgeH < 6) confidence = 'medium';
  else confidence = 'low';
  return { confidence, stale: recentCount === 0, recentCount, lastCheckedAt: newest };
}

/** Stop score = weighted mean per attribute, then the overall mean, plus confidence. */
export function scoreStop(checkins: ScoredCheckin[], now: number): StopScore {
  const valid = checkins.filter((c) => c.at <= now);
  const conf = confidenceFor(
    valid.map((c) => c.at),
    now,
  );
  const w = weightedAttrs(valid, now);
  if (!w) {
    return { attrs: null, overall: null, access: null, ...conf, totalCount: 0 };
  }
  return {
    attrs: w.attrs,
    overall: overallOf(w.attrs),
    access: w.access,
    ...conf,
    totalCount: valid.length,
  };
}

// ---------------------------------------------------------------------------
// Day vs after-dark split (an extra insight, same weighting formula)
// ---------------------------------------------------------------------------

export const IST_OFFSET_MS = 5.5 * HOUR_MS;

/** Hour of day (0-23) in India Standard Time. */
export function istHour(ms: number): number {
  return new Date(ms + IST_OFFSET_MS).getUTCHours();
}

/** After dark = 7 PM to 6 AM IST. */
export function isNight(ms: number): boolean {
  const h = istHour(ms);
  return h >= 19 || h < 6;
}

export function dayNightSplit(checkins: ScoredCheckin[], now: number): DayNightSplit {
  const valid = checkins.filter((c) => c.at <= now && now - c.at <= 14 * 24 * HOUR_MS);
  const build = (subset: ScoredCheckin[]): SplitScore | null => {
    const w = weightedAttrs(subset, now);
    if (!w) return null;
    return { attrs: w.attrs, overall: overallOf(w.attrs), count: subset.length };
  };
  const day = build(valid.filter((c) => !isNight(c.at)));
  const night = build(valid.filter((c) => isNight(c.at)));
  const poorAfterDark =
    !!night && night.count >= 2 && night.overall < 5 && (!day || day.overall - night.overall >= 2);
  return { day, night, poorAfterDark };
}

// ---------------------------------------------------------------------------
// Agreement, contradiction and trust
// ---------------------------------------------------------------------------

export type ScoreSide = 'good' | 'bad' | 'mixed';
export type AnswerSide = 'good' | 'bad' | 'mid';

export function scoreSide(score: number): ScoreSide {
  if (score >= GOOD_AT) return 'good';
  if (score <= BAD_AT) return 'bad';
  return 'mixed';
}

export function answerSide(value: number): AnswerSide {
  if (value >= 0.75) return 'good';
  if (value <= 0.25) return 'bad';
  return 'mid';
}

/** A single answer contradicts a score when one is clearly good and the other clearly bad. */
export function contradicts(score: number, value: number): boolean {
  const s = scoreSide(score);
  const a = answerSide(value);
  return (s === 'good' && a === 'bad') || (s === 'bad' && a === 'good');
}

export function agrees(score: number, value: number): boolean {
  const s = scoreSide(score);
  const a = answerSide(value);
  return (s === 'good' && a === 'good') || (s === 'bad' && a === 'bad');
}

/** Safety reports (a broken lock or a dark washroom) are never held against the reporter. */
export function isSafetyReport(attr: Attr, value: number): boolean {
  return (attr === 'lock' || attr === 'light') && answerSide(value) === 'bad';
}

export interface Comparison {
  agree: Attr[];
  contradict: Attr[];
}

/** Compare an answer set with a set of scores (a consensus, or what the app showed). */
export function compareAnswers(
  answers: Answers,
  scores: AttrScores | null,
  opts: { exemptSafetyReports?: boolean } = {},
): Comparison {
  const result: Comparison = { agree: [], contradict: [] };
  if (!scores) return result;
  for (const a of ATTRS) {
    if (opts.exemptSafetyReports && isSafetyReport(a, answers[a])) continue;
    if (contradicts(scores[a], answers[a])) result.contradict.push(a);
    else if (agrees(scores[a], answers[a])) result.agree.push(a);
  }
  return result;
}

/** Attributes where the check-in contradicts what the app showed (the mismatch metric). */
export function mismatchAgainstShown(answers: Answers, shown: AttrScores | null): Attr[] {
  return compareAnswers(answers, shown).contradict;
}

/** Window and minimum size of the "others" consensus a new check-in is judged against. */
export const CONSENSUS_WINDOW_MS = 12 * HOUR_MS;
export const CONSENSUS_MIN_CHECKS = 2;

/**
 * Consensus of other users' check-ins in the 12 h before `now`.
 * Returns null when there are fewer than 2 such check-ins (no consensus, no trust change).
 */
export function consensusOf(others: ScoredCheckin[], now: number): AttrScores | null {
  const recent = others.filter((c) => c.at <= now && now - c.at <= CONSENSUS_WINDOW_MS);
  if (recent.length < CONSENSUS_MIN_CHECKS) return null;
  return weightedAttrs(recent, now)?.attrs ?? null;
}

export type TrustOutcome = 'agree' | 'contradict' | 'neutral';

/**
 * Trust moves up when a check-in mostly agrees with the others, and down when
 * it mostly contradicts them. Clamped to [0.2, 2.0].
 */
export function nextTrust(trust: number, cmp: Comparison): { trust: number; outcome: TrustOutcome } {
  let outcome: TrustOutcome = 'neutral';
  if (cmp.contradict.length > cmp.agree.length) outcome = 'contradict';
  else if (cmp.agree.length > cmp.contradict.length) outcome = 'agree';
  let next = trust;
  if (outcome === 'agree') next = trust + TRUST.up;
  if (outcome === 'contradict') next = trust - TRUST.down;
  next = Math.min(TRUST.max, Math.max(TRUST.min, next));
  return { trust: Math.round(next * 1000) / 1000, outcome };
}
