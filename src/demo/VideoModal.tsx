// The "Watch the demo video" player: a recorded walkthrough of everything in the
// prototype, with chapters you can jump to. Part of the demo tooling, not the product.
import { useEffect, useRef, useState } from 'react';
import { IconX } from '../components/Icons';
import { VIDEO_CHAPTERS, VIDEO_DURATION_S } from './videoChapters';

export const VIDEO_SRC = './demo/saafstop-demo.mp4';
export const VIDEO_POSTER = './demo/saafstop-demo.jpg';

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function videoLengthLabel() {
  return VIDEO_DURATION_S ? `${Math.round(VIDEO_DURATION_S / 60)} min` : '';
}

export function PlayIcon({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5z" fill="currentColor" />
    </svg>
  );
}

export default function VideoModal({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [t, setT] = useState(0);
  const [failed, setFailed] = useState(false);
  const [src, setSrc] = useState(VIDEO_SRC);
  const blobUrl = useRef<string | null>(null);

  useEffect(
    () => () => {
      if (blobUrl.current) URL.revokeObjectURL(blobUrl.current);
    },
    [],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  /** Loads the whole file once, for hosts that don't answer range requests (browsers need those to seek). */
  async function loadIntoMemory(): Promise<boolean> {
    if (blobUrl.current) return false;
    try {
      // no-store: don't queue behind the <video> element's own download of the same URL
      const blob = await (await fetch(VIDEO_SRC, { cache: 'no-store' })).blob();
      blobUrl.current = URL.createObjectURL(blob);
      setSrc(blobUrl.current);
      return true;
    } catch {
      return false;
    }
  }

  async function jump(to: number) {
    const v = ref.current;
    if (!v) return;
    v.currentTime = to;
    void v.play().catch(() => {});
    if (blobUrl.current) return;
    await new Promise((r) => setTimeout(r, 900));
    if (Math.abs(v.currentTime - to) <= 3) return; // the seek took
    if (await loadIntoMemory()) {
      const onReady = () => {
        v.removeEventListener('loadedmetadata', onReady);
        v.currentTime = to;
        void v.play().catch(() => {});
      };
      v.addEventListener('loadedmetadata', onReady);
    }
  }

  let active = -1;
  VIDEO_CHAPTERS.forEach((c, i) => {
    if (c.t <= t + 0.25) active = i;
  });

  return (
    <div className="vm-backdrop" onClick={onClose} role="presentation">
      <div className="vm" role="dialog" aria-modal="true" aria-label="SaafStop demo video" onClick={(e) => e.stopPropagation()}>
        <div className="vm-head">
          <div>
            <div className="vm-title">SaafStop demo{videoLengthLabel() ? ` · ${videoLengthLabel()}` : ''}</div>
            <div className="vm-sub">Recorded from this build: onboarding to check-in, every error case, the demo tools and /admin.</div>
          </div>
          <button className="vm-close" onClick={onClose} aria-label="Close the demo video">
            <IconX size={20} />
          </button>
        </div>
        <div className="vm-body">
          <div className="vm-player">
            {failed ? (
              <div className="vm-error">
                The demo video isn't in this copy. It lives at public/demo/saafstop-demo.mp4; re-record it with node scripts/record-demo.cjs.
              </div>
            ) : (
              <video
                ref={ref}
                src={src}
                poster={VIDEO_POSTER}
                controls
                autoPlay
                playsInline
                preload="auto"
                onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
                onError={() => src === VIDEO_SRC && setFailed(true)}
              />
            )}
          </div>
          {VIDEO_CHAPTERS.length > 0 ? (
            <nav className="vm-chapters" aria-label="Chapters">
              <div className="vm-chapters-title">Chapters</div>
              <ol>
                {VIDEO_CHAPTERS.map((c, i) => (
                  <li key={c.t}>
                    <button
                      className={i === active ? 'on' : ''}
                      onClick={() => void jump(c.t)}
                    >
                      <span className="vm-time">{mmss(c.t)}</span>
                      <span>{c.title}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </nav>
          ) : null}
        </div>
      </div>
    </div>
  );
}
