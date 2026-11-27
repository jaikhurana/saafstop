import { HOUR_MS, IST_OFFSET_MS, MINUTE_MS } from './scoring';
import type { Access, Confidence, StopKind, ToiletType } from './types';

/** "just now", "40 min ago", "3 h ago", "2 days ago" */
export function agoText(ms: number): string {
  if (ms < MINUTE_MS) return 'just now';
  const min = Math.floor(ms / MINUTE_MS);
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(ms / HOUR_MS);
  if (h < 24) {
    const rest = min - h * 60;
    return h < 3 && rest >= 10 ? `${h} h ${rest} min ago` : `${h} h ago`;
  }
  const d = Math.floor(h / 24);
  return d === 1 ? '1 day ago' : `${d} days ago`;
}

export function checkedText(lastCheckedAt: number | null, now: number): string {
  if (lastCheckedAt === null) return 'Never checked';
  return `Checked ${agoText(now - lastCheckedAt)}`;
}

/** Duration like "1:42" (m:ss) */
export function mmss(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** "1 h 20 min" / "45 min" */
export function durationText(ms: number): string {
  const min = Math.max(0, Math.round(ms / MINUTE_MS));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const rest = min % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

function istParts(ms: number) {
  const d = new Date(ms + IST_OFFSET_MS);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), day: d.getUTCDate(), h: d.getUTCHours(), min: d.getUTCMinutes(), dow: d.getUTCDay() };
}

/** "4:42 PM" in IST */
export function timeIST(ms: number): string {
  const p = istParts(ms);
  const h12 = p.h % 12 === 0 ? 12 : p.h % 12;
  return `${h12}:${String(p.min).padStart(2, '0')} ${p.h < 12 ? 'AM' : 'PM'}`;
}

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Today 4:42 PM", "Tomorrow 9:10 AM", "Fri 28 Nov, 4:42 PM" relative to `now` */
export function dayTimeIST(ms: number, now: number): string {
  const a = istParts(ms);
  const b = istParts(now);
  const dayIndex = (p: ReturnType<typeof istParts>) => Date.UTC(p.y, p.m, p.day) / (24 * HOUR_MS);
  const diff = dayIndex(a) - dayIndex(b);
  const t = timeIST(ms);
  if (diff === 0) return `Today ${t}`;
  if (diff === 1) return `Tomorrow ${t}`;
  if (diff === -1) return `Yesterday ${t}`;
  return `${DOW[a.dow]} ${a.day} ${MON[a.m]}, ${t}`;
}

export function scoreText(overall: number | null): string {
  return overall === null ? '–' : overall.toFixed(1);
}

export type Tone = 'good' | 'caution' | 'warn' | 'muted';

export function scoreTone(overall: number | null, stale = false): Tone {
  if (overall === null || stale) return 'muted';
  if (overall >= 7) return 'good';
  if (overall >= 4.5) return 'caution';
  return 'warn';
}

export function attrTone(v: number | null): Tone {
  if (v === null) return 'muted';
  if (v >= 0.7) return 'good';
  if (v > 0.3) return 'caution';
  return 'warn';
}

export const CONFIDENCE_LABEL: Record<Confidence, string> = { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' };

export function confidenceTone(c: Confidence): Tone {
  return c === 'high' ? 'good' : c === 'medium' ? 'caution' : 'warn';
}

export function accessLabel(a: Access, fee: number | null = null): string {
  if (a === 'free') return 'Free for all';
  if (a === 'customers') return 'Customers only';
  return fee ? `Paid · ₹${fee}` : 'Paid';
}

export const KIND_LABEL: Record<StopKind, string> = {
  dhaba: 'Dhaba',
  cafe: 'Café',
  fuel: 'Fuel pump',
  food_plaza: 'Food plaza',
};

export const TOILET_LABEL: Record<ToiletType, string> = {
  indian: 'Indian (squat)',
  western: 'Western',
  both: 'Indian + Western',
};

export function kmText(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return km < 10 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}
