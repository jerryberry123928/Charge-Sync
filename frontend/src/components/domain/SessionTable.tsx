import { StatusBadge } from '../ui';
import { formatDateTime, formatDuration, formatINR, formatKwh } from '../../lib/format';
import type { ChargingSession } from '../../lib/types';

/** Session history. `compact` keeps only when / where / energy / paid for narrow panels. */
export function SessionTable({ rows, compact }: { rows: ChargingSession[]; compact?: boolean }) {
  if (compact) {
    return (
      <div className="table-wrap">
        <table className="table table--compact">
          <thead>
            <tr>
              <th>When and where</th>
              <th className="right">Energy</th>
              <th className="right">Paid</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.session_id}>
                <td className="wrap">
                  <span className="cell-main">{s.station_name}</span>
                  <span className="cell-sub">
                    {formatDateTime(s.start_time)} · {s.end_time ? formatDuration(s.duration_minutes) : 'in progress'}
                  </span>
                </td>
                <td className="right">{s.end_time ? formatKwh(s.units_consumed_kwh) : '—'}</td>
                <td className="right">{formatINR(s.paid_amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Started</th>
            <th>Vehicle</th>
            <th>Station</th>
            <th className="right">Duration</th>
            <th className="right">Energy</th>
            <th className="right">Paid</th>
            <th>Payment</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.session_id}>
              <td>
                <span className="cell-main">{formatDateTime(s.start_time)}</span>
                <span className="cell-sub">#{s.session_id}</span>
              </td>
              <td>
                <span className="cell-main">{s.make_model}</span>
                <span className="cell-sub">{s.license_plate}</span>
              </td>
              <td>
                <span className="cell-main">{s.station_name}</span>
                <span className="cell-sub">
                  #{s.charger_id} {s.hardware_model}
                </span>
              </td>
              <td className="right">{s.end_time ? formatDuration(s.duration_minutes) : 'In progress'}</td>
              <td className="right">{s.end_time ? formatKwh(s.units_consumed_kwh) : '—'}</td>
              <td className="right">{formatINR(s.paid_amount)}</td>
              <td>{s.end_time ? <StatusBadge status={s.payment_status ?? 'Pending'} /> : <StatusBadge status="Charging" />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
