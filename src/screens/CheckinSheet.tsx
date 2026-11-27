import { useState } from 'react';
import type { Access } from '../../shared/types';
import { IconAlert, IconClean, IconDoor, IconLight, IconLock, IconUser, IconWater } from '../components/Icons';
import { Sheet } from '../components/ui';
import type { ApiErr } from '../lib/api';
import { nav, stopById, submitCheckin, useApp } from '../lib/store';

type Q = 'water' | 'lock' | 'light' | 'clean' | 'access';

const QUESTIONS: { key: Q; label: string; icon: React.ReactNode; options: { v: number | Access; label: string; tone: string }[] }[] = [
  {
    key: 'water', label: 'Water', icon: <IconWater size={18} />,
    options: [{ v: 1, label: 'Running', tone: 'good' }, { v: 0, label: 'No water', tone: 'warn' }],
  },
  {
    key: 'lock', label: 'Door lock', icon: <IconLock size={18} />,
    options: [{ v: 1, label: 'Works', tone: 'good' }, { v: 0, label: 'Broken / none', tone: 'warn' }],
  },
  {
    key: 'light', label: 'Lighting', icon: <IconLight size={18} />,
    options: [{ v: 1, label: 'Bright', tone: 'good' }, { v: 0.5, label: 'Dim', tone: 'caution' }, { v: 0, label: 'Dark', tone: 'warn' }],
  },
  {
    key: 'clean', label: 'Cleanliness', icon: <IconClean size={18} />,
    options: [{ v: 1, label: 'Clean', tone: 'good' }, { v: 0.5, label: 'Okay', tone: 'caution' }, { v: 0, label: 'Dirty', tone: 'warn' }],
  },
  {
    key: 'access', label: 'Who can use it', icon: <IconDoor size={18} />,
    options: [{ v: 'free', label: 'Free', tone: 'good' }, { v: 'customers', label: 'Customers', tone: 'caution' }, { v: 'paid', label: 'Paid', tone: 'neutral' }],
  },
];

export function CheckinSheet({ stopId }: { stopId: string }) {
  const s = useApp();
  const stop = stopById(stopId);
  const [answers, setAnswers] = useState<Partial<Record<Q, number | Access>>>({});
  const [alone, setAlone] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiErr | null>(null);
  const done = QUESTIONS.filter((q) => answers[q.key] !== undefined).length;
  const offline = s.simOffline;

  async function submit() {
    if (done < 5 || busy) return;
    setBusy(true);
    setError(null);
    const err = await submitCheckin(
      stopId,
      {
        water: answers.water as number,
        lock: answers.lock as number,
        light: answers.light as number,
        clean: answers.clean as number,
        access: answers.access as Access,
      },
      alone,
    );
    setBusy(false);
    if (err) setError(err);
  }

  return (
    <Sheet title={<>How was the washroom?</>} onClose={busy ? undefined : nav.closeSheet} tall>
      <p className="sheet-sub">
        {stop?.name} · tap one answer per row
      </p>
      <div className="qs">
        {QUESTIONS.map((q) => (
          <div className="q" key={q.key}>
            <div className="q-label">
              {q.icon}
              {q.label}
            </div>
            <div className={`seg seg-${q.options.length}`} role="radiogroup" aria-label={q.label}>
              {q.options.map((o) => (
                <button
                  key={String(o.v)}
                  role="radio"
                  aria-checked={answers[q.key] === o.v}
                  className={`seg-btn tone-${o.tone} ${answers[q.key] === o.v ? 'on' : ''}`}
                  onClick={() => setAnswers({ ...answers, [q.key]: o.v })}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
        ))}
        <div className="q q-optional">
          <div className="q-label">
            <IconUser size={18} />
            Went in alone? <span className="muted">(optional)</span>
          </div>
          <div className="seg seg-2" role="radiogroup" aria-label="Went in alone">
            {[
              { v: true, label: 'Yes' },
              { v: false, label: 'No' },
            ].map((o) => (
              <button key={String(o.v)} role="radio" aria-checked={alone === o.v} className={`seg-btn ${alone === o.v ? 'on' : ''}`} onClick={() => setAlone(alone === o.v ? null : o.v)}>
                {o.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error ? (
        <div className="form-error" role="alert">
          <IconAlert size={16} /> {error.message}
        </div>
      ) : null}

      <button className="btn btn-primary btn-block btn-lg" disabled={done < 5 || busy} onClick={submit}>
        {busy ? 'Posting…' : done < 5 ? `${done} of 5 answered` : offline ? 'Save check-in (offline)' : 'Post check-in'}
      </button>
      <p className="fine center">Your check-in shows as "checked just now" to everyone heading this way.</p>
    </Sheet>
  );
}
