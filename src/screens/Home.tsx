import { useState } from 'react';
import { dayTimeIST } from '../../shared/format';
import { istHour } from '../../shared/scoring';
import { IconBookmark, IconChevronRight, IconShield, IconSparkHeart } from '../components/Icons';
import { DemoDataLabel } from '../components/ui';
import { useNow } from '../lib/clock';
import { nav, routeLabel, startSavedTrip, toast, useApp } from '../lib/store';

export function HelpedCard({ helped, checkins }: { helped: number; checkins: number }) {
  return (
    <div className="card helped-card">
      <div className="helped-icon">
        <IconSparkHeart size={22} />
      </div>
      <div>
        <div className="helped-num">
          {helped} {helped === 1 ? 'traveller' : 'travellers'}
        </div>
        <div className="helped-text">
          {checkins === 0
            ? 'Check in once at a stop and your report helps everyone heading the same way.'
            : helped === 0
              ? 'helped so far. Your check-in is posted: travellers comparing this stop in the next 24 h will see it, and this count grows as they do.'
              : `helped by your ${checkins} check-in${checkins === 1 ? '' : 's'}: they compared or picked a stop with fresh data from you.`}
        </div>
      </div>
    </div>
  );
}

export default function Home() {
  const s = useApp();
  const now = useNow(30_000);
  const [busy, setBusy] = useState<string | null>(null);
  const me = s.me!;
  const h = istHour(now);
  const greeting = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  const name = me.user.name ?? 'traveller';

  return (
    <div className="app-scroll">
      <div className="home">
        <div className="home-head">
          <div>
            <div className="brand">SaafStop</div>
            <h1 className="home-greet">
              {greeting}, {name}
            </h1>
          </div>
          <DemoDataLabel />
        </div>

        {me.savedTrips.length > 0 ? (
          <section>
            <h2 className="section-title">Your saved trips</h2>
            {me.savedTrips.map((t) => {
              const c = s.corridors.find((x) => x.id === t.corridorId)!;
              return (
                <div key={t.id} className="card return-card">
                  <div className="return-kicker">
                    <IconBookmark size={15} /> {t.label} · saved {dayTimeIST(t.createdAt, now)}
                  </div>
                  <div className="return-route">{routeLabel(c, t.direction)}</div>
                  <div className="return-sub">
                    {c.highway} · {c.lengthKm} km{t.womenSafety ? ' · safety details on' : ''}
                  </div>
                  <button
                    className="btn btn-primary btn-block"
                    disabled={!!busy}
                    onClick={async () => {
                      setBusy(t.id);
                      try {
                        await startSavedTrip(t);
                      } catch (e) {
                        toast((e as Error).message, 'warn');
                      }
                      setBusy(null);
                    }}
                  >
                    {busy === t.id ? 'Starting…' : 'Start this trip'}
                  </button>
                </div>
              );
            })}
          </section>
        ) : null}

        <section>
          <HelpedCard helped={me.stats.helped} checkins={me.stats.checkins} />
        </section>

        <button className="card choice choice-card" onClick={() => nav.plan(true)}>
          <span className="choice-main">
            <span className="choice-title">Plan a new trip</span>
            <span className="choice-sub">Delhi – Chandigarh or Chandigarh – Manali</span>
          </span>
          <IconChevronRight size={20} />
        </button>

        <p className="fine">
          <IconShield size={14} /> Scores come from travellers' check-ins and show when they were last checked. Every score says when it was last checked.
        </p>
      </div>
    </div>
  );
}
