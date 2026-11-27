// The demo clock: real time plus an offset stored in the database, so the
// presenter can skip dwell time or jump +6 h / +24 h and every rule (score
// decay, confidence, the 6 h cooldown, dwell) follows the same clock.
import type { DB } from './db';
import { HOUR_MS, IST_OFFSET_MS } from '../shared/scoring';

export class Clock {
  private offset = 0;

  constructor(private db: DB) {
    const row = db.get<{ value: string }>("SELECT value FROM settings WHERE key='clock_offset_ms'");
    this.offset = row ? Number(row.value) : 0;
  }

  now(): number {
    return Date.now() + this.offset;
  }

  realNow(): number {
    return Date.now();
  }

  advance(ms: number) {
    this.setOffset(this.offset + ms);
  }

  setNow(ms: number) {
    this.setOffset(ms - Date.now());
  }

  getOffset() {
    return this.offset;
  }

  private setOffset(v: number) {
    this.offset = Math.round(v);
    this.db.run(
      "INSERT INTO settings(key, value) VALUES('clock_offset_ms', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
      [String(this.offset)],
    );
  }
}

/** Today's date (in IST) at the given IST hour and minute, as epoch ms. */
export function todayAtIST(hour: number, minute: number, realNow = Date.now()): number {
  const ist = new Date(realNow + IST_OFFSET_MS);
  const midnightIstAsUtc = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate());
  return midnightIstAsUtc - IST_OFFSET_MS + hour * HOUR_MS + minute * 60_000;
}
