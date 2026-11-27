import { useEffect, useMemo } from 'react';
import { buildCompare, distanceAheadKm, HERE_KM } from '../../shared/compare';
import { agoText, dayTimeIST, durationText, kmText, mmss, timeIST } from '../../shared/format';
import { placeNear } from '../../shared/geo';
import { COOLDOWN_MS, DWELL_MS } from '../../shared/rules';
import { isNight } from '../../shared/scoring';
import type { SafetyFilter } from '../../shared/types';
import {
  IconAlert,
  IconAttendant,
  IconBookmark,
  IconCheck,
  IconClock,
  IconGo,
  IconLight,
  IconLock,
  IconMoon,
  IconPin,
  IconShare,
  IconShield,
  IconWifiOff,
  IconWoman,
} from '../components/Icons';
import { Banner, DemoDataLabel, ExternalLink, StopCard } from '../components/ui';
import { mapsDirectionsUrl } from '../../shared/share';
import { isOffline } from '../lib/api';
import { useNow } from '../lib/clock';
import {
  arrival,
  currentCorridor,
  distanceTo,
  lastCheckinAt,
  logCompare,
  linkToast,
  nav,
  routeLabel,
  saveReturnTrip,
  setFilter,
  stopById,
  tripStops,
  useApp,
} from '../lib/store';
import { HelpedCard } from './Home';

const CHIP_LABEL: Record<'lock' | 'light' | 'womensWashroom' | 'attendant', { label: string; icon: React.ReactNode }> = {
  lock: { label: 'Lock works', icon: <IconLock size={14} /> },
  light: { label: 'Well lit', icon: <IconLight size={14} /> },
  womensWashroom: { label: "Women's washroom", icon: <IconWoman size={14} /> },
  attendant: { label: 'Attendant', icon: <IconAttendant size={14} /> },
};

export function TripHeader() {
  const s = useApp();
  const c = currentCorridor();
  const trip = s.me?.trip;
  if (!c || !trip) return null;
  const km = s.gpsKm ?? trip.positionKm;
  return (
    <header className="trip-head">
      <div>
        <div className="trip-route">{routeLabel(c, trip.direction)}</div>
        <div className="trip-sub">
          <IconPin size={13} /> {c.highway} · near {placeNear(c.waypoints, km)} · km {km.toFixed(1)}
        </div>
      </div>
      <DemoDataLabel />
    </header>
  );
}

export function OfflineBanner() {
  const s = useApp();
  const now = useNow(30_000);
  if (!(s.simOffline || isOffline())) return null;
  return (
    <Banner tone="caution" icon={<IconWifiOff size={18} />} title="You're offline">
      Showing stops as last checked at {s.stopsAt ? timeIST(s.stopsAt) : 'your last sync'}.{' '}
      {s.queue.length ? `${s.queue.length} check-in${s.queue.length > 1 ? 's' : ''} waiting to sync.` : 'Check-ins will be saved on your phone.'}
      {s.stopsAt ? <span className="muted"> ({agoText(now - s.stopsAt)})</span> : null}
    </Banner>
  );
}

export function ArrivalBanner() {
  const s = useApp();
  const now = useNow(500);
  const a = arrival(s);
  if (!a) return null;
  const stop = stopById(a.stopId);
  if (!stop) return null;
  const isOwner = stop.ownerUserId === s.me?.user.id;
  const last = lastCheckinAt(stop.id);
  const retryAt = last !== null && now - last < COOLDOWN_MS ? last + COOLDOWN_MS : null;
  const queued = s.queue.some((q) => q.stopId === stop.id && q.userId === s.userId);
  const waited = now - a.arrivedAt;
  const left = DWELL_MS - waited;

  let content: React.ReactNode;
  if (isOwner) {
    content = <p className="arrive-text">Owners can't rate their own stop. Travellers' check-ins keep scores honest.</p>;
  } else if (queued) {
    content = <p className="arrive-text">Your check-in is saved on this phone and will post when you're back online.</p>;
  } else if (retryAt) {
    content = (
      <p className="arrive-text">
        <IconCheck size={15} /> You checked in here {agoText(now - last!)}. One check-in per stop every 6 hours: next one after {dayTimeIST(retryAt, now)}.
      </p>
    );
  } else if (left > 0) {
    content = (
      <>
        <div className="dwell">
          <div className="dwell-ring" style={{ ['--p' as string]: `${Math.min(1, waited / DWELL_MS) * 360}deg` }}>
            <span>{mmss(left)}</span>
          </div>
          <p className="arrive-text">
            Check-in opens after 2 minutes on site, so every report comes from someone who actually went in.
          </p>
        </div>
        <button className="btn btn-primary btn-block" disabled>
          <IconClock size={18} /> Check-in opens in {mmss(left)}
        </button>
      </>
    );
  } else {
    content = (
      <>
        <p className="arrive-text">Help the next traveller: 5 quick taps, about 15 seconds.</p>
        <button className="btn btn-primary btn-block btn-lg" onClick={() => nav.sheet({ name: 'checkin', stopId: stop.id })}>
          <IconCheck size={18} /> Rate the washroom · 5 taps
        </button>
      </>
    );
  }
  return (
    <div className="card arrive-card">
      <div className="arrive-kicker">
        <IconPin size={14} /> You're at
      </div>
      <button className="arrive-name" onClick={() => nav.openStop(stop.id)}>
        {stop.name}
      </button>
      {content}
    </div>
  );
}

function HeadingCard() {
  const s = useApp();
  const now = useNow(5000);
  const trip = s.me!.trip!;
  const a = arrival(s);
  if (!trip.pickedStopId || a?.stopId === trip.pickedStopId) return null;
  const stop = stopById(trip.pickedStopId);
  if (!stop) return null;
  const d = distanceTo(stop);
  if (!d) return null;
  const passed = d.km < -HERE_KM;
  if (passed && (s.visited.includes(stop.id) || lastCheckinAt(stop.id) !== null)) return null;
  return (
    <div className="card heading-card">
      <div className="heading-kicker">
        <IconGo size={14} /> {passed ? 'You passed your pick' : 'Heading to'}
      </div>
      <button className="heading-name" onClick={() => nav.openStop(stop.id)}>
        {stop.name}
      </button>
      <div className="heading-sub">
        {passed ? 'Pick another stop below.' : `${kmText(Math.max(0, d.km))} · about ${durationText(d.etaMin * 60_000)} · arriving ~${timeIST(now + d.etaMin * 60_000)}`}
      </div>
      {!passed ? (
        <div className="row-2">
          <ExternalLink className="btn btn-secondary" href={mapsDirectionsUrl(stop.lat, stop.lng)} onActivate={() => linkToast('maps')}>
            <IconGo size={16} /> Directions
          </ExternalLink>
          <button className="btn btn-whatsapp" onClick={() => nav.sheet({ name: 'share', stopId: stop.id })}>
            <IconShare size={16} /> Share plan
          </button>
        </div>
      ) : null}
    </div>
  );
}

function SafetyFilterBar({ filter }: { filter: SafetyFilter }) {
  return (
    <div className="filter">
      <button
        className={`filter-toggle ${filter.enabled ? 'on' : ''}`}
        role="switch"
        aria-checked={filter.enabled}
        onClick={() => setFilter({ enabled: !filter.enabled })}
      >
        <IconShield size={16} />
        <span>Women-safety filter</span>
        <span className="switch" aria-hidden>
          <i />
        </span>
      </button>
      {filter.enabled ? (
        <div className="chips">
          {(Object.keys(CHIP_LABEL) as (keyof typeof CHIP_LABEL)[]).map((k) => (
            <button key={k} className={`chip ${filter[k] ? 'on' : ''}`} aria-pressed={filter[k]} onClick={() => setFilter({ [k]: !filter[k] })}>
              {filter[k] ? <IconCheck size={13} /> : CHIP_LABEL[k].icon}
              {CHIP_LABEL[k].label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export default function StopsTab() {
  const s = useApp();
  const now = useNow(1000);
  const trip = s.me!.trip!;
  const c = currentCorridor();
  const stops = tripStops();
  const km = s.gpsKm ?? trip.positionKm;
  const result = useMemo(
    () => (c && stops.length ? buildCompare(stops, km, trip.direction, trip.filter, now, c.avgSpeedKmh) : null),
    // recompute when data, position, filter or the minute changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [stops, km, trip.direction, trip.filter, c, Math.floor(now / 60_000)],
  );
  const shownIds = result ? [...result.cards, ...result.alternatives].map((x) => x.stop.id) : [];
  useEffect(() => {
    if (result) logCompare(shownIds, result.cards.length, result.noMatch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shownIds.join(','), JSON.stringify(trip.filter)]);

  if (!c) return null;
  const savedReturn = s.me!.savedTrips.some((t) => t.corridorId === trip.corridorId && t.direction !== trip.direction);
  const remainingKm = trip.direction === 'up' ? c.lengthKm - km : km;
  const anyAhead = stops.some((st) => distanceAheadKm(st.km, km, trip.direction) > HERE_KM);
  const night = isNight(now);

  return (
    <div className="screen">
      <TripHeader />
      <OfflineBanner />
      <ArrivalBanner />
      <HeadingCard />

      <SafetyFilterBar filter={trip.filter} />

      <div className="section-head">
        <h2 className="section-title">{trip.filter.enabled ? 'Safe stops ahead' : 'Next stops ahead'}</h2>
        {night ? (
          <span className="night-note">
            <IconMoon size={13} /> After dark: safety uses night-time checks
          </span>
        ) : null}
      </div>

      {!result ? <div className="skeleton-card" /> : null}

      {result && result.cards.length > 0 ? (
        <div className="cards">
          {result.cards.map((x, i) => (
            <StopCard
              key={x.stop.id}
              stop={x.stop}
              distanceKm={x.distanceKm}
              etaMin={x.etaMin}
              now={now}
              rank={i + 1}
              picked={trip.pickedStopId === x.stop.id}
              onOpen={() => nav.openStop(x.stop.id, i + 1)}
            />
          ))}
        </div>
      ) : null}

      {result && result.noMatch && anyAhead ? (
        <Banner tone="warn" icon={<IconAlert size={18} />} title={`No stop in the next ${result.horizonKm} km meets all your safety checks`}>
          Here are the nearest alternatives and what each one is missing.
          {result.relax ? (
            <div className="banner-action">
              <button className="btn btn-secondary btn-sm" onClick={() => setFilter({ [result.relax!.key]: false })}>
                Show stops without "{CHIP_LABEL[result.relax.key as keyof typeof CHIP_LABEL]?.label ?? result.relax.key}" ({result.relax.matches})
              </button>
            </div>
          ) : null}
        </Banner>
      ) : null}

      {result && result.alternatives.length > 0 ? (
        <>
          <h3 className="subsection-title">{result.noMatch ? 'Nearest alternatives' : "Other stops nearby (don't meet all checks)"}</h3>
          <div className="cards">
            {result.alternatives.map((x) => (
              <StopCard
                key={x.stop.id}
                stop={x.stop}
                distanceKm={x.distanceKm}
                etaMin={x.etaMin}
                now={now}
                missing={x.safety.missing}
                picked={trip.pickedStopId === x.stop.id}
                onOpen={() => nav.openStop(x.stop.id)}
              />
            ))}
          </div>
        </>
      ) : null}

      {result && !anyAhead ? (
        <Banner tone="info" icon={<IconPin size={18} />} title={remainingKm < 1 ? "You've reached the end of the route" : 'No more stops listed ahead'}>
          Safe travels. Save your return trip so it's ready next time.
        </Banner>
      ) : null}

      <div className="cards bottom-cards">
        {s.me!.stats.checkins > 0 ? <HelpedCard helped={s.me!.stats.helped} checkins={s.me!.stats.checkins} /> : null}
        {!savedReturn ? (
          <div className="card return-prompt">
            <div>
              <div className="return-prompt-title">Coming back the same way?</div>
              <div className="return-prompt-sub">Save {routeLabel(c, trip.direction === 'up' ? 'down' : 'up')} to your home screen.</div>
            </div>
            <button className="btn btn-secondary btn-sm" onClick={() => saveReturnTrip()}>
              <IconBookmark size={15} /> Save
            </button>
          </div>
        ) : (
          <div className="fine center">
            <IconBookmark size={13} /> Return trip saved to your home screen.
          </div>
        )}
      </div>
    </div>
  );
}
