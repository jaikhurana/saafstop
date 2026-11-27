import type { Waypoint } from './types';

const R = 6_371_000; // Earth radius, metres
const rad = (d: number) => (d * Math.PI) / 180;

export interface LatLng {
  lat: number;
  lng: number;
}

/** Great-circle distance in metres. */
export function haversineM(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

/** Position on the corridor at a road-km marker, interpolated between waypoints. */
export function pointAtKm(waypoints: Waypoint[], km: number): LatLng {
  if (waypoints.length === 0) throw new Error('corridor has no waypoints');
  const first = waypoints[0];
  const last = waypoints[waypoints.length - 1];
  if (km <= first.km) return { lat: first.lat, lng: first.lng };
  if (km >= last.km) return { lat: last.lat, lng: last.lng };
  for (let i = 1; i < waypoints.length; i++) {
    const a = waypoints[i - 1];
    const b = waypoints[i];
    if (km <= b.km) {
      const t = (km - a.km) / (b.km - a.km);
      return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
    }
  }
  return { lat: last.lat, lng: last.lng };
}

/** Moves a point `metres` towards a compass bearing (degrees). */
export function offsetPoint(p: LatLng, bearingDeg: number, metres: number): LatLng {
  const d = metres / R;
  const b = rad(bearingDeg);
  const lat1 = rad(p.lat);
  const lng1 = rad(p.lng);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b));
  const lng2 =
    lng1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return { lat: (lat2 * 180) / Math.PI, lng: (lng2 * 180) / Math.PI };
}

/** Nearest waypoint name before a km marker, for "near Murthal" labels. */
export function placeNear(waypoints: Waypoint[], km: number): string {
  let best = waypoints[0];
  let bestD = Infinity;
  for (const w of waypoints) {
    const d = Math.abs(w.km - km);
    if (d < bestD) {
      best = w;
      bestD = d;
    }
  }
  return best.name;
}
