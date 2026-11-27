// Picks the next few stops ahead of the traveller and applies the women-safety filter.
import { GOOD_AT, isNight } from './scoring';
import type { Direction, SafetyFilter, SafetyKey, StopView } from './types';

export const COMPARE_LIMIT = 3;
export const COMPARE_HORIZON_KM = 100;
/** A stop closer than this counts as "where you are", not "ahead". */
export const HERE_KM = 0.2;

export interface SafetyResult {
  pass: boolean;
  missing: SafetyKey[];
}

export interface CompareItem {
  stop: StopView;
  distanceKm: number;
  etaMin: number;
  safety: SafetyResult;
}

export interface CompareResult {
  cards: CompareItem[];
  /** shown when the safety filter leaves fewer than 2 stops */
  alternatives: CompareItem[];
  noMatch: boolean;
  horizonKm: number;
  /** best single filter chip to switch off, if that would produce a match */
  relax: { key: keyof SafetyFilter; matches: number } | null;
}

export function distanceAheadKm(stopKm: number, posKm: number, direction: Direction): number {
  return direction === 'up' ? stopKm - posKm : posKm - stopKm;
}

export function reachableFrom(stop: Pick<StopView, 'side'>, direction: Direction): boolean {
  return stop.side === 'both' || stop.side === direction;
}

export function etaMinutes(distanceKm: number, avgSpeedKmh: number): number {
  return Math.max(1, Math.round((distanceKm / avgSpeedKmh) * 60));
}

/**
 * Lock and light scores to judge safety on. After dark, for stops whose
 * after-dark checks are clearly worse, we judge on the after-dark checks.
 */
export function safetyScores(stop: StopView, now: number): { lock: number | null; light: number | null; usedNight: boolean } {
  const night = stop.dayNight.night;
  if (isNight(now) && stop.dayNight.poorAfterDark && night && night.count >= 2) {
    return { lock: night.attrs.lock, light: night.attrs.light, usedNight: true };
  }
  return { lock: stop.score.attrs?.lock ?? null, light: stop.score.attrs?.light ?? null, usedNight: false };
}

export function safetyCheck(stop: StopView, filter: SafetyFilter, now: number): SafetyResult {
  if (!filter.enabled) return { pass: true, missing: [] };
  const missing: SafetyKey[] = [];
  const s = safetyScores(stop, now);
  if (filter.lock) {
    if (s.lock === null) missing.push('noData');
    else if (s.lock < GOOD_AT) missing.push('lock');
  }
  if (filter.light) {
    if (s.light === null) {
      if (!missing.includes('noData')) missing.push('noData');
    } else if (s.light < GOOD_AT) missing.push('light');
  }
  if (filter.attendant && !stop.hasAttendant) missing.push('attendant');
  if (filter.womensWashroom && !stop.hasWomensWashroom) missing.push('womensWashroom');
  if (stop.reauditOpen) missing.push('reaudit');
  return { pass: missing.length === 0, missing };
}

export function upcoming(
  stops: StopView[],
  posKm: number,
  direction: Direction,
  avgSpeedKmh: number,
  horizonKm = COMPARE_HORIZON_KM,
): Omit<CompareItem, 'safety'>[] {
  return stops
    .filter((s) => reachableFrom(s, direction))
    .map((stop) => {
      const distanceKm = distanceAheadKm(stop.km, posKm, direction);
      return { stop, distanceKm, etaMin: etaMinutes(Math.max(0, distanceKm), avgSpeedKmh) };
    })
    .filter((x) => x.distanceKm > HERE_KM && x.distanceKm <= horizonKm)
    .sort((a, b) => a.distanceKm - b.distanceKm);
}

export function buildCompare(
  stops: StopView[],
  posKm: number,
  direction: Direction,
  filter: SafetyFilter,
  now: number,
  avgSpeedKmh: number,
  opts: { limit?: number; horizonKm?: number } = {},
): CompareResult {
  const limit = opts.limit ?? COMPARE_LIMIT;
  const horizonKm = opts.horizonKm ?? COMPARE_HORIZON_KM;
  const ahead = upcoming(stops, posKm, direction, avgSpeedKmh, horizonKm).map((x) => ({
    ...x,
    safety: safetyCheck(x.stop, filter, now),
  }));

  if (!filter.enabled) {
    return { cards: ahead.slice(0, limit), alternatives: [], noMatch: false, horizonKm, relax: null };
  }

  const matches = ahead.filter((x) => x.safety.pass).slice(0, limit);
  const nonMatching = ahead.filter((x) => !x.safety.pass);
  let alternatives: CompareItem[] = [];
  if (matches.length === 0) {
    // Nearest alternatives: fewest missing checks first, then nearest.
    alternatives = [...nonMatching]
      .sort((a, b) => a.safety.missing.length - b.safety.missing.length || a.distanceKm - b.distanceKm)
      .slice(0, limit);
  } else if (matches.length < 2) {
    alternatives = nonMatching.filter((x) => x.distanceKm < matches[matches.length - 1].distanceKm + 40).slice(0, limit - matches.length);
  }

  let relax: CompareResult['relax'] = null;
  if (matches.length === 0) {
    const keys: (keyof SafetyFilter)[] = ['attendant', 'womensWashroom', 'light', 'lock'];
    for (const key of keys) {
      if (!filter[key]) continue;
      const relaxed = { ...filter, [key]: false };
      const n = ahead.filter((x) => safetyCheck(x.stop, relaxed, now).pass).length;
      if (n > 0 && (!relax || n > relax.matches)) relax = { key, matches: n };
    }
  }

  return { cards: matches, alternatives, noMatch: matches.length === 0, horizonKm, relax };
}
