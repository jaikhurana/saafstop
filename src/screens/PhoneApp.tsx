import { timeIST } from '../../shared/format';
import { IconList, IconLock, IconRoute, IconUser, IconWifi, IconWifiOff } from '../components/Icons';
import { isOffline } from '../lib/api';
import { useNow } from '../lib/clock';
import { nav, useApp } from '../lib/store';
import { CheckinSheet } from './CheckinSheet';
import Home from './Home';
import Onboarding from './Onboarding';
import { ClaimSheet, OtpSheet, QueuedSheet, ResultSheet, ShareSheet, UnlockedSheet } from './Sheets';
import StopDetail from './StopDetail';
import StopsTab from './StopsTab';
import RouteTab from './RouteTab';
import YouTab from './YouTab';

function StatusBar() {
  const now = useNow(1000);
  const s = useApp();
  const offline = s.simOffline || isOffline();
  return (
    <div className="statusbar">
      <span className="statusbar-time">{timeIST(now)}</span>
      <span className="statusbar-icons">
        {offline ? <IconWifiOff size={15} /> : <IconWifi size={15} />}
        <span className="battery" aria-hidden>
          <i />
        </span>
      </span>
    </div>
  );
}

function TabBar() {
  const s = useApp();
  const tabs = [
    { key: 'stops' as const, label: 'Stops', icon: <IconList size={22} /> },
    { key: 'route' as const, label: 'Route', icon: <IconRoute size={22} />, locked: !s.me?.stats.routeUnlocked },
    { key: 'you' as const, label: 'You', icon: <IconUser size={22} /> },
  ];
  return (
    <nav className="tabbar">
      {tabs.map((t) => (
        <button key={t.key} className={`tab ${s.tab === t.key && !s.page ? 'on' : ''}`} onClick={() => nav.tab(t.key)}>
          {t.icon}
          <span>
            {t.label}
            {t.locked ? <IconLock size={11} className="tab-lock" aria-label="locked" /> : null}
          </span>
        </button>
      ))}
    </nav>
  );
}

function SheetHost() {
  const s = useApp();
  const sh = s.sheet;
  if (!sh) return null;
  switch (sh.name) {
    case 'checkin':
      return <CheckinSheet stopId={sh.stopId} />;
    case 'otp':
      return <OtpSheet reason={sh.reason} />;
    case 'result':
      return <ResultSheet result={sh.result} />;
    case 'queued':
      return <QueuedSheet stopName={sh.stopName} />;
    case 'share':
      return <ShareSheet stopId={sh.stopId} />;
    case 'claim':
      return <ClaimSheet stopId={sh.stopId} />;
    case 'unlocked':
      return <UnlockedSheet />;
  }
}

function ToastView() {
  const s = useApp();
  if (!s.toast) return null;
  return (
    <div key={s.toast.id} className={`toast tone-${s.toast.tone}`} role="status">
      {s.toast.text}
    </div>
  );
}

export default function PhoneApp() {
  const s = useApp();
  let body: React.ReactNode;
  if (s.bootError) {
    body = (
      <div className="center-msg">
        <h2>Can't start SaafStop</h2>
        <p>{s.bootError}</p>
        <p className="muted">Is the server running? Try npm run dev.</p>
      </div>
    );
  } else if (!s.ready || !s.me) {
    body = <div className="center-msg muted">Loading…</div>;
  } else if (!s.me.trip) {
    const isNew = !s.me.user.prefs && s.me.savedTrips.length === 0 && s.me.stats.checkins === 0;
    body = isNew || s.planning ? <Onboarding /> : <Home />;
  } else {
    body = (
      <>
        <div className="app-scroll" id="app-scroll">
          {s.tab === 'stops' && <StopsTab />}
          {s.tab === 'route' && <RouteTab />}
          {s.tab === 'you' && <YouTab />}
        </div>
        <TabBar />
        {s.page?.name === 'detail' && <StopDetail stopId={s.page.stopId} rank={s.page.rank} />}
      </>
    );
  }
  return (
    <div className="app">
      <StatusBar />
      <div className="app-main">{body}</div>
      <SheetHost />
      <ToastView />
    </div>
  );
}
