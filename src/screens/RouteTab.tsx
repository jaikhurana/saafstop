import { Fragment } from 'react';
import { distanceAheadKm, HERE_KM, reachableFrom } from '../../shared/compare';
import { checkedText, kmText, scoreText, scoreTone } from '../../shared/format';
import { IconLock, IconMoon, IconPin, IconShield, IconShieldOff } from '../components/Icons';
import { KindIcon } from '../components/ui';
import { useNow } from '../lib/clock';
import { currentCorridor, nav, routeLabel, tripStops, useApp } from '../lib/store';
import { OfflineBanner } from './StopsTab';

/** Schematic route strip: works with no map tiles and no internet. */
export default function RouteTab() {
  const s = useApp();
  const now = useNow(5000);
  const c = currentCorridor();
  const trip = s.me!.trip!;
  if (!c) return null;
  const unlocked = s.me!.stats.routeUnlocked;
  const km = s.gpsKm ?? trip.positionKm;
  const order = (a: number, b: number) => (trip.direction === 'up' ? a - b : b - a);
  const stops = [...tripStops()].sort((a, b) => order(a.km, b.km));
  const places = [...c.waypoints].sort((a, b) => order(a.km, b.km));

  type Item = { type: 'stop'; km: number; stop: (typeof stops)[number] } | { type: 'place'; km: number; name: string } | { type: 'you'; km: number };
  const items: Item[] = [
    ...stops.map((st) => ({ type: 'stop' as const, km: st.km, stop: st })),
    ...places.map((p) => ({ type: 'place' as const, km: p.km, name: p.name })),
    { type: 'you' as const, km },
  ].sort((a, b) => order(a.km, b.km) || (a.type === 'you' ? -1 : b.type === 'you' ? 1 : a.type === 'place' ? -1 : 1));

  const strip = (
    <div className="strip">
      {items.map((it, i) => {
        if (it.type === 'place') {
          return (
            <div key={`p${i}`} className="strip-place">
              <span className="strip-rail" />
              <span className="strip-place-name">
                {it.name} <span className="muted">km {it.km}</span>
              </span>
            </div>
          );
        }
        if (it.type === 'you') {
          return (
            <div key="you" className="strip-you">
              <span className="strip-rail" />
              <span className="you-dot">
                <IconPin size={14} />
              </span>
              <span className="you-label">You · km {km.toFixed(1)}</span>
            </div>
          );
        }
        const st = it.stop;
        const ahead = distanceAheadKm(st.km, km, trip.direction);
        const other = !reachableFrom(st, trip.direction);
        const tone = scoreTone(st.score.overall, st.score.stale);
        return (
          <Fragment key={st.id}>
            <button className={`strip-stop ${ahead < -HERE_KM ? 'is-behind' : ''} ${other ? 'is-other' : ''}`} onClick={() => unlocked && nav.openStop(st.id)} disabled={!unlocked}>
              <span className="strip-rail" />
              <span className={`strip-dot dot-${tone}`} />
              <span className="strip-body">
                <span className="strip-name">
                  <KindIcon kind={st.kind} size={14} /> {st.name}
                  {st.womenSafeTag ? <IconShield size={14} className="tone-text-good" /> : null}
                  {st.reauditOpen ? <IconShieldOff size={14} className="tone-text-warn" /> : null}
                  {st.dayNight.poorAfterDark ? <IconMoon size={14} className="tone-text-caution" /> : null}
                </span>
                <span className="strip-meta">
                  km {st.km}
                  {ahead > HERE_KM ? ` · ${kmText(ahead)} ahead` : ahead < -HERE_KM ? ' · behind you' : ' · here'}
                  {other ? ' · other carriageway' : ''} · {checkedText(st.score.lastCheckedAt, now).toLowerCase()}
                </span>
              </span>
              <span className={`strip-score tone-${tone}`}>{scoreText(st.score.overall)}</span>
            </button>
          </Fragment>
        );
      })}
    </div>
  );

  return (
    <div className="screen">
      <header className="trip-head">
        <div>
          <div className="trip-route">Whole route</div>
          <div className="trip-sub">
            {routeLabel(c, trip.direction)} · {c.highway} · {stops.length} stops
          </div>
        </div>
      </header>
      <OfflineBanner />
      {unlocked ? (
        <>
          <p className="fine">Schematic view, drawn on the phone: works without internet or map tiles. Tap a stop for details.</p>
          {strip}
        </>
      ) : (
        <div className="locked">
          <div className="locked-preview" aria-hidden>
            {strip}
          </div>
          <div className="locked-cta card">
            <div className="locked-icon">
              <IconLock size={26} />
            </div>
            <h2>Give one, get the whole route</h2>
            <p>
              Check in once at any stop to unlock all {stops.length} stops on {routeLabel(c, trip.direction)}. One check-in keeps the data fresh for everyone behind you.
            </p>
            <button className="btn btn-primary btn-block" onClick={() => nav.tab('stops')}>
              See the next stops
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
