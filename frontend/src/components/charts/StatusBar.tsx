import { STATUS_COLOR } from './palette';

/** Segmented horizontal bar of charger states, with a labelled legend carrying the counts. */
export function StatusBar({ segments }: { segments: { status: string; count: number }[] }) {
  const total = segments.reduce((s, x) => s + x.count, 0) || 1;
  const order = ['Available', 'Occupied', 'Reserved', 'Maintenance', 'Faulty'];
  const sorted = [...segments].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  return (
    <div className="status-bar">
      <div className="status-bar__track" role="img" aria-label={sorted.map((s) => `${s.count} ${s.status}`).join(', ')}>
        {sorted.map((s) =>
          s.count ? (
            <span
              key={s.status}
              className="status-bar__seg"
              style={{ flexGrow: s.count, background: STATUS_COLOR[s.status] ?? '#9aa0b4' }}
              title={`${s.status}: ${s.count}`}
            />
          ) : null
        )}
      </div>
      <ul className="status-bar__legend">
        {sorted.map((s) => (
          <li key={s.status}>
            <span className="chart__swatch" style={{ background: STATUS_COLOR[s.status] ?? '#9aa0b4' }} aria-hidden />
            <strong>{s.count}</strong> {s.status.toLowerCase()}
            <span className="muted"> · {Math.round((s.count / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Thin availability meter for one station: free vs total. */
export function AvailabilityMeter({ free, total }: { free: number; total: number }) {
  const pct = total ? (free / total) * 100 : 0;
  return (
    <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={total} aria-valuenow={free} aria-label={`${free} of ${total} chargers free`}>
      <span className="meter__fill" style={{ width: `${pct}%` }} />
    </div>
  );
}
