import { useEffect, useState } from 'react';
import { distanceAheadKm, HERE_KM, reachableFrom } from '../../shared/compare';
import { dayTimeIST, durationText, kmText } from '../../shared/format';
import { haversineM } from '../../shared/geo';
import { GEOFENCE_M } from '../../shared/rules';
import { IconChevronDown, IconX } from '../components/Icons';
import { api } from '../lib/api';
import { IS_PREVIEW } from '../lib/mode';
import { PlayIcon, videoLengthLabel } from './VideoModal';
import { useNow } from '../lib/clock';
import {
  arrival,
  clockStep,
  currentCorridor,
  driveTo,
  gpsPoint,
  moveTo,
  resetAll,
  routeLabel,
  setOpenExternal,
  setSimOffline,
  stopById,
  switchUser,
  toast,
  tripStops,
  useApp,
} from '../lib/store';

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="dp-section">
      <div className="dp-title">{title}</div>
      {hint ? <div className="dp-hint">{hint}</div> : null}
      {children}
    </section>
  );
}

function Toggle({ on, onChange, label, sub }: { on: boolean; onChange: (v: boolean) => void; label: string; sub?: string }) {
  return (
    <button className={`dp-toggle ${on ? 'on' : ''}`} role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <span>
        <span className="dp-toggle-label">{label}</span>
        {sub ? <span className="dp-toggle-sub">{sub}</span> : null}
      </span>
      <span className="switch" aria-hidden>
        <i />
      </span>
    </button>
  );
}

export default function DemoPanel({ onClose, onWatchVideo }: { onClose: () => void; onWatchVideo: () => void }) {
  const s = useApp();
  const now = useNow(1000);
  const [collapsed, setCollapsed] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [demoStart, setDemoStart] = useState<number | null>(null);

  useEffect(() => {
    api.get<{ demoStart: number }>('/api/demo/state', { harness: true }).then((r) => setDemoStart(r.demoStart)).catch(() => {});
  }, [s.userId]);

  const trip = s.me?.trip ?? null;
  const c = currentCorridor();
  const km = s.gpsKm ?? trip?.positionKm ?? 0;
  const stops = tripStops().filter((x) => trip && reachableFrom(x, trip.direction));
  const ahead = trip
    ? stops
        .map((x) => ({ x, d: distanceAheadKm(x.km, km, trip.direction) }))
        .filter((o) => o.d > HERE_KM)
        .sort((a, b) => a.d - b.d)
    : [];
  const next = ahead[0] ?? null;
  const a = arrival(s);
  const here = a ? stopById(a.stopId) : null;
  const pos = gpsPoint();
  const hereDist = here && pos ? Math.round(haversineM(pos, here)) : null;
  const picked = trip?.pickedStopId ? stopById(trip.pickedStopId) : null;
  const sliderVal = trip && c ? (trip.direction === 'up' ? km : c.lengthKm - km) : 0;
  const forward = (d: number) => (trip?.direction === 'up' ? km + d : km - d);
  const currentPersona = s.personas.find((p) => p.id && p.id === s.userId)?.key ?? 'new';

  async function run(key: string, fn: () => Promise<unknown>) {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      toast((e as Error).message, 'warn');
    }
    setBusy(null);
  }

  return (
    <div className={`dp ${collapsed ? 'is-collapsed' : ''}`}>
      <div className="dp-head">
        <div>
          <div className="dp-kicker">Demo tools</div>
          <div className="dp-sub">Not part of the product: they stand in for GPS, time and network.</div>
          {IS_PREVIEW ? <div className="dp-preview">Hosted preview: the same app, with its SQLite database running in this browser tab.</div> : null}
          <button className="dp-video" onClick={onWatchVideo}>
            <PlayIcon size={14} /> Watch the demo video{videoLengthLabel() ? ` · ${videoLengthLabel()}` : ''}
          </button>
        </div>
        <div className="dp-head-actions">
          <button className="icon-btn dp-collapse" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? 'Expand demo tools' : 'Collapse demo tools'}>
            <IconChevronDown size={20} style={{ transform: collapsed ? 'rotate(-90deg)' : undefined }} />
          </button>
          <button className="icon-btn dp-close" onClick={onClose} aria-label="Close demo tools">
            <IconX size={20} />
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="dp-body">
          <Section title="Switch user">
            <div className="dp-personas">
              {s.personas.map((p) => (
                <button
                  key={p.key}
                  className={`dp-persona ${currentPersona === p.key ? 'on' : ''}`}
                  disabled={!!busy}
                  onClick={() => run(`p-${p.key}`, () => switchUser(p))}
                >
                  <span className="dp-persona-name">{p.label}</span>
                  <span className="dp-persona-blurb">{p.blurb}</span>
                </button>
              ))}
            </div>
          </Section>

          <Section title="Simulate driving" hint={trip ? undefined : 'Start a trip in the app to drive.'}>
            {trip && c ? (
              <>
                <div className="dp-route">
                  <span>{routeLabel(c, trip.direction)}</span>
                  <span className="mono">km {km.toFixed(2)}</span>
                </div>
                <input
                  className="dp-slider"
                  type="range"
                  min={0}
                  max={c.lengthKm}
                  step={0.05}
                  value={sliderVal}
                  aria-label="Position along the route"
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    moveTo(trip.direction === 'up' ? v : c.lengthKm - v);
                  }}
                />
                <div className="dp-readout">
                  {here ? (
                    <span className="dp-at">
                      At {here.name} ({hereDist} m, inside the {GEOFENCE_M} m geofence)
                    </span>
                  ) : next ? (
                    <span>
                      Next stop: {next.x.name} in {kmText(next.d)}
                    </span>
                  ) : (
                    <span>No more stops ahead</span>
                  )}
                </div>
                <div className="dp-btns">
                  <button className="dp-btn" disabled={s.driving} onClick={() => moveTo(forward(-1))}>
                    ◀ 1 km
                  </button>
                  <button className="dp-btn dp-btn-primary" disabled={!next || s.driving} onClick={() => next && driveTo(next.x.km)}>
                    Drive to next stop ▶
                  </button>
                  {picked && a?.stopId !== picked.id ? (
                    <button className="dp-btn dp-btn-primary" disabled={s.driving} onClick={() => driveTo(picked.km)}>
                      Drive to my pick
                    </button>
                  ) : null}
                  {next ? (
                    <button className="dp-btn" disabled={s.driving} onClick={() => moveTo(trip.direction === 'up' ? next.x.km - 1 : next.x.km + 1)}>
                      1 km before next
                    </button>
                  ) : null}
                  {here ? (
                    <button className="dp-btn" disabled={s.driving} onClick={() => moveTo(forward(0.5))}>
                      Leave stop
                    </button>
                  ) : null}
                </div>
              </>
            ) : null}
          </Section>

          <Section title="Demo clock" hint="Scores, confidence, dwell and the 6 h limit all follow this clock.">
            <div className="dp-clock">
              <span className="dp-clock-time">{dayTimeIST(now, demoStart ?? now)}</span>
              {demoStart ? <span className="dp-clock-off">{now - demoStart > 60_000 ? `+${durationText(now - demoStart)} since demo start` : 'demo start'}</span> : null}
            </div>
            <div className="dp-btns">
              <button className="dp-btn dp-btn-primary" disabled={!!busy} onClick={() => run('dwell', () => clockStep('dwell'))}>
                Skip dwell (+2 min)
              </button>
              <button className="dp-btn" disabled={!!busy} onClick={() => run('6h', () => clockStep('6h'))}>
                +6 h
              </button>
              <button className="dp-btn" disabled={!!busy} onClick={() => run('24h', () => clockStep('24h'))}>
                +24 h
              </button>
              <button className="dp-btn" disabled={!!busy} onClick={() => run('creset', () => clockStep('reset'))}>
                ↺ 4:30 PM
              </button>
            </div>
          </Section>

          <Section title="Network">
            <Toggle
              on={s.simOffline}
              onChange={setSimOffline}
              label="Simulate offline"
              sub={s.queue.length ? `${s.queue.length} check-in${s.queue.length > 1 ? 's' : ''} queued on the phone` : 'Check-ins queue on the phone and sync later'}
            />
            <Toggle on={s.openExternal} onChange={setOpenExternal} label="Open Maps / WhatsApp in a new tab" sub="Turn off to stay on this tab while recording" />
          </Section>

          <Section title="Data">
            <div className="dp-btns">
              <button
                className={`dp-btn ${confirmReset ? 'dp-btn-danger' : ''}`}
                disabled={!!busy}
                onClick={() => {
                  if (!confirmReset) {
                    setConfirmReset(true);
                    setTimeout(() => setConfirmReset(false), 4000);
                    return;
                  }
                  setConfirmReset(false);
                  void run('reset', resetAll);
                }}
              >
                {busy === 'reset' ? 'Resetting…' : confirmReset ? 'Click again to reset everything' : 'Reset all data to seed'}
              </button>
              {IS_PREVIEW ? (
                <a className="dp-btn" href="#admin">
                  Open /admin
                </a>
              ) : (
                <a className="dp-btn" href="/admin" target="_blank" rel="noreferrer">
                  Open /admin ↗
                </a>
              )}
            </div>
            <div className="dp-hint">Stop names are invented, scores are made up. OTP code: 2468.</div>
          </Section>
        </div>
      )}
    </div>
  );
}
