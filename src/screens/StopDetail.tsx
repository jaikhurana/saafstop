import { useEffect, useState } from 'react';
import { distanceAheadKm, HERE_KM, safetyScores } from '../../shared/compare';
import { KIND_LABEL, TOILET_LABEL, accessLabel, agoText, attrTone, checkedText, dayTimeIST, kmText, mmss } from '../../shared/format';
import { haversineM } from '../../shared/geo';
import { COOLDOWN_MS, DWELL_MS, GEOFENCE_M } from '../../shared/rules';
import type { Answers, Attr } from '../../shared/types';
import {
  IconAlert,
  IconAttendant,
  IconCheck,
  IconChevronLeft,
  IconClean,
  IconClock,
  IconDoor,
  IconGo,
  IconLight,
  IconLock,
  IconMoon,
  IconShare,
  IconShieldOff,
  IconStore,
  IconToilet,
  IconWater,
  IconWoman,
  IconX,
} from '../components/Icons';
import { AccessPill, Banner, ConfidencePill, ExternalLink, KindIcon, SafetyTags, ScoreBadge } from '../components/ui';
import { mapsDirectionsUrl } from '../../shared/share';
import { api } from '../lib/api';
import { useNow } from '../lib/clock';
import { arrival, distanceTo, gpsPoint, lastCheckinAt, nav, pickStop, stopById, useApp } from '../lib/store';

const ATTR_META: Record<Attr, { label: string; icon: React.ReactNode; good: string; mid: string; bad: string }> = {
  water: { label: 'Water', icon: <IconWater size={18} />, good: 'Running water', mid: 'Sometimes', bad: 'Often no water' },
  lock: { label: 'Lock', icon: <IconLock size={18} />, good: 'Lock works', mid: 'Unreliable', bad: 'Broken / none' },
  light: { label: 'Light', icon: <IconLight size={18} />, good: 'Well lit', mid: 'Dim', bad: 'Dark' },
  clean: { label: 'Clean', icon: <IconClean size={18} />, good: 'Clean', mid: 'Okay', bad: 'Dirty' },
};

function word(attr: Attr, v: number) {
  const m = ATTR_META[attr];
  return v >= 0.7 ? m.good : v > 0.3 ? m.mid : m.bad;
}

interface RecentCheck {
  at: number;
  answers: Answers;
  wentAlone: boolean | null;
}

function answerChip(attr: Attr, v: number) {
  const tone = v >= 0.75 ? 'good' : v <= 0.25 ? 'warn' : 'caution';
  return (
    <span key={attr} className={`mini tone-${tone}`} title={ATTR_META[attr].label}>
      {ATTR_META[attr].icon}
      {v >= 0.75 ? <IconCheck size={11} /> : v <= 0.25 ? <IconX size={11} /> : '~'}
    </span>
  );
}

function CheckinCta({ stopId }: { stopId: string }) {
  const s = useApp();
  const now = useNow(500);
  const stop = stopById(stopId)!;
  const a = arrival(s);
  const here = a?.stopId === stopId;
  const pos = gpsPoint();
  const distM = pos ? haversineM(pos, stop) : null;
  const last = lastCheckinAt(stopId);
  const isOwner = stop.ownerUserId === s.me?.user.id;

  let reason: React.ReactNode = null;
  let ok = false;
  if (isOwner) reason = "Owners can't rate their own stop.";
  else if (last !== null && now - last < COOLDOWN_MS)
    reason = `You checked in here ${agoText(now - last)}. Next check-in after ${dayTimeIST(last + COOLDOWN_MS, now)}.`;
  else if (!here) {
    const road = distanceTo(stop);
    const away = distM === null ? null : distM < 1000 || !road ? distM / 1000 : Math.abs(road.km);
    reason = `Check-in opens within ${GEOFENCE_M} m of the stop${away !== null ? `. You're ${kmText(away)} away` : ''}.`;
  }
  else if (now - a!.arrivedAt < DWELL_MS) reason = `Check-in opens after 2 minutes on site: ${mmss(DWELL_MS - (now - a!.arrivedAt))} to go.`;
  else ok = true;

  return (
    <div className="checkin-cta">
      <button className={`btn btn-block ${ok ? 'btn-primary btn-lg' : 'btn-disabled'}`} disabled={!ok} onClick={() => nav.sheet({ name: 'checkin', stopId })}>
        {ok ? <IconCheck size={18} /> : <IconClock size={18} />} Check in at this stop
      </button>
      {reason ? <p className="cta-reason">{reason}</p> : null}
    </div>
  );
}

export default function StopDetail({ stopId, rank }: { stopId: string; rank: number | null }) {
  const s = useApp();
  const now = useNow(1000);
  const stop = stopById(stopId);
  const [recent, setRecent] = useState<RecentCheck[] | null>(null);
  const lastAt = stop?.score.lastCheckedAt;

  useEffect(() => {
    let alive = true;
    api
      .get<{ recentChecks: RecentCheck[] }>(`/api/stops/${stopId}`)
      .then((r) => alive && setRecent(r.recentChecks))
      .catch(() => alive && setRecent(null));
    return () => {
      alive = false;
    };
  }, [stopId, lastAt]);

  if (!stop) return null;
  const sc = stop.score;
  const trip = s.me!.trip!;
  const d = distanceTo(stop);
  const ahead = d ? distanceAheadKm(stop.km, s.gpsKm ?? trip.positionKm, trip.direction) : null;
  const here = arrival(s)?.stopId === stop.id;
  const safety = safetyScores(stop, now);
  const dn = stop.dayNight;

  return (
    <div className="page">
      <div className="page-bar">
        <button className="icon-btn" onClick={nav.back} aria-label="Back">
          <IconChevronLeft size={24} />
        </button>
        <span className="page-bar-title">Stop details</span>
        <span />
      </div>
      <div className="page-scroll">
        <div className="detail-head">
          <div className="detail-kicker">
            <KindIcon kind={stop.kind} size={15} /> {KIND_LABEL[stop.kind]} · {stop.foodType}
          </div>
          <h1 className="detail-name">{stop.name}</h1>
          <div className="detail-sub">
            {stop.landmark} · km {stop.km}
            {here ? ' · you are here' : ahead !== null && ahead > HERE_KM ? ` · ${kmText(ahead)} ahead, ~${d!.etaMin} min` : ahead !== null && ahead < -HERE_KM ? ' · behind you' : ''}
          </div>
        </div>

        <div className="card score-card">
          <ScoreBadge overall={sc.overall} stale={sc.stale} size="lg" />
          <div className="score-card-body">
            <div className="score-card-label">Washroom score</div>
            <ConfidencePill confidence={sc.confidence} stale={sc.stale} />
            <div className={`fresh ${sc.stale ? 'is-stale' : ''}`}>
              <IconClock size={14} /> {checkedText(sc.lastCheckedAt, now)}
            </div>
            <div className="muted small">
              {sc.recentCount} check{sc.recentCount === 1 ? '' : 's'} in the last 24 h · {sc.totalCount} in the last 30 days
            </div>
          </div>
        </div>

        {sc.stale ? (
          <Banner tone="warn" icon={<IconAlert size={18} />} title="Not checked recently">
            Nobody has checked this washroom in the last 24 hours{sc.lastCheckedAt ? ` (last check ${agoText(now - sc.lastCheckedAt)})` : ''}. Conditions may have changed. If you stop here, your check-in refreshes it for everyone.
          </Banner>
        ) : null}

        {stop.reauditOpen ? (
          <Banner tone="warn" icon={<IconShieldOff size={18} />} title="Women-safe tag removed, re-audit pending">
            {stop.reauditReason ?? 'A traveller reported a safety problem'}
            {stop.reauditAt ? ` (${agoText(now - stop.reauditAt)})` : ''}. We pulled the tag straight away and will re-check this stop.
          </Banner>
        ) : null}

        {dn.poorAfterDark && dn.night ? (
          <Banner tone={safety.usedNight ? 'warn' : 'caution'} icon={<IconMoon size={18} />} title={`After dark this washroom scores ${dn.night.overall.toFixed(1)}`}>
            From {dn.night.count} checks after 7 PM: {word('light', dn.night.attrs.light).toLowerCase()}, {word('lock', dn.night.attrs.lock).toLowerCase()}. Daytime checks score {dn.day ? dn.day.overall.toFixed(1) : '–'}.
          </Banner>
        ) : null}

        <section className="card breakdown">
          <h2 className="card-title">Score breakdown</h2>
          {sc.attrs ? (
            (Object.keys(ATTR_META) as Attr[]).map((k) => {
              const v = sc.attrs![k];
              const tone = attrTone(v);
              return (
                <div className="bar-row" key={k}>
                  <span className={`bar-icon tone-${tone}`}>{ATTR_META[k].icon}</span>
                  <span className="bar-label">{ATTR_META[k].label}</span>
                  <span className="bar-track">
                    <span className={`bar-fill fill-${tone}`} style={{ width: `${Math.max(4, v * 100)}%` }} />
                  </span>
                  <span className="bar-val">{(v * 10).toFixed(1)}</span>
                  <span className={`bar-word tone-text-${tone}`}>{word(k, v)}</span>
                </div>
              );
            })
          ) : (
            <p className="muted">No check-ins yet.</p>
          )}
          {dn.day && dn.night ? (
            <div className="daynight">
              <span>
                Day {dn.day.overall.toFixed(1)} <span className="muted">({dn.day.count})</span>
              </span>
              <span>
                <IconMoon size={13} /> After dark {dn.night.overall.toFixed(1)} <span className="muted">({dn.night.count})</span>
              </span>
            </div>
          ) : null}
          <p className="fine">Recent checks count most: a check's weight halves every 6 hours, and trusted checkers count more.</p>
        </section>

        <section className="card facts">
          <div className="fact">
            <IconToilet size={18} />
            <div>
              <div className="fact-label">Toilet type</div>
              <div className="fact-val">{TOILET_LABEL[stop.toiletType]}</div>
            </div>
          </div>
          <div className="fact">
            <IconDoor size={18} />
            <div>
              <div className="fact-label">Access</div>
              <div className="fact-val">
                <AccessPill access={sc.access ?? stop.listedAccess} fee={stop.paidFee} />
              </div>
              {sc.access && sc.access !== stop.listedAccess ? (
                <div className="fact-note">Listed as {accessLabel(stop.listedAccess, stop.paidFee).toLowerCase()}, travellers report otherwise.</div>
              ) : null}
            </div>
          </div>
          <div className="fact">
            <IconAttendant size={18} />
            <div>
              <div className="fact-label">Attendant</div>
              <div className="fact-val">{stop.hasAttendant ? 'Yes' : 'No'}</div>
            </div>
          </div>
          <div className="fact">
            <IconWoman size={18} />
            <div>
              <div className="fact-label">Women's washroom</div>
              <div className="fact-val">{stop.hasWomensWashroom ? 'Separate' : 'Shared'}</div>
            </div>
          </div>
          <div className="fact">
            <IconStore size={18} />
            <div>
              <div className="fact-label">Open</div>
              <div className="fact-val">{stop.openHours}</div>
            </div>
          </div>
        </section>

        <SafetyTags stop={stop} now={now} />

        {recent && recent.length > 0 ? (
          <section className="card recent">
            <h2 className="card-title">Recent checks</h2>
            {recent.slice(0, 4).map((r, i) => (
              <div className="recent-row" key={i}>
                <span className="recent-ago">{agoText(now - r.at)}</span>
                <span className="recent-chips">{(['water', 'lock', 'light', 'clean'] as Attr[]).map((k) => answerChip(k, r.answers[k]))}</span>
                <span className="recent-access">{accessLabel(r.answers.access)}</span>
              </div>
            ))}
          </section>
        ) : null}

        <CheckinCta stopId={stop.id} />

        <button className="link-btn" onClick={() => nav.sheet({ name: 'claim', stopId: stop.id })}>
          Own this stop? Claim it
        </button>
        <div className="spacer" />
      </div>

      <div className="decide-bar">
        <button className="btn btn-whatsapp" onClick={() => nav.sheet({ name: 'share', stopId: stop.id })} aria-label="Share plan on WhatsApp">
          <IconShare size={18} /> Share plan
        </button>
        <ExternalLink className="btn btn-primary btn-go" href={mapsDirectionsUrl(stop.lat, stop.lng)} onActivate={() => void pickStop(stop.id, rank)}>
          <IconGo size={18} /> Go
          <span className="btn-sub">Google Maps</span>
        </ExternalLink>
      </div>
    </div>
  );
}
