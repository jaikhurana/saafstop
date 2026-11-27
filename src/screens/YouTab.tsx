import { useState } from 'react';
import { agoText, dayTimeIST } from '../../shared/format';
import { IconBookmark, IconCheck, IconShield, IconX } from '../components/Icons';
import { useNow } from '../lib/clock';
import { deleteSavedTrip, endTrip, routeLabel, saveReturnTrip, toast, useApp } from '../lib/store';
import { HelpedCard } from './Home';

export default function YouTab() {
  const s = useApp();
  const now = useNow(30_000);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const me = s.me!;
  const trip = me.trip!;
  const c = s.corridors.find((x) => x.id === trip.corridorId)!;
  const savedReturn = me.savedTrips.some((t) => t.corridorId === trip.corridorId && t.direction !== trip.direction);
  const trustWord = me.user.trust >= 1.2 ? 'Trusted checker' : me.user.trust >= 0.8 ? 'Checker' : 'New checker';

  return (
    <div className="screen">
      <header className="trip-head">
        <div>
          <div className="trip-route">{me.user.name ?? 'You'}</div>
          <div className="trip-sub">
            {me.user.verified ? (
              <>
                <IconCheck size={13} /> Verified {me.user.phone ?? ''} · {trustWord}
              </>
            ) : (
              'No account needed. We verify your phone once, at your first check-in.'
            )}
          </div>
        </div>
      </header>

      <HelpedCard helped={me.stats.helped} checkins={me.stats.checkins} />

      <section>
        <h2 className="section-title">Saved trips</h2>
        {me.savedTrips.length === 0 ? <p className="muted small">None yet.</p> : null}
        {me.savedTrips.map((t) => {
          const tc = s.corridors.find((x) => x.id === t.corridorId)!;
          return (
            <div key={t.id} className="card list-row">
              <IconBookmark size={18} />
              <div className="list-main">
                <div className="list-title">{routeLabel(tc, t.direction)}</div>
                <div className="list-sub">
                  {t.label} · {tc.highway}
                </div>
              </div>
              <button className="icon-btn" aria-label="Remove saved trip" onClick={() => deleteSavedTrip(t.id).catch((e) => toast(e.message, 'warn'))}>
                <IconX size={18} />
              </button>
            </div>
          );
        })}
        {!savedReturn ? (
          <button className="btn btn-secondary btn-block" onClick={() => saveReturnTrip()}>
            <IconBookmark size={16} /> Save return trip ({routeLabel(c, trip.direction === 'up' ? 'down' : 'up')})
          </button>
        ) : null}
      </section>

      <section>
        <h2 className="section-title">Your check-ins</h2>
        {me.stats.recent.length === 0 ? <p className="muted small">No check-ins yet. Your first one unlocks the whole-route view.</p> : null}
        {me.stats.recent.map((r) => (
          <div key={r.id} className="card list-row">
            <IconCheck size={18} />
            <div className="list-main">
              <div className="list-title">{r.stopName}</div>
              <div className="list-sub">
                {dayTimeIST(r.at, now)} · {agoText(now - r.at)}
              </div>
            </div>
          </div>
        ))}
      </section>

      <section>
        <button
          className={`btn btn-block ${confirmEnd ? 'btn-danger' : 'btn-ghost'}`}
          onClick={() => {
            if (!confirmEnd) {
              setConfirmEnd(true);
              setTimeout(() => setConfirmEnd(false), 4000);
              return;
            }
            void endTrip();
          }}
        >
          {confirmEnd ? 'Tap again to end this trip' : 'End this trip'}
        </button>
        <p className="fine">
          <IconShield size={13} /> Prototype. Stop names are invented and scores are demo data. "Claim your stop" and moderation are stubs.
        </p>
      </section>
    </div>
  );
}
