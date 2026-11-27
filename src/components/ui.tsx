import type { ReactNode } from 'react';
import { useApp } from '../lib/store';
import { safetyScores } from '../../shared/compare';
import {
  CONFIDENCE_LABEL,
  KIND_LABEL,
  accessLabel,
  checkedText,
  confidenceTone,
  kmText,
  scoreText,
  scoreTone,
} from '../../shared/format';
import { GOOD_AT } from '../../shared/scoring';
import type { Access, Confidence, SafetyKey, StopKind, StopView } from '../../shared/types';
import {
  IconAlert,
  IconAttendant,
  IconCup,
  IconFuel,
  IconLight,
  IconLock,
  IconMoon,
  IconPlaza,
  IconShield,
  IconShieldOff,
  IconUtensils,
  IconWoman,
  IconX,
} from './Icons';

export function KindIcon({ kind, size = 18 }: { kind: StopKind; size?: number }) {
  if (kind === 'fuel') return <IconFuel size={size} />;
  if (kind === 'cafe') return <IconCup size={size} />;
  if (kind === 'food_plaza') return <IconPlaza size={size} />;
  return <IconUtensils size={size} />;
}

export function ScoreBadge({ overall, stale, size = 'md' }: { overall: number | null; stale?: boolean; size?: 'md' | 'lg' }) {
  const tone = scoreTone(overall, stale);
  return (
    <div className={`score score-${size} tone-${tone}`} aria-label={`Washroom score ${scoreText(overall)} out of 10`}>
      <span className="score-num">{scoreText(overall)}</span>
      <span className="score-of">/10</span>
    </div>
  );
}

export function ConfidencePill({ confidence, stale }: { confidence: Confidence; stale: boolean }) {
  if (stale) {
    return (
      <span className="pill tone-warn">
        <IconAlert size={13} /> Not checked recently
      </span>
    );
  }
  const tone = confidenceTone(confidence);
  return (
    <span className={`pill tone-${tone}`}>
      <span className={`dots dots-${confidence}`} aria-hidden>
        <i />
        <i />
        <i />
      </span>
      {CONFIDENCE_LABEL[confidence]}
    </span>
  );
}

export function AccessPill({ access, fee }: { access: Access; fee: number | null }) {
  const tone = access === 'free' ? 'good' : access === 'customers' ? 'caution' : 'neutral';
  return <span className={`pill pill-outline tone-${tone}`}>{accessLabel(access, fee)}</span>;
}

export function Tag({ tone = 'neutral', icon, children }: { tone?: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <span className={`tag tone-${tone}`}>
      {icon}
      {children}
    </span>
  );
}

/** Safety tags shown on cards and the detail page. */
export function SafetyTags({ stop, now, compact }: { stop: StopView; now: number; compact?: boolean }) {
  const s = safetyScores(stop, now);
  const tags: ReactNode[] = [];
  if (stop.womenSafeTag) tags.push(<Tag key="ws" tone="good-solid" icon={<IconShield size={13} />}>Women-safe</Tag>);
  if (stop.reauditOpen) tags.push(<Tag key="ra" tone="warn-solid" icon={<IconShieldOff size={13} />}>Under re-audit</Tag>);
  if (s.lock !== null) {
    tags.push(
      s.lock >= GOOD_AT ? (
        <Tag key="lock" tone="good" icon={<IconLock size={13} />}>Lock works</Tag>
      ) : (
        <Tag key="lock" tone="warn" icon={<IconLock size={13} />}>Lock unreliable</Tag>
      ),
    );
  }
  if (s.light !== null) {
    tags.push(
      s.light >= GOOD_AT ? (
        <Tag key="light" tone="good" icon={<IconLight size={13} />}>Well lit</Tag>
      ) : (
        <Tag key="light" tone="caution" icon={<IconLight size={13} />}>{s.light <= 0.3 ? 'Dark' : 'Dim'}</Tag>
      ),
    );
  }
  if (stop.hasAttendant) tags.push(<Tag key="att" icon={<IconAttendant size={13} />}>Attendant</Tag>);
  if (stop.hasWomensWashroom) tags.push(<Tag key="ww" icon={<IconWoman size={13} />}>Women's washroom</Tag>);
  if (stop.dayNight.poorAfterDark) {
    tags.push(
      <Tag key="night" tone={s.usedNight ? 'warn' : 'caution'} icon={<IconMoon size={13} />}>
        Poor after dark
      </Tag>,
    );
  }
  return <div className={`tags ${compact ? 'tags-compact' : ''}`}>{tags}</div>;
}

export const MISSING_LABEL: Record<SafetyKey, string> = {
  lock: 'lock unreliable',
  light: 'poorly lit',
  attendant: 'no attendant',
  womensWashroom: "no separate women's washroom",
  reaudit: 'under re-audit',
  noData: 'no recent safety data',
};

export function MissingLine({ missing }: { missing: SafetyKey[] }) {
  if (!missing.length) return null;
  return (
    <div className="missing">
      <IconX size={14} /> Missing: {missing.map((m) => MISSING_LABEL[m]).join(' · ')}
    </div>
  );
}

export function StopCard({
  stop,
  distanceKm,
  etaMin,
  now,
  rank,
  missing,
  picked,
  onOpen,
}: {
  stop: StopView;
  distanceKm: number;
  etaMin: number;
  now: number;
  rank?: number;
  missing?: SafetyKey[];
  picked?: boolean;
  onOpen: () => void;
}) {
  const sc = stop.score;
  return (
    <button className={`card stop-card ${picked ? 'is-picked' : ''} ${missing?.length ? 'is-alt' : ''}`} onClick={onOpen}>
      <div className="stop-card-top">
        <div className="stop-card-main">
          <div className="stop-card-kicker">
            {rank ? <span className="rank">{rank}</span> : null}
            <KindIcon kind={stop.kind} size={15} />
            <span>{KIND_LABEL[stop.kind]}</span>
            <span className="sep">·</span>
            <span className="strong">{kmText(distanceKm)} ahead</span>
            <span className="muted">~{etaMin} min</span>
          </div>
          <h3 className="stop-card-name">{stop.name}</h3>
          <div className="stop-card-food">{stop.foodType}</div>
        </div>
        <ScoreBadge overall={sc.overall} stale={sc.stale} />
      </div>
      <div className="stop-card-meta">
        <ConfidencePill confidence={sc.confidence} stale={sc.stale} />
        <span className={`checked ${sc.stale ? 'is-stale' : ''}`}>{checkedText(sc.lastCheckedAt, now)}</span>
      </div>
      <div className="stop-card-tags">
        <AccessPill access={sc.access ?? stop.listedAccess} fee={stop.paidFee} />
        <SafetyTags stop={stop} now={now} compact />
      </div>
      {missing && missing.length > 0 ? <MissingLine missing={missing} /> : null}
      {picked ? <div className="picked-flag">Your pick</div> : null}
    </button>
  );
}

export function Banner({ tone, icon, title, children, action }: { tone: string; icon?: ReactNode; title?: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={`banner tone-${tone}`}>
      {icon ? <div className="banner-icon">{icon}</div> : null}
      <div className="banner-body">
        {title ? <div className="banner-title">{title}</div> : null}
        {children ? <div className="banner-text">{children}</div> : null}
        {action ? <div className="banner-action">{action}</div> : null}
      </div>
    </div>
  );
}

export function Sheet({ title, onClose, children, tall }: { title?: ReactNode; onClose?: () => void; children: ReactNode; tall?: boolean }) {
  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <div className={`sheet ${tall ? 'sheet-tall' : ''}`} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" aria-hidden />
        {title || onClose ? (
          <div className="sheet-head">
            <div className="sheet-title">{title}</div>
            {onClose ? (
              <button className="icon-btn" onClick={onClose} aria-label="Close">
                <IconX size={20} />
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function DemoDataLabel() {
  return <span className="demo-label" title="Stop names are invented and scores are made up for this prototype.">Demo data</span>;
}

/**
 * An outbound link (Google Maps, WhatsApp) as a real <a>, so it opens even where
 * scripts can't open windows. The demo-tools switch can keep the presenter on this tab.
 */
export function ExternalLink({ href, className, onActivate, children, label }: { href: string; className?: string; onActivate?: () => void; children: ReactNode; label?: string }) {
  const s = useApp();
  return (
    <a
      className={className}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      onClick={(e) => {
        if (!s.openExternal) e.preventDefault();
        onActivate?.();
      }}
    >
      {children}
    </a>
  );
}
