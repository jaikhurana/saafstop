import { accessLabel, checkedText, kmText, scoreText } from './format';
import type { StopView } from './types';

export function mapsDirectionsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lng.toFixed(6)}&travelmode=driving`;
}

export function whatsappUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function planText(
  stop: StopView,
  opts: { distanceKm: number | null; etaText: string | null; routeName: string; now: number },
): string {
  const s = stop.score;
  const lines = [
    `Our stop plan (${opts.routeName}):`,
    `${stop.name}, ${stop.landmark}`,
    opts.distanceKm !== null && opts.etaText ? `${kmText(opts.distanceKm)} ahead, about ${opts.etaText}` : null,
    `Washroom ${scoreText(s.overall)}/10 · ${accessLabel(s.access ?? stop.listedAccess, stop.paidFee)} · ${checkedText(s.lastCheckedAt, opts.now).toLowerCase()}`,
    `Directions: ${mapsDirectionsUrl(stop.lat, stop.lng)}`,
    '- via SaafStop, know before you go',
  ];
  return lines.filter(Boolean).join('\n');
}
