// /admin: live telemetry, the North Star and product metrics, CSV export,
// and the (stubbed) moderation views. Desktop layout, not inside the phone.
import { useCallback, useEffect, useRef, useState } from 'react';
import { agoText, dayTimeIST } from '../../shared/format';
import type { StopView } from '../../shared/types';
import { api } from '../lib/api';
import { IS_PREVIEW } from '../lib/mode';

type Scope = 'all' | 'live';

interface Metrics {
  now: number;
  northStar: { confidentStops: number; perTrip: number | null; picks: number };
  firstPickRate: { value: number | null; n: number };
  soloEntryRate: { value: number | null; n: number };
  checkinRatePerVisit: { value: number | null; checkins: number; visits: number };
  mismatchRate: { value: number | null; n: number };
  medianTimeToChooseMs: { value: number | null; under60s: number | null; n: number };
  freshAtPick: { value: number | null; n: number };
  funnel: { step: string; trips: number }[];
  counts: Record<string, number>;
}

interface EventRow {
  id: number;
  name: string;
  user_id: string | null;
  trip_id: string | null;
  stop_id: string | null;
  props: Record<string, any>;
  ts: number;
  real_ts: number;
  is_seed: boolean;
}

interface Moderation {
  flagged: Record<string, any>[];
  reaudits: Record<string, any>[];
  claims: Record<string, any>[];
}

const EVENT_NAMES = ['trip_started', 'stops_compared', 'stop_selected', 'stop_reached', 'checkin_submitted', 'plan_shared', 'stop_claimed'];
const STEP_LABEL: Record<string, string> = {
  trip_started: 'Started a trip',
  stops_compared: 'Compared stops',
  stop_selected: 'Picked a stop',
  stop_reached: 'Reached a stop',
  checkin_submitted: 'Checked in',
  plan_shared: 'Shared the plan',
};

const pct = (v: number | null) => (v === null ? '–' : `${Math.round(v * 100)}%`);
const secs = (ms: number | null) => (ms === null ? '–' : ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60_000)} m ${Math.round((ms % 60_000) / 1000)} s`);

function userLabel(id: string | null) {
  if (!id) return '–';
  if (id === 'u_ria') return 'Ria';
  if (id === 'u_ananya') return 'Ananya';
  if (id === 'u_owner') return 'Owner (Vikram)';
  if (id === 'u_spam') return 'Traveller 99';
  const t = id.match(/^u_t(\d+)$/);
  if (t) return `Traveller ${Number(t[1])}`;
  return `anon …${id.slice(-4)}`;
}

function Tile({ label, value, sub, def }: { label: string; value: string; sub?: string; def: string }) {
  return (
    <div className="adm-tile">
      <div className="adm-tile-label">{label}</div>
      <div className="adm-tile-value">{value}</div>
      {sub ? <div className="adm-tile-sub">{sub}</div> : null}
      <div className="adm-tile-def">{def}</div>
    </div>
  );
}

export default function AdminPage() {
  const [scope, setScope] = useState<Scope>('all');
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [filter, setFilter] = useState<string>('');
  const [mod, setMod] = useState<Moderation | null>(null);
  const [stops, setStops] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [csv, setCsv] = useState<string | null>(null);
  const [csvNote, setCsvNote] = useState('');
  const [fresh, setFresh] = useState<Set<number>>(new Set());
  const lastMax = useRef(0);

  useEffect(() => {
    document.title = 'SaafStop admin';
    document.body.style.background = 'var(--bg)';
    return () => {
      document.title = 'SaafStop';
      document.body.style.background = '';
    };
    Promise.all(['nh44', 'chd-manali'].map((c) => api.get<{ stops: StopView[] }>(`/api/corridors/${c}/stops`, { harness: true })))
      .then((rs) => setStops(Object.fromEntries(rs.flatMap((r) => r.stops.map((s) => [s.id, s.name])))))
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    try {
      const [m, e, md] = await Promise.all([
        api.get<Metrics>(`/api/admin/metrics?scope=${scope}`, { harness: true }),
        api.get<{ events: EventRow[] }>(`/api/admin/events?scope=${scope}&limit=120`, { harness: true }),
        api.get<Moderation>('/api/admin/moderation', { harness: true }),
      ]);
      setMetrics(m);
      const max = e.events.reduce((a, x) => Math.max(a, x.id), 0);
      if (lastMax.current && max > lastMax.current) setFresh(new Set(e.events.filter((x) => x.id > lastMax.current).map((x) => x.id)));
      lastMax.current = max;
      setEvents(e.events);
      setMod(md);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [scope]);

  useEffect(() => {
    lastMax.current = 0;
    void load();
    const id = setInterval(load, 2500);
    return () => clearInterval(id);
  }, [load]);

  const name = (id: string | null | undefined) => (id ? stops[id] ?? id : '–');

  function details(e: EventRow): string {
    const p = e.props ?? {};
    switch (e.name) {
      case 'trip_started':
        return `${p.corridor_id} · ${p.direction === 'up' ? 'outbound' : 'return'} · ${p.party_type} · safety filter ${p.women_safety ? 'on' : 'off'}`;
      case 'stops_compared':
        return `${(p.stop_ids ?? []).map((s: string) => name(s)).join(', ')}${p.filter_on ? ' · safety filter on' : ''}${p.no_match ? ' · no match' : ''}`;
      case 'stop_selected':
        return `${name(p.stop_id)} · card ${p.rank ?? '–'} · ${p.overall ?? '–'}/10 · ${p.confidence} · ${p.fresh ? 'checked < 24 h' : 'stale'} · chose in ${secs(p.time_to_choose_ms ?? null)}`;
      case 'stop_reached':
        return `${name(p.stop_id)} · ${p.was_picked ? 'the picked stop' : 'not the pick'}`;
      case 'checkin_submitted': {
        const a = p.answers ?? {};
        const bits = [
          name(p.stop_id),
          `water ${a.water} · lock ${a.lock} · light ${a.light} · clean ${a.clean} · ${a.access}`,
          p.went_alone === null || p.went_alone === undefined ? null : `alone: ${p.went_alone ? 'yes' : 'no'}`,
          p.mismatch ? `mismatch: ${(p.mismatch_attrs ?? []).join(', ')}` : null,
          p.queued ? `synced from offline (${p.delay_s ?? 0} s later)` : null,
          p.tag_pulled ? 'women-safe tag pulled' : null,
        ];
        return bits.filter(Boolean).join(' · ');
      }
      case 'plan_shared':
        return `${name(p.stop_id)} · ${p.channel}`;
      case 'stop_claimed':
        return `${name(p.stop_id)} · ${p.role}`;
      case 'otp_verified':
        return p.stitched_into_existing ? `anonymous session ${String(p.anon_id).slice(-4)} stitched into an existing account` : 'phone verified, anonymous session upgraded';
      default:
        return JSON.stringify(p);
    }
  }

  const shown = filter ? events.filter((e) => e.name === filter) : events;
  const top = metrics?.funnel[0]?.trips || 0;

  return (
    <div className="adm">
      <header className="adm-head">
        <div>
          <div className="adm-brand">SaafStop · admin</div>
          <div className="adm-sub">
            Telemetry from the local SQLite database · refreshes every 2.5 s{metrics ? ` · demo clock ${dayTimeIST(metrics.now, metrics.now)}` : ''}
          </div>
        </div>
        <div className="adm-actions">
          <span className="demo-label">Demo data</span>
          <div className="adm-seg" role="group" aria-label="Which events to include">
            <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>
              All, incl. seeded history
            </button>
            <button className={scope === 'live' ? 'on' : ''} onClick={() => setScope('live')}>
              This demo only
            </button>
          </div>
          {IS_PREVIEW ? (
            <button
              className="adm-btn"
              onClick={async () => {
                const text = await api.text('/api/admin/events.csv');
                setCsv(text);
                try {
                  await navigator.clipboard.writeText(text);
                  setCsvNote('Copied to the clipboard. Paste it into a sheet or a .csv file.');
                } catch {
                  setCsvNote('Select the text below and copy it.');
                }
              }}
            >
              Copy events CSV
            </button>
          ) : (
            <a className="adm-btn" href="/api/admin/events.csv">
              Export events CSV
            </a>
          )}
          <a className="adm-btn adm-btn-ghost" href={IS_PREVIEW && !location.pathname.startsWith('/admin') ? '#' : '/'}>
            Back to app
          </a>
        </div>
      </header>
      {error ? <div className="adm-error">Can't load: {error}</div> : null}
      {csv !== null ? (
        <section className="adm-card">
          <div className="adm-row">
            <h2 className="adm-h2">Events CSV</h2>
            <button className="adm-btn adm-btn-ghost" onClick={() => setCsv(null)}>
              Close
            </button>
          </div>
          <p className="adm-note">{csvNote} The localhost build downloads this as saafstop-events.csv.</p>
          <textarea id="csv-text" className="adm-csv" readOnly value={csv} onFocus={(e) => e.currentTarget.select()} />
        </section>
      ) : null}

      {metrics ? (
        <>
          <section className="adm-top">
            <div className="adm-hero">
              <div className="adm-tile-label">North Star · confident stops</div>
              <div className="adm-hero-value">{metrics.northStar.confidentStops.toLocaleString('en-IN')}</div>
              <div className="adm-tile-sub">
                {metrics.northStar.perTrip === null ? 'no trips yet' : `${metrics.northStar.perTrip.toFixed(2)} per trip started`} · {metrics.northStar.picks} {metrics.northStar.picks === 1 ? 'pick' : 'picks'} in total
              </div>
              <div className="adm-tile-def">
                A stop the traveller picked and then reached, where the stop had a check-in under 24 h old at the moment they picked it. One good, informed stop per trip is the outcome we want.
              </div>
            </div>
            <div className="adm-tiles">
              <Tile label="First-pick rate" value={pct(metrics.firstPickRate.value)} sub={`${metrics.firstPickRate.n} ${metrics.firstPickRate.n === 1 ? 'trip' : 'trips'} with a pick`} def="Trips where the first stop picked is the first stop reached, with no re-pick in between." />
              <Tile label="Median time to choose" value={secs(metrics.medianTimeToChooseMs.value)} sub={`${pct(metrics.medianTimeToChooseMs.under60s)} under a minute · n=${metrics.medianTimeToChooseMs.n}`} def="Wall-clock time from the first comparison to the pick." />
              <Tile label="Check-in rate per visit" value={pct(metrics.checkinRatePerVisit.value)} sub={`${metrics.checkinRatePerVisit.checkins} check-ins / ${metrics.checkinRatePerVisit.visits} visits`} def="Check-ins divided by geofence arrivals (stop_reached)." />
              <Tile label="Solo-entry rate" value={pct(metrics.soloEntryRate.value)} sub={`${metrics.soloEntryRate.n} answered "went in alone?"`} def="Share of answered check-ins where the traveller went in alone: a trust signal." />
              <Tile label="Mismatch rate" value={pct(metrics.mismatchRate.value)} sub={`${metrics.mismatchRate.n} check-ins`} def="Check-ins that clearly contradict what the app showed for water, lock, light or clean." />
              <Tile label="Fresh data at pick" value={pct(metrics.freshAtPick.value)} sub={`${metrics.freshAtPick.n} ${metrics.freshAtPick.n === 1 ? 'pick' : 'picks'}`} def="Picks where the stop had a check-in under 24 h old." />
            </div>
          </section>

          <section className="adm-card">
            <h2 className="adm-h2">Trip funnel</h2>
            <p className="adm-note">Trips reaching each step, as a share of trips started.</p>
            <div className="adm-funnel" role="table" aria-label="Trip funnel">
              {metrics.funnel.map((f) => {
                const share = top ? f.trips / top : 0;
                return (
                  <div className="adm-funnel-row" role="row" key={f.step} title={`${STEP_LABEL[f.step]}: ${f.trips} trips (${pct(share)} of trips started)`}>
                    <span className="adm-funnel-name" role="cell">
                      {STEP_LABEL[f.step]}
                      <code>{f.step}</code>
                    </span>
                    <span className="adm-meter" role="cell" aria-hidden>
                      <span style={{ width: `${Math.max(f.trips ? 1 : 0, share * 100)}%` }} />
                    </span>
                    <span className="adm-funnel-fig" role="cell">
                      {f.trips} <span>{pct(share)}</span>
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        </>
      ) : (
        <div className="adm-card">Loading metrics…</div>
      )}

      <section className="adm-card">
        <div className="adm-row">
          <h2 className="adm-h2">Live event log</h2>
          <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter by event">
            <option value="">All events</option>
            {[...EVENT_NAMES, 'otp_verified', 'return_trip_saved'].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>
        <div className="adm-table-wrap">
          <table className="adm-table">
            <thead>
              <tr>
                <th>Demo time</th>
                <th>Event</th>
                <th>User</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={4} className="adm-empty">
                    {scope === 'live' ? 'No events from this demo yet. Use the app and they appear here within a few seconds.' : 'No events.'}
                  </td>
                </tr>
              ) : null}
              {shown.map((e) => (
                <tr key={e.id} className={fresh.has(e.id) ? 'is-new' : ''}>
                  <td className="nowrap">
                    {metrics ? dayTimeIST(e.ts, metrics.now) : ''}
                    {e.is_seed ? <span className="adm-seed">seed</span> : null}
                  </td>
                  <td>
                    <code className="adm-ev">{e.name}</code>
                  </td>
                  <td className="nowrap">{userLabel(e.user_id)}</td>
                  <td className="adm-details">{details(e)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="adm-grid2">
        <section className="adm-card">
          <div className="adm-row">
            <h2 className="adm-h2">Re-audit queue</h2>
          </div>
          <p className="adm-note">A report that a women-safe stop was not lockable or not lit pulls the tag at once and lands here.</p>
          {mod && mod.reaudits.length === 0 ? <p className="adm-empty">Queue is empty.</p> : null}
          {mod?.reaudits.map((r) => (
            <div key={r.id} className={`adm-item ${r.resolved_at ? 'is-done' : ''}`}>
              <div>
                <div className="adm-item-title">{r.stop_name}</div>
                <div className="adm-item-sub">
                  {r.reason} · opened {metrics ? agoText(metrics.now - r.opened_at) : ''}
                  {r.resolved_at ? ` · ${r.outcome === 'passed' ? 'passed, tag restored' : 'failed, tag removed'}` : ''}
                </div>
              </div>
              {!r.resolved_at ? (
                <div className="adm-item-actions">
                  <button className="adm-btn" onClick={() => api.post(`/api/admin/reaudits/${r.id}/resolve`, { outcome: 'passed' }, { harness: true }).then(load)}>
                    Passed · restore tag
                  </button>
                  <button className="adm-btn adm-btn-ghost" onClick={() => api.post(`/api/admin/reaudits/${r.id}/resolve`, { outcome: 'failed' }, { harness: true }).then(load)}>
                    Failed · remove tag
                  </button>
                </div>
              ) : null}
            </div>
          ))}
        </section>

        <section className="adm-card">
          <div className="adm-row">
            <h2 className="adm-h2">Moderation: flagged check-ins</h2>
            <span className="stub-label">Stub · list only</span>
          </div>
          <p className="adm-note">Flagged automatically: contradicts 3+ of 4 signals, low-trust checker, or a safety report. Review actions are not built.</p>
          {mod && mod.flagged.length === 0 ? <p className="adm-empty">Nothing flagged.</p> : null}
          {mod?.flagged.map((f) => (
            <div key={f.id} className="adm-item">
              <div>
                <div className="adm-item-title">
                  {f.stop_name} <span className="adm-item-meta">by {userLabel(f.user_id)} · trust {Number(f.trust).toFixed(2)}</span>
                </div>
                <div className="adm-item-sub">
                  {f.flag_reason} · {metrics ? agoText(metrics.now - f.created_at) : ''} · water {f.water} lock {f.lock} light {f.light} clean {f.clean}
                </div>
              </div>
            </div>
          ))}
        </section>
      </div>

      <section className="adm-card">
        <div className="adm-row">
          <h2 className="adm-h2">Owner claims</h2>
          <span className="stub-label">Stub · records interest only</span>
        </div>
        {mod && mod.claims.length === 0 ? <p className="adm-empty">No claims.</p> : null}
        {mod?.claims.map((c) => (
          <div key={c.id} className="adm-item">
            <div>
              <div className="adm-item-title">
                {c.stop_name} <span className="adm-item-meta">· {c.owner_name} ({c.role})</span>
              </div>
              <div className="adm-item-sub">
                {c.note || 'No note'} · {metrics ? agoText(metrics.now - c.created_at) : ''}
              </div>
            </div>
          </div>
        ))}
      </section>
      <footer className="adm-foot">
        Stop names are invented and scores are demo data. Metric definitions live in README.md.
      </footer>
    </div>
  );
}
