import { useEffect, useRef, useState } from 'react';
import { CONFIDENCE_LABEL, scoreText } from '../../shared/format';
import type { Attr } from '../../shared/types';
import { IconAlert, IconBookmark, IconCheck, IconChevronRight, IconCopy, IconRoute, IconShare, IconShieldOff, IconSync } from '../components/Icons';
import { Banner, ConfidencePill, ExternalLink, Sheet } from '../components/ui';
import { whatsappUrl } from '../../shared/share';
import { ApiErr } from '../lib/api';
import {
  claimStop,
  linkToast,
  nav,
  saveReturnTrip,
  sendOtp,
  sharePlan,
  shareText,
  stopById,
  toast,
  useApp,
  verifyOtp,
} from '../lib/store';
import type { CheckinResult } from '../lib/types';

// ----------------------------------------------------------------- OTP
export function OtpSheet({ reason }: { reason: 'checkin' | 'sync' }) {
  const [phone, setPhone] = useState('');
  const [req, setReq] = useState<{ requestId: string; phone: string; demoCode: string } | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (req) codeRef.current?.focus();
  }, [req]);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      setReq(await sendOtp(phone));
      setCode('');
    } catch (e) {
      setError(e instanceof ApiErr && e.offline ? 'You need a connection to verify. Your check-in is safe on this phone.' : (e as Error).message);
    }
    setBusy(false);
  }

  async function verify() {
    if (!req) return;
    setBusy(true);
    setError(null);
    try {
      await verifyOtp(req.requestId, code);
    } catch (e) {
      setError((e as Error).message);
      setCode('');
      codeRef.current?.focus();
    }
    setBusy(false);
  }

  return (
    <Sheet title="One quick verification" onClose={busy ? undefined : nav.closeSheet}>
      <p className="sheet-sub">
        {reason === 'sync' ? 'Before we post your saved check-in: ' : ''}We verify a phone number once, at your first check-in, so every report comes from a real traveller. No password, no sign-up form, no spam.
      </p>
      {!req ? (
        <>
          <label className="field">
            <span className="field-label">Mobile number</span>
            <span className="phone-input">
              <span className="phone-prefix">+91</span>
              <input
                inputMode="numeric"
                autoComplete="tel-national"
                placeholder="98765 43210"
                value={phone}
                maxLength={11}
                onChange={(e) => setPhone(e.target.value.replace(/[^\d ]/g, ''))}
                onKeyDown={(e) => e.key === 'Enter' && send()}
                autoFocus
              />
            </span>
          </label>
          {error ? (
            <div className="form-error" role="alert">
              <IconAlert size={16} /> {error}
            </div>
          ) : null}
          <button className="btn btn-primary btn-block btn-lg" disabled={busy || phone.replace(/\D/g, '').length < 10} onClick={send}>
            {busy ? 'Sending…' : 'Send code'}
          </button>
        </>
      ) : (
        <>
          <label className="field">
            <span className="field-label">Enter the 4-digit code sent to {req.phone}</span>
            <input
              ref={codeRef}
              className="otp-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={4}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              onKeyDown={(e) => e.key === 'Enter' && code.length === 4 && verify()}
              aria-label="One-time code"
            />
          </label>
          <div className="demo-hint">
            Demo build: no SMS is sent. The code is always <b>{req.demoCode}</b>.
          </div>
          {error ? (
            <div className="form-error" role="alert">
              <IconAlert size={16} /> {error}
            </div>
          ) : null}
          <button className="btn btn-primary btn-block btn-lg" disabled={busy || code.length !== 4} onClick={verify}>
            {busy ? 'Checking…' : reason === 'sync' ? 'Verify and sync' : 'Verify and post check-in'}
          </button>
          <button className="btn btn-ghost btn-block" disabled={busy} onClick={() => setReq(null)}>
            Change number
          </button>
        </>
      )}
    </Sheet>
  );
}

// ----------------------------------------------------------------- result
function CountUp({ from, to, ms = 1100 }: { from: number | null; to: number | null; ms?: number }) {
  const [v, setV] = useState(from ?? to ?? 0);
  useEffect(() => {
    if (to === null) return;
    const start = performance.now();
    const a = from ?? to;
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / ms);
      const eased = 1 - Math.pow(1 - p, 3);
      setV(a + (to - a) * eased);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    const delay = setTimeout(() => (raf = requestAnimationFrame(step)), 350);
    return () => {
      clearTimeout(delay);
      cancelAnimationFrame(raf);
    };
  }, [from, to, ms]);
  return <>{to === null ? '–' : v.toFixed(1)}</>;
}

const ATTR_WORD: Record<Attr, string> = { water: 'water', lock: 'lock', light: 'lighting', clean: 'cleanliness' };

export function ResultSheet({ result }: { result: CheckinResult }) {
  const s = useApp();
  const b = result.before;
  const a = result.after;
  const delta = a.overall !== null && b.overall !== null ? a.overall - b.overall : null;
  const trip = s.me?.trip;
  const savedReturn = !!trip && s.me!.savedTrips.some((t) => t.corridorId === trip.corridorId && t.direction !== trip.direction);
  const tone = (x: number | null) => (x === null ? 'muted' : x >= 7 ? 'good' : x >= 4.5 ? 'caution' : 'warn');

  return (
    <Sheet title={result.queued ? 'Synced: your check-in is posted' : 'Thanks, your check-in is posted'} onClose={nav.closeSheet}>
      <p className="sheet-sub">{result.stop.name} · score updated for everyone heading this way</p>
      <div className="delta">
        <div className="delta-col">
          <div className="delta-label">Before</div>
          <div className={`delta-score tone-text-${tone(b.overall)} is-old`}>{scoreText(b.overall)}</div>
          <ConfidencePill confidence={b.confidence} stale={b.stale} />
        </div>
        <IconChevronRight size={26} className="delta-arrow" />
        <div className="delta-col">
          <div className="delta-label">Now</div>
          <div className={`delta-score tone-text-${tone(a.overall)}`}>
            <CountUp from={b.overall} to={a.overall} />
          </div>
          <ConfidencePill confidence={a.confidence} stale={a.stale} />
        </div>
      </div>
      <div className="delta-foot">
        <IconCheck size={15} /> Checked just now
        {delta !== null && Math.abs(delta) >= 0.05 ? ` · ${delta > 0 ? '+' : ''}${delta.toFixed(1)} points` : ' · score confirmed'}
        {b.confidence !== a.confidence ? ` · confidence ${CONFIDENCE_LABEL[b.confidence].split(' ')[0].toLowerCase()} → ${CONFIDENCE_LABEL[a.confidence].split(' ')[0].toLowerCase()}` : ''}
      </div>

      {result.tagPulled ? (
        <Banner tone="warn" icon={<IconShieldOff size={18} />} title="Women-safe tag removed">
          {result.tagPulled}. We pulled the tag at once and sent the stop for re-audit. Thank you for flagging it.
        </Banner>
      ) : null}
      {result.mismatch.length > 0 && !result.tagPulled ? (
        <Banner tone="caution" icon={<IconAlert size={18} />} title="You saw something different">
          Your {result.mismatch.map((m) => ATTR_WORD[m as Attr]).join(' and ')} report differs from what we showed. Fresh reports count most, so the score has moved.
        </Banner>
      ) : null}

      {result.firstCheckin ? (
        <button
          className="btn btn-primary btn-block btn-lg unlock-btn"
          onClick={() => {
            nav.closeSheet();
            nav.tab('route');
          }}
        >
          <IconRoute size={18} /> You unlocked the whole route
        </button>
      ) : null}
      {!savedReturn && trip ? (
        <button className="btn btn-secondary btn-block" onClick={() => saveReturnTrip()}>
          <IconBookmark size={16} /> Save your return trip
        </button>
      ) : null}
      {!result.firstCheckin ? (
        <button className="btn btn-ghost btn-block" onClick={nav.closeSheet}>
          Done
        </button>
      ) : null}
    </Sheet>
  );
}

export function QueuedSheet({ stopName }: { stopName: string }) {
  return (
    <Sheet title="Saved on your phone" onClose={nav.closeSheet}>
      <div className="queued">
        <div className="queued-icon">
          <IconSync size={28} />
        </div>
        <p>
          No network right now. Your check-in at <b>{stopName}</b> is stored on this phone with the time you made it, and posts automatically when you're back online.
        </p>
      </div>
      <button className="btn btn-primary btn-block" onClick={nav.closeSheet}>
        Got it
      </button>
    </Sheet>
  );
}

export function UnlockedSheet() {
  return (
    <Sheet title="Whole route unlocked" onClose={nav.closeSheet}>
      <p className="sheet-sub">Thanks for checking in. You can now see every stop on your route.</p>
      <button
        className="btn btn-primary btn-block"
        onClick={() => {
          nav.closeSheet();
          nav.tab('route');
        }}
      >
        See the route
      </button>
    </Sheet>
  );
}

// ----------------------------------------------------------------- share
export function ShareSheet({ stopId }: { stopId: string }) {
  const text = shareText(stopId);
  const [copied, setCopied] = useState(false);
  return (
    <Sheet title="Share your stop plan" onClose={nav.closeSheet}>
      <p className="sheet-sub">Send it to the family group or the car behind you.</p>
      <pre className="share-preview">{text}</pre>
      <ExternalLink
        className="btn btn-whatsapp btn-block btn-lg"
        href={whatsappUrl(text)}
        onActivate={() => {
          void sharePlan(stopId);
          linkToast('whatsapp');
          setTimeout(nav.closeSheet, 0);
        }}
      >
        <IconShare size={18} /> Send on WhatsApp
      </ExternalLink>
      <button
        className="btn btn-secondary btn-block"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
          } catch {
            toast("Couldn't copy here. Select the text instead.", 'warn');
          }
          await sharePlan(stopId);
        }}
      >
        <IconCopy size={16} /> {copied ? 'Copied' : 'Copy message'}
      </button>
    </Sheet>
  );
}

// ----------------------------------------------------------------- claim (stub)
export function ClaimSheet({ stopId }: { stopId: string }) {
  const stop = stopById(stopId);
  const [form, setForm] = useState({ ownerName: '', phone: '', role: 'owner', note: '' });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Sheet title="Claim your stop" onClose={nav.closeSheet}>
      <div className="stub-label">Stub · records interest only</div>
      {done ? (
        <>
          <p className="sheet-sub">
            Thanks. We've noted your interest in {stop?.name}. An owner dashboard isn't built in this prototype, so nobody will call you.
          </p>
          <button className="btn btn-primary btn-block" onClick={nav.closeSheet}>
            Close
          </button>
        </>
      ) : (
        <>
          <p className="sheet-sub">
            Run {stop?.name}? Tell us and we'll get in touch when owner tools launch. Owners can never rate their own stop.
          </p>
          <label className="field">
            <span className="field-label">Your name</span>
            <input value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} />
          </label>
          <label className="field">
            <span className="field-label">Mobile number</span>
            <input inputMode="numeric" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="98765 43210" />
          </label>
          <div className="field">
            <span className="field-label">Your role</span>
            <div className="seg seg-3">
              {['owner', 'manager', 'staff'].map((r) => (
                <button key={r} className={`seg-btn ${form.role === r ? 'on' : ''}`} onClick={() => setForm({ ...form, role: r })}>
                  {r[0].toUpperCase() + r.slice(1)}
                </button>
              ))}
            </div>
          </div>
          {error ? (
            <div className="form-error" role="alert">
              <IconAlert size={16} /> {error}
            </div>
          ) : null}
          <button
            className="btn btn-primary btn-block"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await claimStop(stopId, form);
                setDone(true);
              } catch (e) {
                setError((e as Error).message);
              }
              setBusy(false);
            }}
          >
            Register interest
          </button>
          <p className="fine center">Demo only: details stay in the local database.</p>
        </>
      )}
    </Sheet>
  );
}
