// Prints every seeded stop's score and confidence at the demo start (and +6 h, +24 h).
import { DB } from '../server/db';
import { Services } from '../server/services';
import { HOUR_MS } from '../shared/scoring';

const db = await DB.open(null);
const svc = new Services(db);
const { anchor } = svc.reset();
for (const c of svc.corridors()) {
  console.log(`\n${c.name} (${c.highway}) ${c.lengthKm} km`);
  for (const s of svc.stopsFor(c.id, anchor)) {
    const at = (t: number) => svc.stopsFor(c.id, t).find((x) => x.id === s.id)!.score;
    const sc = s.score;
    const a = sc.attrs;
    const f = (v: number | undefined) => (v === undefined ? ' -- ' : v.toFixed(2));
    console.log(
      `${s.id} km${String(s.km).padStart(4)} ${s.name.padEnd(28)} ${sc.overall?.toFixed(1).padStart(4)} ${sc.confidence.padEnd(6)} ` +
        `n24=${sc.recentCount} tot=${String(sc.totalCount).padStart(2)} last=${sc.lastCheckedAt ? ((anchor - sc.lastCheckedAt) / 60000).toFixed(0) + 'm' : '-'} ` +
        `w${f(a?.water)} l${f(a?.lock)} li${f(a?.light)} c${f(a?.clean)} acc=${sc.access} ` +
        `| +6h ${at(anchor + 6 * HOUR_MS).confidence} +24h ${at(anchor + 24 * HOUR_MS).confidence}` +
        (s.dayNight.poorAfterDark ? ` | AFTER DARK ${s.dayNight.night?.overall.toFixed(1)} (n=${s.dayNight.night?.count}) day ${s.dayNight.day?.overall.toFixed(1)}` : '') +
        (s.womenSafeTag ? ' [women-safe]' : ''),
    );
  }
}
const m = svc.metrics('all');
console.log('\nmetrics', JSON.stringify({ ns: m.northStar, fp: m.firstPickRate, solo: m.soloEntryRate, ci: m.checkinRatePerVisit, mm: m.mismatchRate, ttc: m.medianTimeToChooseMs, counts: m.counts }));
console.log('ria', JSON.stringify(svc.me('u_ria').stats));
