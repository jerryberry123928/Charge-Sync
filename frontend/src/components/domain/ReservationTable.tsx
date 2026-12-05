import { Button, StatusBadge } from '../ui';
import { formatDateTime, formatTime } from '../../lib/format';
import { isLiveReservation } from '../../lib/scope';
import type { Reservation } from '../../lib/types';

interface Props {
  rows: Reservation[];
  showUser: boolean;
  onCancel?: (r: Reservation) => void;
  onStart?: (r: Reservation) => void;
}

export function ReservationTable({ rows, showUser, onCancel, onStart }: Props) {
  const now = Date.now();
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>When</th>
            <th>Station and charger</th>
            {showUser && <th>Driver</th>}
            <th>Status</th>
            <th className="right">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const live = isLiveReservation(r);
            const startsSoon = live && new Date(r.start_time).getTime() - now < 30 * 60000 && new Date(r.end_time).getTime() > now;
            return (
              <tr key={r.reservation_id}>
                <td>
                  <span className="cell-main">{formatDateTime(r.start_time)}</span>
                  <span className="cell-sub">until {formatTime(r.end_time)}</span>
                </td>
                <td>
                  <span className="cell-main">{r.station_name}</span>
                  <span className="cell-sub">
                    #{r.charger_id} {r.hardware_model}
                  </span>
                </td>
                {showUser && <td>{r.user_name}</td>}
                <td>
                  <StatusBadge status={r.status} />
                </td>
                <td>
                  <div className="row-actions">
                    {startsSoon && onStart && (
                      <Button size="sm" onClick={() => onStart(r)}>
                        Start charging
                      </Button>
                    )}
                    {live && onCancel && (
                      <Button size="sm" variant="ghost" onClick={() => onCancel(r)}>
                        Cancel
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
