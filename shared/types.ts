// Domain types shared by the server and the client.

export type Attr = 'water' | 'lock' | 'light' | 'clean';
export const ATTRS: Attr[] = ['water', 'lock', 'light', 'clean'];

export type Access = 'free' | 'customers' | 'paid';
export const ACCESS_VALUES: Access[] = ['free', 'customers', 'paid'];

export type StopKind = 'dhaba' | 'cafe' | 'fuel' | 'food_plaza';
export type ToiletType = 'indian' | 'western' | 'both';
/** 'up' = travelling from the corridor's start towards its end (km increasing). */
export type Direction = 'up' | 'down';
/** Which carriageway a stop can be reached from. */
export type Side = 'both' | 'up' | 'down';
export type Confidence = 'high' | 'medium' | 'low';
export type PartyType = 'solo' | 'couple' | 'family' | 'friends' | 'elders';

/**
 * One check-in's five taps. Values are on a 0..1 scale:
 *  water: 1 = running water, 0 = none
 *  lock:  1 = lock works,    0 = broken / no lock
 *  light: 1 = bright, 0.5 = dim, 0 = dark
 *  clean: 1 = clean,  0.5 = okay, 0 = dirty
 */
export interface Answers {
  water: number;
  lock: number;
  light: number;
  clean: number;
  access: Access;
}

/** A check-in as the scoring engine sees it. `at` is ms since epoch (demo clock). */
export interface ScoredCheckin {
  at: number;
  trust: number;
  water: number;
  lock: number;
  light: number;
  clean: number;
  access: Access;
}

export type AttrScores = Record<Attr, number>; // each 0..1

export interface StopScore {
  attrs: AttrScores | null;
  /** 0..10, null when there are no check-ins at all */
  overall: number | null;
  access: Access | null;
  confidence: Confidence;
  /** true when there has been no check-in in the last 24 h */
  stale: boolean;
  lastCheckedAt: number | null;
  /** check-ins in the last 24 h */
  recentCount: number;
  totalCount: number;
}

export interface SplitScore {
  attrs: AttrScores;
  overall: number;
  count: number;
}

export interface DayNightSplit {
  day: SplitScore | null;
  night: SplitScore | null;
  /** night checks are clearly worse than day checks */
  poorAfterDark: boolean;
}

export interface Waypoint {
  name: string;
  km: number;
  lat: number;
  lng: number;
}

export interface CorridorView {
  id: string;
  name: string;
  highway: string;
  fromName: string;
  toName: string;
  lengthKm: number;
  avgSpeedKmh: number;
  waypoints: Waypoint[];
}

export interface StopView {
  id: string;
  corridorId: string;
  name: string;
  kind: StopKind;
  foodType: string;
  landmark: string;
  km: number;
  lat: number;
  lng: number;
  side: Side;
  toiletType: ToiletType;
  listedAccess: Access;
  paidFee: number | null;
  hasAttendant: boolean;
  hasWomensWashroom: boolean;
  /** Women-safe tag as currently shown: audited AND not pulled for re-audit. */
  womenSafeTag: boolean;
  reauditOpen: boolean;
  reauditReason: string | null;
  reauditAt: number | null;
  ownerUserId: string | null;
  openHours: string;
  score: StopScore;
  dayNight: DayNightSplit;
}

export interface SafetyFilter {
  enabled: boolean;
  lock: boolean;
  light: boolean;
  attendant: boolean;
  womensWashroom: boolean;
}

export const DEFAULT_SAFETY_FILTER: SafetyFilter = {
  enabled: false,
  lock: true,
  light: true,
  attendant: false,
  womensWashroom: true,
};

export type SafetyKey = 'lock' | 'light' | 'attendant' | 'womensWashroom' | 'reaudit' | 'noData';
