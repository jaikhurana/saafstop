// Client mirror of the server's demo clock. Synced from every API response,
// ticking locally in between (and while offline).
import { useEffect, useState } from 'react';

let base = Date.now();
let perfAt = performance.now();
const listeners = new Set<() => void>();

export function syncClock(serverNow: number) {
  if (!Number.isFinite(serverNow)) return;
  const jumped = Math.abs(serverNow - demoNow()) > 5000;
  base = serverNow;
  perfAt = performance.now();
  if (jumped) listeners.forEach((l) => l());
}

export function demoNow(): number {
  return base + (performance.now() - perfAt);
}

/** Re-renders every `ms` and whenever the demo clock jumps. */
export function useNow(ms = 1000): number {
  const [, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((t) => t + 1);
    const id = setInterval(bump, ms);
    listeners.add(bump);
    return () => {
      clearInterval(id);
      listeners.delete(bump);
    };
  }, [ms]);
  return demoNow();
}
