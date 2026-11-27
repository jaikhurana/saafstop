// Check-in rules: who may check in, where, and when. Pure functions, enforced
// on the server and mirrored in the client for instant feedback.
import { HOUR_MS, MINUTE_MS, answerSide } from './scoring';
import { ACCESS_VALUES, type Answers } from './types';

export const GEOFENCE_M = 150;
export const DWELL_MS = 2 * MINUTE_MS;
export const COOLDOWN_MS = 6 * HOUR_MS;
/** A queued (offline) check-in must be synced within this long of being made. */
export const MAX_QUEUE_AGE_MS = 24 * HOUR_MS;

export type BlockCode = 'OWNER' | 'DUPLICATE' | 'OUTSIDE_GEOFENCE' | 'NOT_ARRIVED' | 'DWELL_TOO_SHORT';

export type Eligibility =
  | { ok: true }
  | {
      ok: false;
      code: BlockCode;
      message: string;
      distanceM?: number;
      remainingMs?: number;
      retryAt?: number;
    };

export interface EligibilityInput {
  /** distance between the traveller and the stop, in metres */
  distanceM: number;
  /** when the traveller arrived inside the geofence (null = not arrived) */
  arrivedAt: number | null;
  /** time of the check-in */
  at: number;
  /** this user's latest check-in at this stop, if any */
  lastCheckinAt: number | null;
  isOwner: boolean;
}

/**
 * Order matters for the message the traveller sees:
 * owner > duplicate (6 h) > geofence (150 m) > dwell (2 min).
 */
export function checkEligibility(i: EligibilityInput): Eligibility {
  if (i.isOwner) {
    return { ok: false, code: 'OWNER', message: "Owners can't rate their own stop." };
  }
  if (i.lastCheckinAt !== null && i.at - i.lastCheckinAt < COOLDOWN_MS) {
    const retryAt = i.lastCheckinAt + COOLDOWN_MS;
    return {
      ok: false,
      code: 'DUPLICATE',
      message: 'You already checked in here. One check-in per stop every 6 hours.',
      retryAt,
      remainingMs: retryAt - i.at,
    };
  }
  if (i.distanceM > GEOFENCE_M) {
    return {
      ok: false,
      code: 'OUTSIDE_GEOFENCE',
      message: `Check-in opens within ${GEOFENCE_M} m of the stop.`,
      distanceM: i.distanceM,
    };
  }
  if (i.arrivedAt === null) {
    return { ok: false, code: 'NOT_ARRIVED', message: 'We have not seen you arrive at this stop yet.' };
  }
  const waited = i.at - i.arrivedAt;
  if (waited < DWELL_MS) {
    return {
      ok: false,
      code: 'DWELL_TOO_SHORT',
      message: 'Check-in opens after 2 minutes at the stop, so every report comes from someone who went in.',
      remainingMs: DWELL_MS - waited,
      retryAt: i.arrivedAt + DWELL_MS,
    };
  }
  return { ok: true };
}

const BINARY = [0, 1];
const THREE_LEVEL = [0, 0.5, 1];

/** Validates the five taps. Returns an error message or null. */
export function validateAnswers(a: unknown): string | null {
  if (!a || typeof a !== 'object') return 'Missing answers.';
  const x = a as Record<string, unknown>;
  if (!BINARY.includes(x.water as number)) return 'Water must be yes or no.';
  if (!BINARY.includes(x.lock as number)) return 'Lock must be works or broken.';
  if (!THREE_LEVEL.includes(x.light as number)) return 'Light must be bright, dim or dark.';
  if (!THREE_LEVEL.includes(x.clean as number)) return 'Clean must be clean, okay or dirty.';
  if (!ACCESS_VALUES.includes(x.access as never)) return 'Access must be free, customers only or paid.';
  return null;
}

/**
 * A report that a women-safe stop was not lockable or not lit pulls the tag at
 * once. Returns the reason, or null when the tag stays.
 */
export function womenSafePullReason(womenSafeTag: boolean, answers: Answers): string | null {
  if (!womenSafeTag) return null;
  const problems: string[] = [];
  if (answerSide(answers.lock) === 'bad') problems.push('lock not working');
  if (answerSide(answers.light) === 'bad') problems.push('washroom not lit');
  if (problems.length === 0) return null;
  return `Traveller reported: ${problems.join(' and ')}`;
}
