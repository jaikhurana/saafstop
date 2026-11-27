// Deterministic seed: every "reset to seed" produces exactly the same data,
// anchored to today at 4:30 PM IST on the demo clock.
import type { Clock } from './clock';
import { todayAtIST } from './clock';
import type { DB } from './db';
import { CORRIDORS, DEMO_START_IST, PERSONAS, STOPS, type StopSeed } from './seedData';
import { offsetPoint, pointAtKm } from '../shared/geo';
import { HOUR_MS, MINUTE_MS, istHour, isNight, mismatchAgainstShown, scoreStop } from '../shared/scoring';
import type { Access, Direction, ScoredCheckin } from '../shared/types';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SeedCheckin extends ScoredCheckin {
  id: string;
  stopId: string;
  userId: string;
  wentAlone: number | null;
  flagged?: string;
  tripId?: string;
  mismatch?: string[];
}

export const STOP_OFFSET_M = 35; // stops sit 35 m off the carriageway

export function seedDatabase(db: DB, clock: Clock, opts: { anchor?: number } = {}): { anchor: number } {
  const realNow = Date.now();
  const anchor = opts.anchor ?? todayAtIST(DEMO_START_IST.hour, DEMO_START_IST.minute, realNow);
  const realOf = (demoTs: number) => demoTs - anchor + realNow;
  const rnd = mulberry32(20261127);
  const between = (a: number, b: number) => a + (b - a) * rnd();
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
  let seq = 0;
  const id = (p: string) => `${p}_seed${(++seq).toString(36).padStart(4, '0')}`;

  db.wipe();

  db.tx(() => {
    db.run("INSERT INTO settings(key, value) VALUES('demo_start', ?)", [String(anchor)]);

    // ------------------------------------------------------------ corridors & stops
    CORRIDORS.forEach((c, i) => {
      const length = c.waypoints[c.waypoints.length - 1].km;
      db.run(
        'INSERT INTO corridors(id, name, highway, from_name, to_name, length_km, avg_speed_kmh, waypoints, sort) VALUES (?,?,?,?,?,?,?,?,?)',
        [c.id, c.name, c.highway, c.fromName, c.toName, length, c.avgSpeedKmh, JSON.stringify(c.waypoints), i],
      );
    });
    for (const s of STOPS) {
      const corridor = CORRIDORS.find((c) => c.id === s.corridorId)!;
      const p = offsetPoint(pointAtKm(corridor.waypoints, s.km), 90, STOP_OFFSET_M);
      db.run(
        `INSERT INTO stops(id, corridor_id, name, kind, food_type, landmark, km, lat, lng, side, toilet_type, listed_access,
          paid_fee, has_attendant, has_womens_washroom, women_safe_verified, owner_user_id, open_hours)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [
          s.id, s.corridorId, s.name, s.kind, s.foodType, s.landmark, s.km, p.lat, p.lng, s.side, s.toiletType,
          s.listedAccess, s.paidFee ?? null, s.hasAttendant, s.hasWomensWashroom, s.womenSafeVerified,
          s.id === 'm05' ? PERSONAS.owner.id : null, s.openHours,
        ],
      );
    }

    // ------------------------------------------------------------ users
    const trust = new Map<string, number>();
    const travellers: string[] = [];
    for (let i = 1; i <= 48; i++) {
      const uid = `u_t${String(i).padStart(2, '0')}`;
      const t = i % 11 === 0 ? 0.65 : Math.round(between(0.85, 1.45) * 100) / 100;
      trust.set(uid, t);
      travellers.push(uid);
      db.run('INSERT INTO users(id, name, phone, verified, trust, created_at, is_seed) VALUES (?,?,?,?,?,?,1)', [
        uid, `Traveller ${i}`, `+9198000${String(10000 + i)}`, 1, t, anchor - 40 * 24 * HOUR_MS,
      ]);
    }
    const spam = 'u_spam';
    trust.set(spam, 0.3);
    db.run('INSERT INTO users(id, name, phone, verified, trust, created_at, is_seed) VALUES (?,?,?,?,?,?,1)', [
      spam, 'Traveller 99', '+919800099999', 1, 0.3, anchor - 10 * 24 * HOUR_MS,
    ]);

    const ria = PERSONAS.ria;
    trust.set(ria.id, 1.25);
    db.run('INSERT INTO users(id, name, phone, verified, trust, persona, prefs, created_at) VALUES (?,?,?,?,?,?,?,?)', [
      ria.id, ria.name, ria.phone, 1, 1.25, 'ria',
      JSON.stringify({ partyType: 'family', womenSafety: false }), anchor - 20 * 24 * HOUR_MS,
    ]);
    db.run('INSERT INTO users(id, name, phone, verified, trust, persona, prefs, created_at) VALUES (?,?,?,?,?,?,?,?)', [
      PERSONAS.ananya.id, PERSONAS.ananya.name, null, 0, 1.0, 'ananya',
      JSON.stringify({ partyType: 'friends', womenSafety: true }), anchor - 5 * HOUR_MS,
    ]);
    trust.set(PERSONAS.owner.id, 1.0);
    db.run('INSERT INTO users(id, name, phone, verified, trust, persona, prefs, created_at) VALUES (?,?,?,?,?,?,?,?)', [
      PERSONAS.owner.id, PERSONAS.owner.name, PERSONAS.owner.phone, 1, 1.0, 'owner',
      JSON.stringify({ partyType: 'solo', womenSafety: false }), anchor - 60 * 24 * HOUR_MS,
    ]);

    // ------------------------------------------------------------ check-ins
    const checkins: SeedCheckin[] = [];
    const byStop = new Map<string, SeedCheckin[]>();
    const weighted = (w: Partial<Record<Access, number>>): Access => {
      const entries = Object.entries(w) as [Access, number][];
      const total = entries.reduce((s, [, v]) => s + v, 0);
      let r = rnd() * total;
      for (const [k, v] of entries) {
        r -= v;
        if (r <= 0) return k;
      }
      return entries[0][0];
    };
    const freeUser = (stopId: string, at: number): string => {
      const list = byStop.get(stopId) ?? [];
      for (let tries = 0; tries < 50; tries++) {
        const u = pick(travellers);
        if (!list.some((c) => c.userId === u && Math.abs(c.at - at) < 6 * HOUR_MS)) return u;
      }
      return travellers[0];
    };
    const add = (c: SeedCheckin) => {
      checkins.push(c);
      if (!byStop.has(c.stopId)) byStop.set(c.stopId, []);
      byStop.get(c.stopId)!.push(c);
    };
    const hash = (str: string) => {
      let h = 2166136261;
      for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
      return h >>> 0;
    };
    const dayTime = (fromH: number, toH: number, night: boolean, r: () => number = rnd): number => {
      for (let i = 0; i < 40; i++) {
        const t = anchor - (fromH + (toH - fromH) * r()) * HOUR_MS;
        const h = istHour(t);
        if (night ? h >= 19 && h <= 22 : h >= 6 && h <= 22) return Math.round(t / MINUTE_MS) * MINUTE_MS;
      }
      return anchor - fromH * HOUR_MS;
    };
    type Vals = { water: number; lock: number; light: number; clean: number };
    const typical = (q: number[]): Vals => ({
      water: q[0] >= 0.5 ? 1 : 0,
      lock: q[1] >= 0.5 ? 1 : 0,
      light: q[2] >= 0.75 ? 1 : q[2] >= 0.4 ? 0.5 : 0,
      clean: q[3] >= 0.75 ? 1 : q[3] >= 0.4 ? 0.5 : 0,
    });

    for (const s of STOPS) {
      // Each stop has its own random stream, so tuning one stop never reshuffles the others.
      const r = mulberry32(hash(s.id));
      const three = (p: number) => (r() < p ? 1 : r() < 0.65 ? 0.5 : 0);
      const sample = (q: number[]): Vals => ({ water: r() < q[0] ? 1 : 0, lock: r() < q[1] ? 1 : 0, light: three(q[2]), clean: three(q[3]) });
      const times: number[] = s.profile.recentMin.map((m) => anchor - m * MINUTE_MS);
      const fromH = Math.max(24.5, s.profile.olderFromH ?? 24.5);
      const n = Math.round(s.profile.olderPerDay * ((96 - fromH) / 24));
      for (let i = 0; i < n; i++) times.push(dayTime(fromH, 96, r() < (s.profile.nightShare ?? 0), r));
      times.sort((a, b) => a - b);
      let prev: { vals: Vals; night: boolean } | null = null;
      const lastIdx = (wantNight: boolean) => times.reduce((acc, t, i) => (isNight(t) === wantNight ? i : acc), -1);
      const lastDay = lastIdx(false);
      const lastNight = lastIdx(true);
      times.forEach((at, i) => {
        const night = !!s.profile.night && isNight(at);
        const q = night ? s.profile.night! : s.profile.day;
        let vals: Vals;
        if (i === times.length - 1) {
          vals = { ...typical(q), ...(s.profile.latest ?? {}) }; // newest check reflects the stop's usual state
        } else if (i === lastDay || i === lastNight) {
          vals = typical(q); // so do the newest day and after-dark checks
        } else if (prev && prev.night === night && r() < 0.6) {
          vals = { ...prev.vals }; // conditions persist for a while
        } else {
          vals = sample(q);
        }
        prev = { vals, night };
        const u = freeUser(s.id, at);
        const a = r();
        add({
          id: id('ck'), stopId: s.id, userId: u, at, trust: trust.get(u) ?? 1, ...vals,
          access: weighted(s.profile.access), wentAlone: a < 0.35 ? 1 : a < 0.75 ? 0 : null,
        });
      });
    }

    // Ria's own past check-ins (she is a returning, trusted user)
    const stopById = new Map(STOPS.map((s) => [s.id, s]));
    for (const [stopId, hoursAgo] of [['d02', 74], ['d09', 50], ['m03', 28]] as const) {
      const s = stopById.get(stopId)!;
      add({
        id: id('ck'), stopId, userId: ria.id, at: anchor - hoursAgo * HOUR_MS, trust: 1.25,
        water: 1, lock: 1, light: 1, clean: stopId === 'd09' ? 0.5 : 1, access: weighted(s.profile.access), wentAlone: 0,
      });
    }
    // A low-trust checker whose reports contradict everyone (shows up in moderation)
    for (const [stopId, hoursAgo] of [['d02', 30], ['m03', 33], ['d09', 36]] as const) {
      add({
        id: id('ck'), stopId, userId: spam, at: anchor - hoursAgo * HOUR_MS, trust: 0.3,
        water: 0, lock: 0, light: 0, clean: 0, access: 'paid', wentAlone: null,
        flagged: 'Contradicts 4 of 4 recent signals · low-trust checker (0.30)',
      });
    }

    // What the app would have shown just before each check-in -> mismatch flag
    for (const list of byStop.values()) {
      list.sort((a, b) => a.at - b.at);
      list.forEach((c, i) => {
        const shown = scoreStop(list.slice(0, i), c.at).attrs;
        c.mismatch = mismatchAgainstShown(c, shown);
      });
    }

    // ------------------------------------------------------------ telemetry history
    const corridorOf = (s: StopSeed) => CORRIDORS.find((c) => c.id === s.corridorId)!;
    const lengthOf = (cid: string) => {
      const c = CORRIDORS.find((x) => x.id === cid)!;
      return c.waypoints[c.waypoints.length - 1].km;
    };
    const ev = (name: string, ts: number, userId: string | null, tripId: string | null, stopId: string | null, props: object) => {
      db.run('INSERT INTO events(name, user_id, trip_id, stop_id, props, ts, real_ts, is_seed) VALUES (?,?,?,?,?,?,?,1)', [
        name, userId, tripId, stopId, JSON.stringify(props), Math.round(ts), Math.round(realOf(ts)),
      ]);
    };
    const reachable = (s: StopSeed, d: Direction) => s.side === 'both' || s.side === d;
    const orderedStops = (cid: string, d: Direction) =>
      STOPS.filter((s) => s.corridorId === cid && reachable(s, d)).sort((a, b) => (d === 'up' ? a.km - b.km : b.km - a.km));
    const shownAt = (stopId: string, at: number) => scoreStop((byStop.get(stopId) ?? []).filter((c) => c.at < at), at);

    interface Story {
      user: string;
      target: StopSeed;
      reachAt: number;
      checkin?: SeedCheckin;
      reached?: boolean;
      detourFirst?: boolean;
      shared?: boolean;
    }
    const tellStory = (st: Story) => {
      const s = st.target;
      const c = corridorOf(s);
      const d: Direction = s.side === 'both' ? (rnd() < 0.5 ? 'up' : 'down') : (s.side as Direction);
      const list = orderedStops(s.corridorId, d);
      const idx = list.findIndex((x) => x.id === s.id);
      const rankR = rnd();
      const rank = Math.min(idx + 1, rankR < 0.58 ? 1 : rankR < 0.88 ? 2 : 3);
      const prev = list[idx - rank];
      const length = lengthOf(s.corridorId);
      const pos = prev ? prev.km + (d === 'up' ? 1 : -1) : d === 'up' ? 0 : length;
      const compared = list.slice(idx - rank + 1, idx - rank + 4).map((x) => x.id);
      const distKm = Math.abs(s.km - pos);
      const ttc = Math.round((rnd() < 0.7 ? between(14, 58) : between(60, 150)) * 1000);
      const selectAt = st.reachAt - (distKm / c.avgSpeedKmh) * HOUR_MS;
      const compareAt = selectAt - ttc;
      const startAt = compareAt - between(2, 30) * MINUTE_MS;
      const tripId = id('trip');
      const shown = shownAt(s.id, selectAt);
      const fresh = shown.lastCheckedAt !== null && selectAt - shown.lastCheckedAt < 24 * HOUR_MS;
      ev('trip_started', startAt, st.user, tripId, null, {
        corridor_id: s.corridorId, direction: d, party_type: pick(['solo', 'couple', 'family', 'friends', 'elders']),
        women_safety: rnd() < 0.35, start_km: Math.round(pos),
      });
      ev('stops_compared', compareAt, st.user, tripId, null, {
        stop_ids: compared, position_km: Math.round(pos * 10) / 10, filter_on: false, matches: compared.length, no_match: false,
      });
      ev('stop_selected', selectAt, st.user, tripId, s.id, {
        stop_id: s.id, rank, overall: shown.overall === null ? null : Math.round(shown.overall * 10) / 10,
        confidence: shown.confidence, last_checked_at: shown.lastCheckedAt, fresh, time_to_choose_ms: ttc,
      });
      if (st.shared) ev('plan_shared', selectAt + between(10, 60) * 1000, st.user, tripId, s.id, { stop_id: s.id, channel: 'whatsapp' });
      if (st.detourFirst && prev) {
        ev('stop_reached', selectAt + 0.5 * (st.reachAt - selectAt), st.user, tripId, prev.id, { stop_id: prev.id, was_picked: false });
      }
      if (st.reached !== false) {
        ev('stop_reached', st.reachAt, st.user, tripId, s.id, { stop_id: s.id, was_picked: true });
      }
      if (st.checkin) {
        const ck = st.checkin;
        ck.tripId = tripId;
        ev('checkin_submitted', ck.at, st.user, tripId, s.id, {
          stop_id: s.id,
          answers: { water: ck.water, lock: ck.lock, light: ck.light, clean: ck.clean, access: ck.access },
          went_alone: ck.wentAlone === null ? null : ck.wentAlone === 1,
          mismatch: (ck.mismatch ?? []).length > 0, mismatch_attrs: ck.mismatch ?? [], queued: false,
        });
      }
    };

    // Trips around a share of the seeded check-ins (so every checkin_submitted event is a real row)
    const eligible = checkins.filter((c) => c.userId.startsWith('u_t') && anchor - c.at > 30 * MINUTE_MS);
    for (const c of eligible) {
      if (rnd() > 0.3) continue;
      tellStory({ user: c.userId, target: stopById.get(c.stopId)!, reachAt: c.at - between(3, 9) * MINUTE_MS, checkin: c, shared: rnd() < 0.25 });
    }
    // Trips that reached a stop without checking in, detoured first, or never arrived
    for (let i = 0; i < 46; i++) {
      const target = pick(STOPS);
      const r = rnd();
      tellStory({
        user: pick(travellers), target, reachAt: dayTime(1, 95, false),
        reached: r > 0.14, detourFirst: r > 0.14 && r < 0.26, shared: rnd() < 0.2,
      });
    }
    // Travellers who compared or picked a stop soon after one of Ria's check-ins ("helped" counter)
    for (const c of checkins.filter((x) => x.userId === ria.id)) {
      for (let i = 0; i < 4; i++) {
        tellStory({ user: travellers[(i * 11 + Math.floor(c.at / HOUR_MS)) % travellers.length], target: stopById.get(c.stopId)!, reachAt: c.at + between(1, 20) * HOUR_MS, reached: true });
      }
    }

    for (const c of checkins) {
      if (c.at > anchor) continue;
      db.run(
        `INSERT INTO checkins(id, stop_id, user_id, trip_id, created_at, synced_at, water, lock, light, clean, access,
           went_alone, mismatch, mismatch_attrs, trust_outcome, flagged, flag_reason, is_seed)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)`,
        [
          c.id, c.stopId, c.userId, c.tripId ?? null, c.at, c.at, c.water, c.lock, c.light, c.clean, c.access,
          c.wentAlone, (c.mismatch ?? []).length > 0, JSON.stringify(c.mismatch ?? []), 'neutral', !!c.flagged, c.flagged ?? null,
        ],
      );
    }

    // ------------------------------------------------------------ personas' state
    db.run(
      'INSERT INTO saved_trips(id, user_id, corridor_id, direction, party_type, women_safety, label, created_at) VALUES (?,?,?,?,?,?,?,?)',
      [id('st'), ria.id, 'nh44', 'down', 'family', 0, 'Sunday return', anchor - 50 * HOUR_MS],
    );
    const ananyaFilter = { enabled: true, lock: true, light: true, attendant: false, womensWashroom: true };
    db.run(
      `INSERT INTO trips(id, user_id, corridor_id, direction, party_type, women_safety, filter, position_km, status, started_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      ['trip_ananya', PERSONAS.ananya.id, 'chd-manali', 'up', 'friends', 1, JSON.stringify(ananyaFilter), 178, 'active', anchor - 4.5 * HOUR_MS],
    );
    db.run(
      `INSERT INTO trips(id, user_id, corridor_id, direction, party_type, women_safety, filter, position_km, status, started_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      ['trip_owner', PERSONAS.owner.id, 'chd-manali', 'up', 'solo', 0, JSON.stringify({ ...ananyaFilter, enabled: false }), 110, 'active', anchor - 3 * HOUR_MS],
    );

    // One owner who registered interest in claiming a stop (stub)
    db.run('INSERT INTO claims(id, stop_id, user_id, owner_name, phone, role, note, created_at) VALUES (?,?,?,?,?,?,?,?)', [
      id('cl'), 'd06', null, 'Harpreet S.', '+91 98xxxxxx21', 'owner', 'Want to show we cleaned the washroom', anchor - 30 * HOUR_MS,
    ]);
    ev('stop_claimed', anchor - 30 * HOUR_MS, null, null, 'd06', { stop_id: 'd06', role: 'owner' });
  });

  clock.setNow(anchor);
  return { anchor };
}
