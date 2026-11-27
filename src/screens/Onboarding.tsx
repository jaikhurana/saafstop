import { useState } from 'react';
import type { Direction, PartyType } from '../../shared/types';
import { IconChevronLeft, IconChevronRight, IconShield, IconUser, IconUsers } from '../components/Icons';
import { DemoDataLabel } from '../components/ui';
import { ApiErr } from '../lib/api';
import { nav, startTrip, toast, useApp } from '../lib/store';

const PARTIES: { key: PartyType; label: string; hint: string }[] = [
  { key: 'solo', label: 'Just me', hint: 'Driving solo' },
  { key: 'couple', label: 'Two of us', hint: 'Couple or a friend' },
  { key: 'family', label: 'Family with kids', hint: 'Kids on board' },
  { key: 'friends', label: 'Group of friends', hint: '3 or more' },
  { key: 'elders', label: 'With elders', hint: 'Parents or grandparents' },
];

export default function Onboarding() {
  const s = useApp();
  const [step, setStep] = useState(0);
  const [route, setRoute] = useState<{ corridorId: string; direction: Direction } | null>(null);
  const [party, setParty] = useState<PartyType | null>(null);
  const [busy, setBusy] = useState(false);
  const canGoBack = step > 0 || (s.planning && !!s.me);

  const routes = s.corridors.flatMap((c) => [
    { corridorId: c.id, direction: 'up' as Direction, from: c.fromName, to: c.toName, highway: c.highway, km: c.lengthKm },
    { corridorId: c.id, direction: 'down' as Direction, from: c.toName, to: c.fromName, highway: c.highway, km: c.lengthKm },
  ]);

  async function finish(womenSafety: boolean) {
    if (!route || !party || busy) return;
    setBusy(true);
    try {
      await startTrip({ ...route, partyType: party, womenSafety });
    } catch (e) {
      toast(e instanceof ApiErr && e.offline ? 'You need a connection to start a trip.' : (e as Error).message, 'warn');
      setBusy(false);
    }
  }

  return (
    <div className="onb">
      <div className="onb-top">
        {canGoBack ? (
          <button className="icon-btn" aria-label="Back" onClick={() => (step > 0 ? setStep(step - 1) : nav.plan(false))}>
            <IconChevronLeft size={22} />
          </button>
        ) : (
          <span className="brand-mark" aria-hidden>
            S
          </span>
        )}
        <div className="onb-dots" aria-label={`Step ${step + 1} of 3`}>
          {[0, 1, 2].map((i) => (
            <i key={i} className={i <= step ? 'on' : ''} />
          ))}
        </div>
        <DemoDataLabel />
      </div>

      {step === 0 && (
        <div className="onb-step">
          <div className="onb-hero">
            <div className="brand">SaafStop</div>
            <h1>Know before you go.</h1>
            <p>Clean, lockable, well-lit washrooms on the highway, checked by travellers like you. No sign-up.</p>
          </div>
          <h2 className="onb-q">Where are you driving?</h2>
          <div className="choice-list">
            {routes.map((r) => (
              <button
                key={`${r.corridorId}-${r.direction}`}
                className="choice"
                onClick={() => {
                  setRoute({ corridorId: r.corridorId, direction: r.direction });
                  setStep(1);
                }}
              >
                <span className="choice-main">
                  <span className="choice-title">
                    {r.from} → {r.to}
                  </span>
                  <span className="choice-sub">
                    {r.highway} · {r.km} km
                  </span>
                </span>
                <IconChevronRight size={20} />
              </button>
            ))}
          </div>
        </div>
      )}

      {step === 1 && (
        <div className="onb-step">
          <h2 className="onb-q">Who's in the car?</h2>
          <p className="onb-help">So we can suggest the right kind of stop.</p>
          <div className="choice-list">
            {PARTIES.map((p) => (
              <button
                key={p.key}
                className="choice"
                onClick={() => {
                  setParty(p.key);
                  setStep(2);
                }}
              >
                <span className="choice-icon">{p.key === 'solo' ? <IconUser size={20} /> : <IconUsers size={20} />}</span>
                <span className="choice-main">
                  <span className="choice-title">{p.label}</span>
                  <span className="choice-sub">{p.hint}</span>
                </span>
                <IconChevronRight size={20} />
              </button>
            ))}
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="onb-step">
          <div className="onb-safety-icon">
            <IconShield size={30} />
          </div>
          <h2 className="onb-q">Travelling with women who want safety details?</h2>
          <p className="onb-help">
            We'll put lock, lighting and a separate women's washroom first, and hide stops that don't have them. You can change this any time.
          </p>
          <div className="onb-actions">
            <button className="btn btn-primary btn-lg" disabled={busy} onClick={() => finish(true)}>
              Yes, show safety details
            </button>
            <button className="btn btn-secondary btn-lg" disabled={busy} onClick={() => finish(false)}>
              No
            </button>
            <button className="btn btn-ghost" disabled={busy} onClick={() => finish(false)}>
              Skip this question
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
