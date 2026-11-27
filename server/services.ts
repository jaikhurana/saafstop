// Domain logic on top of the database. Routes stay thin; everything that
// matters (rules, scoring, telemetry) happens here and is covered by tests.
import { Clock } from './clock';
import { DB, newId, type Row } from './db';
import { seedDatabase } from './seed';
import { DEMO_OTP } from './seedData';
import { haversineM, pointAtKm, type LatLng } from '../shared/geo';
import { checkEligibility, COOLDOWN_MS, GEOFENCE_M, MAX_QUEUE_AGE_MS, validateAnswers, womenSafePullReason } from '../shared/rules';
import {
  HOUR_MS,
  compareAnswers,
  consensusOf,
  dayNightSplit,
  mismatchAgainstShown,
  nextTrust,
  scoreStop,
} from '../shared/scoring';
import { mapsDirectionsUrl } from '../shared/share';
import {
  DEFAULT_SAFETY_FILTER,
  type Access,
  type Answers,
  type CorridorView,
  type Direction,
  type PartyType,
  type SafetyFilter,
  type ScoredCheckin,
  type StopView,
} from '../shared/types';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

interface StopRow {
  id: string;
  corridor_id: string;
  name: string;
  kind: StopView['kind'];
  food_type: string;
  landmark: string;
  km: number;
  lat: number;
  lng: number;
  side: StopView['side'];
  toilet_type: StopView['toiletType'];
  listed_access: Access;
  paid_fee: number | null;
  has_attendant: number;
  has_womens_washroom: number;
  women_safe_verified: number;
  reaudit_open: number;
  owner_user_id: string | null;
  open_hours: string;
}

interface UserRow {
  id: string;
  name: string | null;
  phone: string | null;
  verified: number;
  trust: number;
  persona: string | null;
  prefs: string | null;
  merged_into: string | null;
  created_at: number;
}

interface TripRow {
  id: string;
  user_id: string;
  corridor_id: string;
  direction: Direction;
  party_type: PartyType;
  women_safety: number;
  filter: string;
  position_km: number;
  picked_stop_id: string | null;
  status: string;
  started_at: number;
  ended_at: number | null;
}

interface EventRow {
  id: number;
  name: string;
  user_id: string | null;
  trip_id: string | null;
  stop_id: string | null;
  props: string;
  ts: number;
  real_ts: number;
  is_seed: number;
}

const PARTY_TYPES: PartyType[] = ['solo', 'couple', 'family', 'friends', 'elders'];
const DAY_MS = 24 * HOUR_MS;

export function normalisePhone(raw: string): string | null {
  const digits = String(raw ?? '').replace(/\D/g, '');
  const local = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  if (!/^[6-9]\d{9}$/.test(local)) return null;
  return `+91${local}`;
}

function maskPhone(p: string | null) {
  if (!p) return null;
  const local = p.replace(/^\+91/, '');
  return `+91 ${local.slice(0, 2)}xxxxxx${local.slice(-2)}`;
}

export class Services {
  readonly clock: Clock;

  constructor(readonly db: DB) {
    this.clock = new Clock(db);
  }

  now() {
    return this.clock.now();
  }

  isSeeded(): boolean {
    return !!this.db.get("SELECT 1 FROM corridors LIMIT 1");
  }

  reset() {
    return seedDatabase(this.db, this.clock);
  }

  // ------------------------------------------------------------------ telemetry
  log(name: string, ctx: { userId?: string | null; tripId?: string | null; stopId?: string | null; props?: object }) {
    this.db.run('INSERT INTO events(name, user_id, trip_id, stop_id, props, ts, real_ts) VALUES (?,?,?,?,?,?,?)', [
      name, ctx.userId ?? null, ctx.tripId ?? null, ctx.stopId ?? null, JSON.stringify(ctx.props ?? {}), this.now(), Date.now(),
    ]);
  }

  // ------------------------------------------------------------------ corridors & stops
  corridors(): CorridorView[] {
    return this.db.all<Row>('SELECT * FROM corridors ORDER BY sort').map((r) => ({
      id: r.id as string,
      name: r.name as string,
      highway: r.highway as string,
      fromName: r.from_name as string,
      toName: r.to_name as string,
      lengthKm: r.length_km as number,
      avgSpeedKmh: r.avg_speed_kmh as number,
      waypoints: JSON.parse(r.waypoints as string),
    }));
  }

  corridor(id: string): CorridorView {
    const c = this.corridors().find((x) => x.id === id);
    if (!c) throw new ApiError(404, 'NOT_FOUND', 'Unknown corridor.');
    return c;
  }

  private scoredCheckins(where: string, params: (string | number)[], now: number): Map<string, ScoredCheckin[]> {
    const rows = this.db.all<Row>(
      `SELECT c.stop_id, c.created_at, c.water, c.lock, c.light, c.clean, c.access, u.trust
         FROM checkins c JOIN users u ON u.id = c.user_id JOIN stops s ON s.id = c.stop_id
        WHERE ${where} AND c.hidden = 0 AND c.created_at <= ? AND c.created_at >= ?`,
      [...params, now, now - 30 * DAY_MS],
    );
    const map = new Map<string, ScoredCheckin[]>();
    for (const r of rows) {
      const list = map.get(r.stop_id as string) ?? [];
      list.push({
        at: r.created_at as number, trust: r.trust as number, water: r.water as number, lock: r.lock as number,
        light: r.light as number, clean: r.clean as number, access: r.access as Access,
      });
      map.set(r.stop_id as string, list);
    }
    return map;
  }

  private toView(r: StopRow, cks: ScoredCheckin[], now: number, reaudit: Row | undefined): StopView {
    return {
      id: r.id, corridorId: r.corridor_id, name: r.name, kind: r.kind, foodType: r.food_type, landmark: r.landmark,
      km: r.km, lat: r.lat, lng: r.lng, side: r.side, toiletType: r.toilet_type, listedAccess: r.listed_access,
      paidFee: r.paid_fee, hasAttendant: !!r.has_attendant, hasWomensWashroom: !!r.has_womens_washroom,
      womenSafeTag: !!r.women_safe_verified && !r.reaudit_open, reauditOpen: !!r.reaudit_open,
      reauditReason: (reaudit?.reason as string) ?? null, reauditAt: (reaudit?.opened_at as number) ?? null,
      ownerUserId: r.owner_user_id, openHours: r.open_hours,
      score: scoreStop(cks, now), dayNight: dayNightSplit(cks, now),
    };
  }

  private openReaudits(): Map<string, Row> {
    const m = new Map<string, Row>();
    for (const r of this.db.all<Row>('SELECT * FROM reaudits WHERE resolved_at IS NULL ORDER BY opened_at')) m.set(r.stop_id as string, r);
    return m;
  }

  stopsFor(corridorId: string, now = this.now()): StopView[] {
    const rows = this.db.all<StopRow>('SELECT * FROM stops WHERE corridor_id = ? ORDER BY km', [corridorId]);
    const cks = this.scoredCheckins('s.corridor_id = ?', [corridorId], now);
    const re = this.openReaudits();
    return rows.map((r) => this.toView(r, cks.get(r.id) ?? [], now, re.get(r.id)));
  }

  stop(id: string, now = this.now()): StopView {
    const r = this.db.get<StopRow>('SELECT * FROM stops WHERE id = ?', [id]);
    if (!r) throw new ApiError(404, 'NOT_FOUND', 'Unknown stop.');
    const cks = this.scoredCheckins('c.stop_id = ?', [id], now);
    return this.toView(r, cks.get(id) ?? [], now, this.openReaudits().get(id));
  }

  stopStats(id: string, now = this.now()) {
    const recent = this.db.all<Row>(
      `SELECT c.created_at, c.water, c.lock, c.light, c.clean, c.access, c.went_alone, c.user_id
         FROM checkins c WHERE c.stop_id = ? AND c.hidden = 0 AND c.created_at <= ? ORDER BY c.created_at DESC LIMIT 6`,
      [id, now],
    );
    return {
      recentChecks: recent.map((r) => ({
        at: r.created_at as number,
        answers: { water: r.water, lock: r.lock, light: r.light, clean: r.clean, access: r.access },
        wentAlone: r.went_alone === null ? null : !!r.went_alone,
      })),
    };
  }

  // ------------------------------------------------------------------ users
  createAnonUser() {
    const id = newId('anon');
    this.db.run('INSERT INTO users(id, name, verified, trust, created_at) VALUES (?,?,?,?,?)', [id, null, 0, 1.0, this.now()]);
    return { userId: id };
  }

  /** Resolves merged (stitched) users to the account they were merged into. */
  user(id: string | undefined | null): UserRow {
    if (!id) throw new ApiError(401, 'NO_USER', 'Missing user id.');
    let u = this.db.get<UserRow>('SELECT * FROM users WHERE id = ?', [id]);
    let hops = 0;
    while (u?.merged_into && hops++ < 5) u = this.db.get<UserRow>('SELECT * FROM users WHERE id = ?', [u.merged_into]);
    if (!u) throw new ApiError(401, 'UNKNOWN_USER', 'Unknown user. Start again.');
    return u;
  }

  me(userId: string) {
    const u = this.user(userId);
    const now = this.now();
    const trip = this.activeTrip(u.id);
    const saved = this.db.all<Row>('SELECT * FROM saved_trips WHERE user_id = ? ORDER BY created_at DESC', [u.id]);
    const mine = this.db.all<Row>(
      `SELECT c.id, c.stop_id, c.created_at, c.water, c.lock, c.light, c.clean, s.name AS stop_name, s.corridor_id
         FROM checkins c JOIN stops s ON s.id = c.stop_id WHERE c.user_id = ? AND c.created_at <= ? ORDER BY c.created_at DESC`,
      [u.id, now],
    );
    const openVisit = trip
      ? this.db.get<Row>('SELECT * FROM visits WHERE trip_id = ? AND left_at IS NULL ORDER BY arrived_at DESC', [trip.id])
      : undefined;
    return {
      now,
      user: {
        id: u.id, name: u.name, verified: !!u.verified, phone: maskPhone(u.phone), trust: u.trust, persona: u.persona,
        prefs: u.prefs ? JSON.parse(u.prefs) : null,
      },
      trip: trip ? this.tripView(trip) : null,
      openVisit: openVisit ? { stopId: openVisit.stop_id as string, arrivedAt: openVisit.arrived_at as number } : null,
      savedTrips: saved.map((s) => ({
        id: s.id as string, corridorId: s.corridor_id as string, direction: s.direction as Direction,
        partyType: s.party_type as PartyType, womenSafety: !!s.women_safety, label: s.label as string, createdAt: s.created_at as number,
      })),
      stats: {
        checkins: mine.length,
        routeUnlocked: mine.length > 0,
        helped: this.helpedCount(u.id, mine.map((m) => ({ stopId: m.stop_id as string, at: m.created_at as number })), now),
        recent: mine.slice(0, 5).map((m) => ({ id: m.id as string, stopId: m.stop_id as string, stopName: m.stop_name as string, at: m.created_at as number })),
      },
    };
  }

  /**
   * Travellers "helped" = distinct other users who compared or picked a stop
   * within 24 h after one of your check-ins there.
   */
  helpedCount(userId: string, mine: { stopId: string; at: number }[], now: number): number {
    if (mine.length === 0) return 0;
    const from = Math.min(...mine.map((m) => m.at));
    const evs = this.db.all<EventRow>(
      "SELECT * FROM events WHERE name IN ('stops_compared','stop_selected') AND ts > ? AND ts <= ? AND user_id IS NOT NULL AND user_id != ?",
      [from, now, userId],
    );
    const helped = new Set<string>();
    for (const e of evs) {
      const props = JSON.parse(e.props);
      const ids: string[] = e.name === 'stop_selected' ? [e.stop_id as string] : props.stop_ids ?? [];
      if (mine.some((m) => ids.includes(m.stopId) && e.ts > m.at && e.ts <= m.at + DAY_MS)) helped.add(this.user(e.user_id).id);
    }
    helped.delete(userId);
    return helped.size;
  }

  // ------------------------------------------------------------------ OTP + stitching
  sendOtp(userId: string, rawPhone: string) {
    const u = this.user(userId);
    const phone = normalisePhone(rawPhone);
    if (!phone) throw new ApiError(400, 'BAD_PHONE', 'Enter a 10-digit Indian mobile number.');
    const id = newId('otp');
    this.db.run('INSERT INTO otp_requests(id, user_id, phone, code, created_at) VALUES (?,?,?,?,?)', [id, u.id, phone, DEMO_OTP, this.now()]);
    // No SMS is sent: this is a localhost prototype. The UI shows the fixed demo code.
    return { requestId: id, phone: maskPhone(phone), demoCode: DEMO_OTP };
  }

  verifyOtp(userId: string, requestId: string, code: string) {
    const u = this.user(userId);
    const req = this.db.get<Row>('SELECT * FROM otp_requests WHERE id = ? AND user_id = ?', [requestId, u.id]);
    if (!req) throw new ApiError(400, 'OTP_EXPIRED', 'That code request has expired. Ask for a new code.');
    if (req.verified_at) throw new ApiError(400, 'OTP_USED', 'That code was already used. Ask for a new code.');
    const attempts = (req.attempts as number) ?? 0;
    if (attempts >= 5) throw new ApiError(429, 'OTP_LOCKED', 'Too many wrong tries. Ask for a new code.');
    if (String(code).trim() !== req.code) {
      this.db.run('UPDATE otp_requests SET attempts = attempts + 1 WHERE id = ?', [requestId]);
      const left = 5 - (attempts + 1);
      throw new ApiError(400, 'OTP_WRONG', left > 0 ? `That code didn't match. ${left} ${left === 1 ? 'try' : 'tries'} left.` : 'Too many wrong tries. Ask for a new code.', { attemptsLeft: left });
    }
    const phone = req.phone as string;
    const existing = this.db.get<UserRow>('SELECT * FROM users WHERE phone = ? AND id != ? AND merged_into IS NULL', [phone, u.id]);
    let finalId = u.id;
    this.db.tx(() => {
      this.db.run('UPDATE otp_requests SET verified_at = ? WHERE id = ?', [this.now(), requestId]);
      if (existing) {
        // Returning user on a new device: stitch this anonymous session into their account.
        for (const t of ['trips', 'visits', 'picks', 'checkins', 'events', 'saved_trips', 'claims']) {
          this.db.run(`UPDATE ${t} SET user_id = ? WHERE user_id = ?`, [existing.id, u.id]);
        }
        // Only one active trip survives: keep the newest.
        const active = this.db.all<Row>("SELECT id FROM trips WHERE user_id = ? AND status = 'active' ORDER BY started_at DESC", [existing.id]);
        for (const t of active.slice(1)) this.db.run("UPDATE trips SET status = 'ended', ended_at = ? WHERE id = ?", [this.now(), t.id as string]);
        this.db.run('UPDATE users SET merged_into = ? WHERE id = ?', [existing.id, u.id]);
        finalId = existing.id;
      } else {
        this.db.run('UPDATE users SET phone = ?, verified = 1 WHERE id = ?', [phone, u.id]);
      }
    });
    this.log('otp_verified', { userId: finalId, props: { anon_id: u.id, stitched_into_existing: !!existing } });
    return { userId: finalId, stitched: !!existing };
  }

  // ------------------------------------------------------------------ trips
  activeTrip(userId: string): TripRow | undefined {
    return this.db.get<TripRow>("SELECT * FROM trips WHERE user_id = ? AND status = 'active' ORDER BY started_at DESC", [userId]);
  }

  private trip(userId: string, tripId: string): TripRow {
    const u = this.user(userId);
    const t = this.db.get<TripRow>('SELECT * FROM trips WHERE id = ?', [tripId]);
    if (!t || t.user_id !== u.id) throw new ApiError(404, 'NO_TRIP', 'Trip not found.');
    return t;
  }

  tripView(t: TripRow) {
    return {
      id: t.id, corridorId: t.corridor_id, direction: t.direction, partyType: t.party_type, womenSafety: !!t.women_safety,
      filter: JSON.parse(t.filter) as SafetyFilter, positionKm: t.position_km, pickedStopId: t.picked_stop_id,
      status: t.status, startedAt: t.started_at,
    };
  }

  startTrip(userId: string, body: { corridorId: string; direction: Direction; partyType: PartyType; womenSafety: boolean }) {
    const u = this.user(userId);
    const c = this.corridor(body.corridorId);
    if (body.direction !== 'up' && body.direction !== 'down') throw new ApiError(400, 'BAD_INPUT', 'Pick a direction.');
    const party = PARTY_TYPES.includes(body.partyType) ? body.partyType : 'solo';
    const filter: SafetyFilter = { ...DEFAULT_SAFETY_FILTER, enabled: !!body.womenSafety };
    const id = newId('trip');
    const start = body.direction === 'up' ? 0 : c.lengthKm;
    this.db.tx(() => {
      this.db.run("UPDATE trips SET status = 'ended', ended_at = ? WHERE user_id = ? AND status = 'active'", [this.now(), u.id]);
      this.db.run(
        `INSERT INTO trips(id, user_id, corridor_id, direction, party_type, women_safety, filter, position_km, status, started_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [id, u.id, c.id, body.direction, party, !!body.womenSafety, JSON.stringify(filter), start, 'active', this.now()],
      );
      this.db.run('UPDATE users SET prefs = ? WHERE id = ?', [JSON.stringify({ partyType: party, womenSafety: !!body.womenSafety }), u.id]);
    });
    this.log('trip_started', {
      userId: u.id, tripId: id,
      props: { corridor_id: c.id, direction: body.direction, party_type: party, women_safety: !!body.womenSafety, start_km: start },
    });
    return this.tripView(this.db.get<TripRow>('SELECT * FROM trips WHERE id = ?', [id])!);
  }

  updateTrip(userId: string, tripId: string, body: { filter?: Partial<SafetyFilter> }) {
    const t = this.trip(userId, tripId);
    if (body.filter) {
      const f = { ...JSON.parse(t.filter), ...body.filter } as SafetyFilter;
      this.db.run('UPDATE trips SET filter = ?, women_safety = ? WHERE id = ?', [JSON.stringify(f), f.enabled, t.id]);
    }
    return this.tripView(this.db.get<TripRow>('SELECT * FROM trips WHERE id = ?', [t.id])!);
  }

  endTrip(userId: string, tripId: string) {
    const t = this.trip(userId, tripId);
    this.db.run("UPDATE trips SET status = 'ended', ended_at = ? WHERE id = ?", [this.now(), t.id]);
    this.db.run('UPDATE visits SET left_at = ? WHERE trip_id = ? AND left_at IS NULL', [this.now(), t.id]);
    return { ok: true };
  }

  /**
   * The phone reports its position (on a laptop: the demo driving slider).
   * Entering a stop's 150 m geofence opens a visit and logs stop_reached;
   * leaving it (with 30 m of hysteresis) closes the visit.
   */
  reportPosition(userId: string, tripId: string, km: number) {
    const t = this.trip(userId, tripId);
    if (t.status !== 'active') throw new ApiError(409, 'TRIP_ENDED', 'This trip has ended.');
    const c = this.corridor(t.corridor_id);
    const posKm = Math.min(c.lengthKm, Math.max(0, Number(km) || 0));
    const pos = pointAtKm(c.waypoints, posKm);
    const now = this.now();
    this.db.run('UPDATE trips SET position_km = ? WHERE id = ?', [posKm, t.id]);

    const stops = this.db.all<StopRow>('SELECT * FROM stops WHERE corridor_id = ?', [c.id]);
    const reachable = stops.filter((s) => s.side === 'both' || s.side === t.direction);
    const dist = (s: StopRow) => haversineM(pos, { lat: s.lat, lng: s.lng });

    const open = this.db.all<Row>('SELECT * FROM visits WHERE trip_id = ? AND left_at IS NULL', [t.id]);
    for (const v of open) {
      const s = stops.find((x) => x.id === v.stop_id);
      if (!s || dist(s) > GEOFENCE_M + 30) this.db.run('UPDATE visits SET left_at = ? WHERE id = ?', [now, v.id as string]);
    }
    let nearest: StopRow | null = null;
    for (const s of reachable) if (dist(s) <= GEOFENCE_M && (!nearest || dist(s) < dist(nearest))) nearest = s;

    let visit = nearest ? this.db.get<Row>('SELECT * FROM visits WHERE trip_id = ? AND stop_id = ? AND left_at IS NULL', [t.id, nearest.id]) : undefined;
    let arrivedNow = false;
    if (nearest && !visit) {
      const wasPicked = t.picked_stop_id === nearest.id;
      const vid = newId('visit');
      this.db.run('INSERT INTO visits(id, user_id, trip_id, stop_id, arrived_at, was_picked) VALUES (?,?,?,?,?,?)', [
        vid, t.user_id, t.id, nearest.id, now, wasPicked,
      ]);
      if (wasPicked) this.db.run('UPDATE picks SET reached_at = ? WHERE trip_id = ? AND stop_id = ? AND reached_at IS NULL', [now, t.id, nearest.id]);
      this.log('stop_reached', {
        userId: t.user_id, tripId: t.id, stopId: nearest.id,
        props: { stop_id: nearest.id, was_picked: wasPicked, distance_m: Math.round(dist(nearest)) },
      });
      visit = this.db.get<Row>('SELECT * FROM visits WHERE id = ?', [vid]);
      arrivedNow = true;
    }
    return {
      positionKm: posKm,
      position: pos,
      visit: visit && nearest ? { stopId: nearest.id, arrivedAt: visit.arrived_at as number, distanceM: Math.round(dist(nearest)) } : null,
      arrivedNow,
    };
  }

  logCompare(userId: string, tripId: string, body: { stopIds: string[]; positionKm: number; filter: SafetyFilter; matches: number; noMatch: boolean }) {
    const t = this.trip(userId, tripId);
    this.log('stops_compared', {
      userId: t.user_id, tripId: t.id,
      props: {
        stop_ids: (body.stopIds ?? []).slice(0, 6), position_km: Math.round((body.positionKm ?? t.position_km) * 10) / 10,
        filter_on: !!body.filter?.enabled, filter: body.filter ?? null, matches: body.matches ?? 0, no_match: !!body.noMatch,
      },
    });
    return { ok: true };
  }

  // ------------------------------------------------------------------ picks
  pick(userId: string, body: { tripId: string; stopId: string; rank?: number | null }) {
    const t = this.trip(userId, body.tripId);
    const s = this.stop(body.stopId);
    const now = this.now();
    const fresh = s.score.lastCheckedAt !== null && now - s.score.lastCheckedAt < DAY_MS;

    // Time to choose = wall-clock time from the first comparison since the last pick (or trip start) to this pick.
    const lastPick = this.db.get<EventRow>("SELECT * FROM events WHERE trip_id = ? AND name = 'stop_selected' ORDER BY id DESC", [t.id]);
    const firstCompare = this.db.get<EventRow>(
      "SELECT * FROM events WHERE trip_id = ? AND name = 'stops_compared' AND id > ? ORDER BY id ASC",
      [t.id, lastPick?.id ?? 0],
    );
    const ttc = firstCompare ? Math.max(0, Date.now() - firstCompare.real_ts) : null;

    const id = newId('pick');
    this.db.run(
      `INSERT INTO picks(id, user_id, trip_id, stop_id, picked_at, rank, shown_overall, shown_confidence, last_checked_at, fresh, time_to_choose_ms)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [id, t.user_id, t.id, s.id, now, body.rank ?? null, s.score.overall, s.score.confidence, s.score.lastCheckedAt, fresh, ttc],
    );
    this.db.run('UPDATE trips SET picked_stop_id = ? WHERE id = ?', [s.id, t.id]);
    // Already standing at the stop you picked? Count it as reached.
    const here = this.db.get<Row>('SELECT * FROM visits WHERE trip_id = ? AND stop_id = ? AND left_at IS NULL', [t.id, s.id]);
    if (here) this.db.run('UPDATE picks SET reached_at = ? WHERE id = ?', [now, id]);
    this.log('stop_selected', {
      userId: t.user_id, tripId: t.id, stopId: s.id,
      props: {
        stop_id: s.id, rank: body.rank ?? null, overall: s.score.overall === null ? null : Math.round(s.score.overall * 10) / 10,
        confidence: s.score.confidence, last_checked_at: s.score.lastCheckedAt, fresh, time_to_choose_ms: ttc,
      },
    });
    return { pickId: id, mapsUrl: mapsDirectionsUrl(s.lat, s.lng), fresh, timeToChooseMs: ttc };
  }

  // ------------------------------------------------------------------ check-ins
  submitCheckin(
    userId: string,
    body: {
      tripId: string;
      stopId: string;
      answers: Answers;
      wentAlone?: boolean | null;
      idempotencyKey?: string;
      queued?: boolean;
      clientTs?: number;
      position?: LatLng;
      arrivedAt?: number;
    },
  ) {
    const u = this.user(userId);
    if (!u.verified) throw new ApiError(401, 'OTP_REQUIRED', 'Verify your phone number to post your first check-in.');

    if (body.idempotencyKey) {
      const prev = this.db.get<Row>('SELECT id FROM checkins WHERE idem_key = ?', [body.idempotencyKey]);
      if (prev) return { duplicateDelivery: true, checkinId: prev.id as string, ...this.afterState(u.id, body.stopId) };
    }

    const err = validateAnswers(body.answers);
    if (err) throw new ApiError(400, 'BAD_ANSWERS', err);
    const t = this.trip(u.id, body.tripId);
    const stopRow = this.db.get<StopRow>('SELECT * FROM stops WHERE id = ?', [body.stopId]);
    if (!stopRow || stopRow.corridor_id !== t.corridor_id) throw new ApiError(404, 'NOT_FOUND', 'Unknown stop on this route.');

    const now = this.now();
    let at = now;
    if (body.queued && typeof body.clientTs === 'number') {
      if (body.clientTs > now + 60_000) throw new ApiError(400, 'BAD_TIME', 'Check-in time is in the future.');
      if (now - body.clientTs > MAX_QUEUE_AGE_MS) throw new ApiError(410, 'QUEUE_TOO_OLD', 'This saved check-in is more than 24 hours old, so we discarded it.');
      at = Math.min(now, body.clientTs);
    }

    // Where was the traveller? Online: the server's last known position. Offline-queued: the position the phone saved.
    const c = this.corridor(t.corridor_id);
    const serverPos = pointAtKm(c.waypoints, t.position_km);
    const pos = body.queued && body.position ? body.position : serverPos;
    const distanceM = haversineM(pos, { lat: stopRow.lat, lng: stopRow.lng });

    const visit = this.db.get<Row>(
      'SELECT * FROM visits WHERE user_id = ? AND stop_id = ? AND arrived_at <= ? AND (left_at IS NULL OR left_at >= ?) ORDER BY arrived_at DESC',
      [u.id, stopRow.id, at, at],
    );
    const arrivedAt = (visit?.arrived_at as number | undefined) ?? (body.queued && typeof body.arrivedAt === 'number' ? body.arrivedAt : null);

    const near = this.db.get<Row>(
      'SELECT MAX(created_at) AS last FROM checkins WHERE user_id = ? AND stop_id = ? AND created_at > ? AND created_at < ?',
      [u.id, stopRow.id, at - COOLDOWN_MS, at + COOLDOWN_MS],
    );
    const eligibility = checkEligibility({
      distanceM, arrivedAt, at, lastCheckinAt: (near?.last as number | null) ?? null, isOwner: stopRow.owner_user_id === u.id,
    });
    if (!eligibility.ok) {
      const { ok: _ok, code, message, ...extra } = eligibility;
      throw new ApiError(code === 'OWNER' ? 403 : 409, code, message, { ...extra, distanceM: Math.round(distanceM) });
    }

    const before = this.stop(stopRow.id, now);
    const shownAt = at === now ? before : this.stop(stopRow.id, at);
    const answers: Answers = {
      water: body.answers.water, lock: body.answers.lock, light: body.answers.light, clean: body.answers.clean, access: body.answers.access,
    };

    // Trust: compare with other travellers' check-ins in the 12 h before this one. Safety reports are exempt.
    const others = this.scoredCheckins('c.stop_id = ? AND c.user_id != ?', [stopRow.id, u.id], at).get(stopRow.id) ?? [];
    const consensus = consensusOf(others, at);
    const cmp = compareAnswers(answers, consensus, { exemptSafetyReports: true });
    const trust = nextTrust(u.trust, cmp);

    const mismatch = mismatchAgainstShown(answers, shownAt.score.attrs);
    const pullReason = womenSafePullReason(shownAt.womenSafeTag, answers);
    const flags: string[] = [];
    if (mismatch.length >= 3) flags.push(`Contradicts ${mismatch.length} of 4 recent signals`);
    if (trust.trust < 0.5) flags.push(`Low-trust checker (${trust.trust.toFixed(2)})`);
    if (pullReason) flags.push('Safety report at a women-safe stop (re-audit opened)');

    const isFirst = !this.db.get('SELECT 1 FROM checkins WHERE user_id = ? LIMIT 1', [u.id]);
    const id = newId('ck');
    const wentAlone = body.wentAlone === true ? 1 : body.wentAlone === false ? 0 : null;

    this.db.tx(() => {
      this.db.run(
        `INSERT INTO checkins(id, stop_id, user_id, trip_id, visit_id, created_at, synced_at, water, lock, light, clean, access,
           went_alone, mismatch, mismatch_attrs, trust_outcome, flagged, flag_reason, queued, idem_key)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          id, stopRow.id, u.id, t.id, (visit?.id as string) ?? null, at, now, answers.water, answers.lock, answers.light, answers.clean,
          answers.access, wentAlone, mismatch.length > 0, JSON.stringify(mismatch), trust.outcome, flags.length > 0,
          flags.join(' · ') || null, !!body.queued, body.idempotencyKey ?? null,
        ],
      );
      this.db.run('UPDATE users SET trust = ? WHERE id = ?', [trust.trust, u.id]);
      if (pullReason) {
        this.db.run('UPDATE stops SET reaudit_open = 1 WHERE id = ?', [stopRow.id]);
        this.db.run('INSERT INTO reaudits(id, stop_id, checkin_id, reason, opened_at) VALUES (?,?,?,?,?)', [newId('ra'), stopRow.id, id, pullReason, now]);
      }
    });

    this.log('checkin_submitted', {
      userId: u.id, tripId: t.id, stopId: stopRow.id,
      props: {
        stop_id: stopRow.id, answers, went_alone: wentAlone === null ? null : wentAlone === 1, mismatch: mismatch.length > 0,
        mismatch_attrs: mismatch, trust_before: u.trust, trust_after: trust.trust, trust_outcome: trust.outcome,
        queued: !!body.queued, delay_s: Math.round((now - at) / 1000), first_checkin: isFirst, tag_pulled: !!pullReason,
      },
    });

    const after = this.stop(stopRow.id, now);
    return {
      checkinId: id,
      before: before.score,
      after: after.score,
      stop: after,
      trust: { before: u.trust, after: trust.trust, outcome: trust.outcome },
      mismatch,
      tagPulled: pullReason,
      firstCheckin: isFirst,
      queued: !!body.queued,
    };
  }

  private afterState(userId: string, stopId: string) {
    const s = this.stop(stopId);
    return { before: s.score, after: s.score, stop: s, trust: { before: this.user(userId).trust, after: this.user(userId).trust, outcome: 'neutral' }, mismatch: [], tagPulled: null, firstCheckin: false, queued: true };
  }

  // ------------------------------------------------------------------ share, claims, saved trips
  logShare(userId: string, body: { tripId?: string; stopId: string }) {
    const u = this.user(userId);
    this.stop(body.stopId);
    this.log('plan_shared', { userId: u.id, tripId: body.tripId ?? null, stopId: body.stopId, props: { stop_id: body.stopId, channel: 'whatsapp' } });
    return { ok: true };
  }

  claim(userId: string | null, body: { stopId: string; ownerName: string; phone: string; role: string; note?: string }) {
    this.stop(body.stopId);
    const name = String(body.ownerName ?? '').trim();
    if (name.length < 2) throw new ApiError(400, 'BAD_INPUT', 'Enter your name.');
    if (!normalisePhone(body.phone)) throw new ApiError(400, 'BAD_PHONE', 'Enter a 10-digit Indian mobile number.');
    const role = ['owner', 'manager', 'staff'].includes(body.role) ? body.role : 'owner';
    const uid = userId ? this.user(userId).id : null;
    this.db.run('INSERT INTO claims(id, stop_id, user_id, owner_name, phone, role, note, created_at) VALUES (?,?,?,?,?,?,?,?)', [
      newId('cl'), body.stopId, uid, name, normalisePhone(body.phone)!, role, String(body.note ?? '').slice(0, 300), this.now(),
    ]);
    this.log('stop_claimed', { userId: uid, stopId: body.stopId, props: { stop_id: body.stopId, role } });
    return { ok: true };
  }

  saveTrip(userId: string, body: { corridorId: string; direction: Direction; partyType: PartyType; womenSafety: boolean; label?: string }) {
    const u = this.user(userId);
    const c = this.corridor(body.corridorId);
    const label = body.label || (body.direction === 'up' ? `${c.fromName} → ${c.toName}` : `${c.toName} → ${c.fromName}`);
    const dup = this.db.get<Row>('SELECT id FROM saved_trips WHERE user_id = ? AND corridor_id = ? AND direction = ?', [u.id, c.id, body.direction]);
    if (dup) return { id: dup.id as string, existed: true };
    const id = newId('st');
    this.db.run('INSERT INTO saved_trips(id, user_id, corridor_id, direction, party_type, women_safety, label, created_at) VALUES (?,?,?,?,?,?,?,?)', [
      id, u.id, c.id, body.direction, body.partyType ?? 'solo', !!body.womenSafety, label, this.now(),
    ]);
    this.log('return_trip_saved', { userId: u.id, props: { corridor_id: c.id, direction: body.direction } });
    return { id, existed: false };
  }

  deleteSavedTrip(userId: string, id: string) {
    const u = this.user(userId);
    this.db.run('DELETE FROM saved_trips WHERE id = ? AND user_id = ?', [id, u.id]);
    return { ok: true };
  }

  // ------------------------------------------------------------------ admin
  events(opts: { after?: number; limit?: number; scope?: string }) {
    const limit = Math.min(500, Math.max(1, opts.limit ?? 80));
    const where = [`id > ?`];
    const params: (number | string)[] = [opts.after ?? 0];
    if (opts.scope === 'live') where.push('is_seed = 0');
    const rows = this.db.all<EventRow>(`SELECT * FROM events WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ?`, [...params, limit]);
    return rows.map((e) => ({ ...e, props: JSON.parse(e.props), is_seed: !!e.is_seed }));
  }

  eventsCsv(): string {
    const rows = this.db.all<EventRow>('SELECT * FROM events ORDER BY id');
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = ['id', 'name', 'demo_time_iso', 'real_time_iso', 'user_id', 'trip_id', 'stop_id', 'is_seed', 'props_json'];
    const lines = rows.map((e) =>
      [e.id, e.name, new Date(e.ts).toISOString(), new Date(e.real_ts).toISOString(), e.user_id, e.trip_id, e.stop_id, e.is_seed ? 1 : 0, e.props]
        .map(esc)
        .join(','),
    );
    return [header.join(','), ...lines].join('\n') + '\n';
  }

  metrics(scope: 'all' | 'live' = 'all') {
    const rows = this.db.all<EventRow>(`SELECT * FROM events ${scope === 'live' ? 'WHERE is_seed = 0' : ''} ORDER BY ts, id`);
    const evs = rows.map((e) => ({ ...e, p: JSON.parse(e.props) as Record<string, unknown> }));
    const count = (n: string) => evs.filter((e) => e.name === n).length;
    const byTrip = new Map<string, typeof evs>();
    for (const e of evs) {
      if (!e.trip_id) continue;
      if (!byTrip.has(e.trip_id)) byTrip.set(e.trip_id, []);
      byTrip.get(e.trip_id)!.push(e);
    }

    // North Star: picks that were reached, where the stop had a check < 24 h old when picked.
    let confident = 0;
    let picksTotal = 0;
    let picksFresh = 0;
    let firstPickTrips = 0;
    let firstPickHits = 0;
    for (const list of byTrip.values()) {
      const sel = list.filter((e) => e.name === 'stop_selected');
      picksTotal += sel.length;
      for (const s of sel) {
        if (s.p.fresh) picksFresh++;
        const reached = list.some((e) => e.name === 'stop_reached' && e.stop_id === s.stop_id && (e.ts > s.ts || (e.ts === s.ts && e.id > s.id)));
        if (reached && s.p.fresh) confident++;
      }
      if (sel.length > 0) {
        firstPickTrips++;
        const first = sel[0];
        const afterFirst = list.filter((e) => e.ts > first.ts || (e.ts === first.ts && e.id > first.id));
        const firstReach = afterFirst.find((e) => e.name === 'stop_reached');
        if (firstReach && firstReach.stop_id === first.stop_id) {
          // switching to a different stop before arriving counts against the first pick
          const rePicked = afterFirst.some(
            (e) => e.name === 'stop_selected' && e.stop_id !== first.stop_id && (e.ts < firstReach.ts || (e.ts === firstReach.ts && e.id < firstReach.id)),
          );
          if (!rePicked) firstPickHits++;
        }
      }
    }

    const checkins = evs.filter((e) => e.name === 'checkin_submitted');
    const answeredAlone = checkins.filter((e) => e.p.went_alone === true || e.p.went_alone === false);
    const soloYes = answeredAlone.filter((e) => e.p.went_alone === true).length;
    const mismatches = checkins.filter((e) => e.p.mismatch === true).length;
    const visits = count('stop_reached');
    const ttc = evs
      .filter((e) => e.name === 'stop_selected' && typeof e.p.time_to_choose_ms === 'number')
      .map((e) => e.p.time_to_choose_ms as number)
      .sort((a, b) => a - b);
    const median = ttc.length === 0 ? null : ttc.length % 2 ? ttc[(ttc.length - 1) / 2] : (ttc[ttc.length / 2 - 1] + ttc[ttc.length / 2]) / 2;
    const tripsStarted = count('trip_started');
    const rate = (n: number, d: number) => (d === 0 ? null : n / d);
    // Funnel: of the trips that started within this scope, how many reached each step.
    const startedTrips = new Set(evs.filter((e) => e.name === 'trip_started' && e.trip_id).map((e) => e.trip_id));
    const distinctTrips = (n: string) => new Set(evs.filter((e) => e.name === n && e.trip_id && startedTrips.has(e.trip_id)).map((e) => e.trip_id)).size;

    return {
      scope,
      now: this.now(),
      northStar: { confidentStops: confident, perTrip: rate(confident, tripsStarted), picks: picksTotal },
      firstPickRate: { value: rate(firstPickHits, firstPickTrips), n: firstPickTrips },
      soloEntryRate: { value: rate(soloYes, answeredAlone.length), n: answeredAlone.length },
      checkinRatePerVisit: { value: rate(checkins.length, visits), checkins: checkins.length, visits },
      mismatchRate: { value: rate(mismatches, checkins.length), n: checkins.length },
      medianTimeToChooseMs: { value: median, under60s: rate(ttc.filter((x) => x < 60_000).length, ttc.length), n: ttc.length },
      freshAtPick: { value: rate(picksFresh, picksTotal), n: picksTotal },
      funnel: [
        { step: 'trip_started', trips: tripsStarted },
        { step: 'stops_compared', trips: distinctTrips('stops_compared') },
        { step: 'stop_selected', trips: distinctTrips('stop_selected') },
        { step: 'stop_reached', trips: distinctTrips('stop_reached') },
        { step: 'checkin_submitted', trips: distinctTrips('checkin_submitted') },
        { step: 'plan_shared', trips: distinctTrips('plan_shared') },
      ],
      counts: Object.fromEntries(
        ['trip_started', 'stops_compared', 'stop_selected', 'stop_reached', 'checkin_submitted', 'plan_shared', 'stop_claimed'].map((n) => [n, count(n)]),
      ),
    };
  }

  moderation() {
    const flagged = this.db.all<Row>(
      `SELECT c.id, c.stop_id, s.name AS stop_name, c.user_id, u.trust, c.created_at, c.water, c.lock, c.light, c.clean, c.access,
              c.flag_reason, c.is_seed
         FROM checkins c JOIN stops s ON s.id = c.stop_id JOIN users u ON u.id = c.user_id
        WHERE c.flagged = 1 AND c.created_at <= ? ORDER BY c.created_at DESC LIMIT 50`,
      [this.now()],
    );
    const reaudits = this.db.all<Row>(
      `SELECT r.*, s.name AS stop_name FROM reaudits r JOIN stops s ON s.id = r.stop_id ORDER BY r.resolved_at IS NOT NULL, r.opened_at DESC LIMIT 30`,
    );
    const claims = this.db.all<Row>(
      `SELECT c.*, s.name AS stop_name FROM claims c JOIN stops s ON s.id = c.stop_id ORDER BY c.created_at DESC LIMIT 30`,
    );
    return { flagged, reaudits, claims };
  }

  resolveReaudit(id: string, outcome: 'passed' | 'failed') {
    const r = this.db.get<Row>('SELECT * FROM reaudits WHERE id = ?', [id]);
    if (!r) throw new ApiError(404, 'NOT_FOUND', 'Unknown re-audit.');
    this.db.tx(() => {
      this.db.run('UPDATE reaudits SET resolved_at = ?, outcome = ? WHERE id = ?', [this.now(), outcome, id]);
      const stillOpen = this.db.get('SELECT 1 FROM reaudits WHERE stop_id = ? AND resolved_at IS NULL', [r.stop_id as string]);
      if (!stillOpen) this.db.run('UPDATE stops SET reaudit_open = 0 WHERE id = ?', [r.stop_id as string]);
      if (outcome === 'failed') this.db.run('UPDATE stops SET women_safe_verified = 0 WHERE id = ?', [r.stop_id as string]);
    });
    return { ok: true };
  }
}
