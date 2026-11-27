// App state and actions. A tiny external store (useSyncExternalStore) so any
// component or the demo panel can call actions directly.
import { useSyncExternalStore } from 'react';
import { haversineM, pointAtKm } from '../../shared/geo';
import { GEOFENCE_M } from '../../shared/rules';
import { planText } from '../../shared/share';
import type { Answers, CorridorView, Direction, PartyType, SafetyFilter, StopView } from '../../shared/types';
import { durationText } from '../../shared/format';
import { distanceAheadKm, etaMinutes, reachableFrom } from '../../shared/compare';
import { ApiErr, api, isOffline, setApiUser, setSimOffline as setApiOffline } from './api';
import { demoNow, syncClock } from './clock';
import type { CheckinResult, Me, Persona, QueuedCheckin, SavedTrip } from './types';

export type Tab = 'stops' | 'route' | 'you';
export type Page = { name: 'detail'; stopId: string; rank: number | null } | null;
export type Sheet =
  | { name: 'checkin'; stopId: string }
  | { name: 'otp'; reason: 'checkin' | 'sync' }
  | { name: 'result'; result: CheckinResult }
  | { name: 'queued'; stopName: string }
  | { name: 'share'; stopId: string }
  | { name: 'claim'; stopId: string }
  | { name: 'unlocked' }
  | null;

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'good' | 'warn';
}

export interface AppState {
  ready: boolean;
  bootError: string | null;
  userId: string | null;
  me: Me | null;
  corridors: CorridorView[];
  stops: Record<string, StopView[]>;
  stopsAt: number | null;
  simOffline: boolean;
  openExternal: boolean;
  gpsKm: number | null;
  localArrival: { stopId: string; arrivedAt: number } | null;
  /** stops this trip has parked at (for "you passed your pick") */
  visited: string[];
  queue: QueuedCheckin[];
  tab: Tab;
  page: Page;
  sheet: Sheet;
  pendingCheckin: { stopId: string; answers: Answers; wentAlone: boolean | null } | null;
  toast: Toast | null;
  planning: boolean;
  personas: Persona[];
  driving: boolean;
}

// ----------------------------------------------------------------- storage
const LS = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, v: string | null) {
    try {
      if (v === null) localStorage.removeItem(key);
      else localStorage.setItem(key, v);
    } catch {
      /* private mode: keep going without persistence */
    }
  },
};
const K = { user: 'saafstop.userId', queue: 'saafstop.queue', external: 'saafstop.openExternal' };

function loadQueue(): QueuedCheckin[] {
  try {
    return JSON.parse(LS.get(K.queue) ?? '[]');
  } catch {
    return [];
  }
}

// ----------------------------------------------------------------- store
let state: AppState = {
  ready: false,
  bootError: null,
  userId: null,
  me: null,
  corridors: [],
  stops: {},
  stopsAt: null,
  simOffline: false,
  openExternal: LS.get(K.external) !== '0',
  gpsKm: null,
  localArrival: null,
  visited: [],
  queue: loadQueue(),
  tab: 'stops',
  page: null,
  sheet: null,
  pendingCheckin: null,
  toast: null,
  planning: false,
  personas: [],
  driving: false,
};
const listeners = new Set<() => void>();

export function getState() {
  return state;
}
function set(patch: Partial<AppState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}
export function useApp(): AppState {
  return useSyncExternalStore(subscribe, getState);
}

// ----------------------------------------------------------------- selectors
export function currentCorridor(s = state): CorridorView | null {
  const id = s.me?.trip?.corridorId;
  return s.corridors.find((c) => c.id === id) ?? null;
}
export function tripStops(s = state): StopView[] {
  const id = s.me?.trip?.corridorId;
  return id ? s.stops[id] ?? [] : [];
}
export function stopById(id: string, s = state): StopView | null {
  for (const list of Object.values(s.stops)) {
    const x = list.find((st) => st.id === id);
    if (x) return x;
  }
  return null;
}
export function gpsPoint(s = state) {
  const c = currentCorridor(s);
  if (!c || s.gpsKm === null) return null;
  return pointAtKm(c.waypoints, s.gpsKm);
}
/** Where the traveller is parked: local geofence decides presence, the server's visit gives the arrival time. */
export function arrival(s = state): { stopId: string; arrivedAt: number } | null {
  if (!s.localArrival) return null;
  const v = s.me?.openVisit;
  if (v && v.stopId === s.localArrival.stopId) return v;
  return s.localArrival;
}
export function lastCheckinAt(stopId: string, s = state): number | null {
  const r = s.me?.stats.recent.find((x) => x.stopId === stopId);
  return r ? r.at : null;
}
export function distanceTo(stop: StopView, s = state) {
  const trip = s.me?.trip;
  const c = currentCorridor(s);
  if (!trip || !c || s.gpsKm === null) return null;
  const km = distanceAheadKm(stop.km, s.gpsKm, trip.direction);
  return { km, etaMin: etaMinutes(Math.max(0, km), c.avgSpeedKmh) };
}
export function routeLabel(c: CorridorView, d: Direction) {
  return d === 'up' ? `${c.fromName} → ${c.toName}` : `${c.toName} → ${c.fromName}`;
}

// ----------------------------------------------------------------- helpers
let toastId = 0;
export function toast(text: string, tone: Toast['tone'] = 'info') {
  const id = ++toastId;
  set({ toast: { id, text, tone } });
  setTimeout(() => {
    if (state.toast?.id === id) set({ toast: null });
  }, 4200);
}

function setUser(id: string) {
  setApiUser(id);
  LS.set(K.user, id);
  set({ userId: id });
}

function uuid() {
  try {
    return crypto.randomUUID();
  } catch {
    return `q-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
}

function saveQueue(queue: QueuedCheckin[]) {
  LS.set(K.queue, JSON.stringify(queue));
  set({ queue });
}

// ----------------------------------------------------------------- loading
async function ensureCorridors() {
  if (state.corridors.length) return;
  const r = await api.get<{ corridors: CorridorView[] }>('/api/corridors', { harness: true });
  set({ corridors: r.corridors });
}

export async function refreshStops(corridorId = state.me?.trip?.corridorId) {
  if (!corridorId || isOffline()) return;
  const r = await api.get<{ now: number; stops: StopView[] }>(`/api/corridors/${corridorId}/stops`);
  set({ stops: { ...state.stops, [corridorId]: r.stops }, stopsAt: r.now });
}

export async function refreshMe() {
  if (!state.userId || isOffline()) return;
  try {
    const me = await api.get<Me>('/api/me');
    const patch: Partial<AppState> = { me };
    if (me.user.id !== state.userId) setUser(me.user.id); // stitched elsewhere
    if (me.trip && state.gpsKm === null) patch.gpsKm = me.trip.positionKm;
    if (!me.trip) patch.localArrival = null;
    set(patch);
  } catch (e) {
    if (e instanceof ApiErr && (e.code === 'UNKNOWN_USER' || e.code === 'NO_USER')) {
      const r = await api.post<{ userId: string }>('/api/users/anon', {}, { harness: true });
      setUser(r.userId);
      await refreshMe();
      return;
    }
    throw e;
  }
}

export async function refreshAll() {
  try {
    await refreshMe();
    await refreshStops();
    updateLocalArrival();
  } catch (e) {
    if (!(e instanceof ApiErr && e.offline)) console.warn(e);
  }
}

let pollTimer: ReturnType<typeof setInterval> | null = null;

export async function boot() {
  try {
    await ensureCorridors();
    const demo = await api.get<{ personas: Persona[] }>('/api/demo/state', { harness: true });
    set({ personas: demo.personas });
    let id = LS.get(K.user);
    if (!id) {
      id = (await api.post<{ userId: string }>('/api/users/anon', {}, { harness: true })).userId;
    }
    setUser(id);
    await refreshAll();
    set({ ready: true });
  } catch (e) {
    set({ bootError: e instanceof Error ? e.message : String(e) });
    return;
  }
  if (!pollTimer) {
    pollTimer = setInterval(() => {
      if (!document.hidden) void refreshAll();
    }, 5000);
    window.addEventListener('online', () => void flushQueue());
    window.addEventListener('focus', () => void refreshAll());
  }
  if (state.queue.length && !isOffline()) void flushQueue();
}

// ----------------------------------------------------------------- navigation
export const nav = {
  tab: (tab: Tab) => set({ tab, page: null }),
  openStop: (stopId: string, rank: number | null = null) => set({ page: { name: 'detail', stopId, rank } }),
  back: () => set({ page: null }),
  sheet: (sheet: Sheet) => set({ sheet }),
  closeSheet: () => set({ sheet: null }),
  plan: (planning: boolean) => set({ planning }),
};

// ----------------------------------------------------------------- trips
export async function startTrip(opts: { corridorId: string; direction: Direction; partyType: PartyType; womenSafety: boolean }) {
  const trip = await api.post<Me['trip']>('/api/trips', opts);
  set({ gpsKm: trip!.positionKm, localArrival: null, visited: [], planning: false, tab: 'stops', page: null, sheet: null });
  lastCompareSig = '';
  await refreshAll();
}

export async function endTrip() {
  const t = state.me?.trip;
  if (!t) return;
  await api.post(`/api/trips/${t.id}/end`);
  set({ gpsKm: null, localArrival: null, tab: 'stops', page: null });
  await refreshAll();
}

export async function setFilter(patch: Partial<SafetyFilter>) {
  const me = state.me;
  if (!me?.trip) return;
  const filter = { ...me.trip.filter, ...patch };
  set({ me: { ...me, trip: { ...me.trip, filter, womenSafety: filter.enabled } } });
  try {
    await api.patch(`/api/trips/${me.trip.id}`, { filter });
  } catch (e) {
    if (!(e instanceof ApiErr && e.offline)) toast((e as Error).message, 'warn');
  }
}

export async function saveReturnTrip() {
  const t = state.me?.trip;
  if (!t) return;
  try {
    const r = await api.post<{ existed: boolean }>('/api/saved-trips', {
      corridorId: t.corridorId, direction: t.direction === 'up' ? 'down' : 'up', partyType: t.partyType, womenSafety: t.womenSafety,
    });
    toast(r.existed ? 'Return trip already saved.' : 'Return trip saved to your home screen.', 'good');
    await refreshMe();
  } catch (e) {
    toast((e as ApiErr).offline ? 'Connect to save your return trip.' : (e as Error).message, 'warn');
  }
}

export async function startSavedTrip(s: SavedTrip) {
  await startTrip({ corridorId: s.corridorId, direction: s.direction, partyType: s.partyType, womenSafety: s.womenSafety });
}

export async function deleteSavedTrip(id: string) {
  await api.del(`/api/saved-trips/${id}`);
  await refreshMe();
}

// ----------------------------------------------------------------- position (GPS / demo slider)
function updateLocalArrival() {
  const trip = state.me?.trip;
  const c = currentCorridor();
  if (!trip || !c || state.gpsKm === null) {
    if (state.localArrival) set({ localArrival: null });
    return;
  }
  const pos = pointAtKm(c.waypoints, state.gpsKm);
  const stops = tripStops().filter((s) => reachableFrom(s, trip.direction));
  let nearest: StopView | null = null;
  let best = Infinity;
  for (const s of stops) {
    const d = haversineM(pos, s);
    if (d <= GEOFENCE_M && d < best) {
      nearest = s;
      best = d;
    }
  }
  const cur = state.localArrival;
  if (nearest) {
    if (cur?.stopId !== nearest.id) {
      set({ localArrival: { stopId: nearest.id, arrivedAt: demoNow() }, visited: [...new Set([...state.visited, nearest.id])] });
    }
  } else if (cur) {
    const s = stops.find((x) => x.id === cur.stopId);
    if (!s || haversineM(pos, s) > GEOFENCE_M + 30) set({ localArrival: null });
  }
}

let posInflight = false;
let posPending: number | null = null;

async function sendPosition(km: number) {
  const trip = state.me?.trip;
  if (!trip || isOffline()) return;
  if (posInflight) {
    posPending = km;
    return;
  }
  posInflight = true;
  try {
    const r = await api.post<{ positionKm: number; visit: { stopId: string; arrivedAt: number } | null; arrivedNow: boolean }>(
      `/api/trips/${trip.id}/position`,
      { km },
    );
    const me = state.me;
    if (me?.trip && me.trip.id === trip.id) {
      set({ me: { ...me, openVisit: r.visit ? { stopId: r.visit.stopId, arrivedAt: r.visit.arrivedAt } : null, trip: { ...me.trip, positionKm: r.positionKm } } });
    }
    if (r.arrivedNow && r.visit) {
      const s = stopById(r.visit.stopId);
      if (s) toast(`You've arrived at ${s.name}.`, 'good');
    }
  } catch (e) {
    if (!(e instanceof ApiErr && e.offline)) console.warn(e);
  } finally {
    posInflight = false;
    if (posPending !== null) {
      const next = posPending;
      posPending = null;
      void sendPosition(next);
    }
  }
}

export function moveTo(km: number) {
  const c = currentCorridor();
  if (!c) return;
  const clamped = Math.min(c.lengthKm, Math.max(0, Math.round(km * 100) / 100));
  set({ gpsKm: clamped });
  updateLocalArrival();
  void sendPosition(clamped);
}

let driveTimer: ReturnType<typeof setInterval> | null = null;
/** Animates the demo "car" to a km marker over ~2.5 s. */
export function driveTo(targetKm: number) {
  if (driveTimer) clearInterval(driveTimer);
  const from = state.gpsKm ?? 0;
  const steps = 24;
  let i = 0;
  set({ driving: true });
  driveTimer = setInterval(() => {
    i++;
    const t = i / steps;
    const eased = 1 - Math.pow(1 - t, 2);
    moveTo(from + (targetKm - from) * eased);
    if (i >= steps) {
      clearInterval(driveTimer!);
      driveTimer = null;
      set({ driving: false });
    }
  }, 100);
}

// ----------------------------------------------------------------- compare + pick + share
let lastCompareSig = '';
let compareTimer: ReturnType<typeof setTimeout> | null = null;
let pendingCompare: (() => Promise<unknown>) | null = null;
/** Logs stops_compared when the set of cards on screen changes (debounced so slider drags don't spam). */
export function logCompare(stopIds: string[], matches: number, noMatch: boolean) {
  const trip = state.me?.trip;
  if (!trip || stopIds.length === 0) return;
  const sig = `${trip.id}|${stopIds.join(',')}|${JSON.stringify(trip.filter)}`;
  if (sig === lastCompareSig) return;
  if (compareTimer) clearTimeout(compareTimer);
  const send = () => {
    compareTimer = null;
    pendingCompare = null;
    if (sig === lastCompareSig || isOffline()) return Promise.resolve();
    lastCompareSig = sig;
    return api
      .post(`/api/trips/${trip.id}/compared`, { stopIds, positionKm: state.gpsKm, filter: trip.filter, matches, noMatch })
      .catch(() => (lastCompareSig = ''));
  };
  pendingCompare = send;
  compareTimer = setTimeout(send, 800);
}
async function flushCompare() {
  if (compareTimer) clearTimeout(compareTimer);
  if (pendingCompare) await pendingCompare();
}

/** Toast shown when an outbound link (Maps, WhatsApp) is tapped. The link itself is a real <a>. */
export function linkToast(what: 'maps' | 'whatsapp') {
  if (state.openExternal) toast(what === 'maps' ? 'Opening Google Maps directions…' : 'Opening WhatsApp…', 'good');
  else toast(`${what === 'maps' ? 'Maps' : 'WhatsApp'} link ready (new tabs are off in demo tools).`);
}

export async function pickStop(stopId: string, rank: number | null) {
  const trip = state.me?.trip;
  if (!trip) return;
  try {
    await flushCompare();
    await api.post<{ mapsUrl: string; fresh: boolean }>('/api/picks', { tripId: trip.id, stopId, rank });
    const me = state.me!;
    set({ me: { ...me, trip: { ...me.trip!, pickedStopId: stopId } }, page: null, tab: 'stops' });
    linkToast('maps');
  } catch (e) {
    toast((e as ApiErr).offline ? "You're offline. Connect to start directions." : (e as Error).message, 'warn');
  }
}

export function shareText(stopId: string): string {
  const s = stopById(stopId);
  const c = currentCorridor();
  const trip = state.me?.trip;
  if (!s || !c || !trip) return '';
  const d = distanceTo(s);
  return planText(s, {
    distanceKm: d && d.km > 0 ? d.km : null,
    etaText: d && d.km > 0 ? durationText(d.etaMin * 60_000) : null,
    routeName: `${routeLabel(c, trip.direction)}, ${c.highway}`,
    now: demoNow(),
  });
}

/** Logs plan_shared. The WhatsApp link itself is a real <a> built from shareText(). */
export async function sharePlan(stopId: string) {
  try {
    await api.post('/api/share', { tripId: state.me?.trip?.id, stopId });
  } catch {
    /* sharing works offline too; the event is best-effort */
  }
}

export async function claimStop(stopId: string, form: { ownerName: string; phone: string; role: string; note: string }) {
  await api.post('/api/claims', { stopId, ...form });
}

// ----------------------------------------------------------------- check-in
function enqueue(stopId: string, answers: Answers, wentAlone: boolean | null) {
  const trip = state.me!.trip!;
  const pos = gpsPoint()!;
  const a = arrival();
  const s = stopById(stopId);
  const item: QueuedCheckin = {
    key: uuid(), userId: state.userId!, tripId: trip.id, stopId, stopName: s?.name ?? 'this stop', answers, wentAlone,
    clientTs: demoNow(), position: pos, arrivedAt: a?.stopId === stopId ? a.arrivedAt : null,
  };
  saveQueue([...state.queue, item]);
  set({ sheet: { name: 'queued', stopName: item.stopName } });
}

export async function submitCheckin(stopId: string, answers: Answers, wentAlone: boolean | null): Promise<ApiErr | null> {
  const trip = state.me?.trip;
  if (!trip) return null;
  if (isOffline()) {
    enqueue(stopId, answers, wentAlone);
    return null;
  }
  try {
    const r = await api.post<CheckinResult>('/api/checkins', { tripId: trip.id, stopId, answers, wentAlone, idempotencyKey: uuid() });
    set({ pendingCheckin: null, sheet: { name: 'result', result: r } });
    await refreshAll();
    return null;
  } catch (e) {
    if (e instanceof ApiErr && e.code === 'OTP_REQUIRED') {
      set({ pendingCheckin: { stopId, answers, wentAlone }, sheet: { name: 'otp', reason: 'checkin' } });
      return null;
    }
    if (e instanceof ApiErr && e.offline) {
      enqueue(stopId, answers, wentAlone);
      return null;
    }
    return e instanceof ApiErr ? e : new ApiErr(0, 'ERROR', String(e));
  }
}

let flushing = false;
export async function flushQueue() {
  if (flushing || isOffline()) return;
  flushing = true;
  try {
    for (const item of [...state.queue]) {
      if (item.userId !== state.userId) continue;
      try {
        const r = await api.post<CheckinResult>('/api/checkins', {
          tripId: item.tripId, stopId: item.stopId, answers: item.answers, wentAlone: item.wentAlone, queued: true,
          clientTs: item.clientTs, position: item.position, arrivedAt: item.arrivedAt, idempotencyKey: item.key,
        });
        saveQueue(state.queue.filter((q) => q.key !== item.key));
        toast(`Back online: your check-in at ${item.stopName} is posted.`, 'good');
        if (!state.sheet) set({ sheet: { name: 'result', result: r } });
      } catch (e) {
        if (e instanceof ApiErr && e.offline) break;
        if (e instanceof ApiErr && e.code === 'OTP_REQUIRED') {
          set({ sheet: { name: 'otp', reason: 'sync' } });
          break;
        }
        saveQueue(state.queue.filter((q) => q.key !== item.key));
        toast(`Couldn't post your saved check-in at ${item.stopName}: ${(e as Error).message}`, 'warn');
      }
    }
  } finally {
    flushing = false;
  }
  await refreshAll();
}

// ----------------------------------------------------------------- OTP
export async function sendOtp(phone: string) {
  return api.post<{ requestId: string; phone: string; demoCode: string }>('/api/otp/send', { phone });
}

export async function verifyOtp(requestId: string, code: string) {
  const r = await api.post<{ userId: string; stitched: boolean }>('/api/otp/verify', { requestId, code });
  if (r.userId !== state.userId) setUser(r.userId);
  await refreshMe();
  const reason = state.sheet?.name === 'otp' ? state.sheet.reason : 'checkin';
  const pending = state.pendingCheckin;
  set({ sheet: null });
  toast(r.stitched ? 'Welcome back! We linked this trip to your account.' : 'Phone verified. Posting your check-in…', 'good');
  if (reason === 'sync') {
    await flushQueue();
  } else if (pending) {
    const err = await submitCheckin(pending.stopId, pending.answers, pending.wentAlone);
    if (err) {
      set({ sheet: { name: 'checkin', stopId: pending.stopId } });
      toast(err.message, 'warn');
    }
  }
  return r;
}

// ----------------------------------------------------------------- demo tools
export async function switchUser(p: Persona) {
  let id = p.id;
  if (!id) id = (await api.post<{ userId: string }>('/api/users/anon', {}, { harness: true })).userId;
  setUser(id);
  lastCompareSig = '';
  set({ me: null, gpsKm: null, localArrival: null, visited: [], tab: 'stops', page: null, sheet: null, pendingCheckin: null, planning: false });
  await refreshAll();
}

export async function clockStep(step: 'dwell' | '6h' | '24h' | 'reset') {
  const r = await api.post<{ now: number }>('/api/demo/clock', { step }, { harness: true });
  syncClock(r.now);
  await refreshAll();
  const label = { dwell: 'Skipped 2 minutes of dwell time', '6h': 'Jumped forward 6 hours', '24h': 'Jumped forward 24 hours', reset: 'Clock back to the demo start' }[step];
  toast(label);
}

export async function resetAll() {
  await api.post('/api/demo/reset', {}, { harness: true });
  saveQueue([]);
  set({ simOffline: false, stops: {} });
  setApiOffline(false);
  const fresh = state.personas.find((p) => p.key === 'new')!;
  await switchUser(fresh);
  toast('All data reset to the demo seed.', 'good');
}

export function setSimOffline(v: boolean) {
  setApiOffline(v);
  set({ simOffline: v });
  if (!v) {
    toast('Back online.');
    void flushQueue();
  } else {
    toast("Simulating no network. The app keeps working from what it has.", 'warn');
  }
}

export function setOpenExternal(v: boolean) {
  LS.set(K.external, v ? '1' : '0');
  set({ openExternal: v });
}
