import { AlertOctagon, CheckCircle2, CircleDot, Clock, Wrench, XCircle, Zap } from 'lucide-react';
import type { ReactNode } from 'react';

type Tone = 'good' | 'info' | 'warn' | 'bad' | 'neutral';

const STATUS_TONE: Record<string, Tone> = {
  available: 'good',
  completed: 'good',
  confirmed: 'good',
  healthy: 'good',
  occupied: 'info',
  active: 'info',
  charging: 'info',
  pending: 'warn',
  reserved: 'warn',
  maintenance: 'warn',
  warning: 'warn',
  refunded: 'neutral',
  faulty: 'bad',
  failed: 'bad',
  critical: 'bad',
  cancelled: 'neutral',
  anomaly: 'bad',
};

const TONE_ICON: Record<Tone, ReactNode> = {
  good: <CheckCircle2 size={13} aria-hidden />,
  info: <Zap size={13} aria-hidden />,
  warn: <Clock size={13} aria-hidden />,
  bad: <AlertOctagon size={13} aria-hidden />,
  neutral: <CircleDot size={13} aria-hidden />,
};

export function Badge({ tone = 'neutral', icon, children }: { tone?: Tone; icon?: ReactNode; children: ReactNode }) {
  return (
    <span className={`badge badge--${tone}`}>
      {icon ?? TONE_ICON[tone]}
      {children}
    </span>
  );
}

/** Status pill that always pairs color with an icon and the status word. */
export function StatusBadge({ status }: { status: string | null | undefined }) {
  const s = (status || 'Unknown').toLowerCase();
  const tone = STATUS_TONE[s] ?? 'neutral';
  const icon = s === 'maintenance' ? <Wrench size={13} aria-hidden /> : s === 'cancelled' ? <XCircle size={13} aria-hidden /> : undefined;
  return (
    <Badge tone={tone} icon={icon}>
      {status || 'Unknown'}
    </Badge>
  );
}

/** Failure risk from the AI predictive-maintenance score (0–1). Thresholds match anomaly_detector.py. */
export function RiskBadge({ score }: { score: number }) {
  const label = score >= 0.65 ? 'High risk' : score >= 0.35 ? 'Watch' : 'Low risk';
  const tone: Tone = score >= 0.65 ? 'bad' : score >= 0.35 ? 'warn' : 'good';
  return (
    <Badge tone={tone}>
      {label} · {(score * 100).toFixed(0)}%
    </Badge>
  );
}
