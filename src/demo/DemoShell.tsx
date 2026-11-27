import { useEffect, useState } from 'react';
import PhoneApp from '../screens/PhoneApp';
import { boot } from '../lib/store';
import DemoPanel from './DemoPanel';
import VideoModal, { PlayIcon } from './VideoModal';

export default function DemoShell() {
  const [drawer, setDrawer] = useState(false);
  const [video, setVideo] = useState(false);
  useEffect(() => {
    void boot();
  }, []);
  return (
    <div className="shell">
      <div className="phone-wrap">
        <div className="phone">
          <div className="phone-notch" aria-hidden />
          <PhoneApp />
        </div>
      </div>
      <aside className={`panel-wrap ${drawer ? 'open' : ''}`}>
        <DemoPanel
          onClose={() => setDrawer(false)}
          onWatchVideo={() => {
            setDrawer(false);
            setVideo(true);
          }}
        />
      </aside>
      <div className="fab-row">
        <button className="panel-fab panel-fab-video" onClick={() => setVideo(true)}>
          <PlayIcon size={12} /> Demo video
        </button>
        <button className="panel-fab" onClick={() => setDrawer(true)}>
          Demo tools
        </button>
      </div>
      {video ? <VideoModal onClose={() => setVideo(false)} /> : null}
    </div>
  );
}
