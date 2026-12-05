import { Zap } from 'lucide-react';
import { Button } from '../ui';
import { useNow } from '../../hooks/useResource';
import { elapsedSince, formatTime } from '../../lib/format';
import type { ChargingSession } from '../../lib/types';

/** Black spotlight block for a session in progress, with a live elapsed timer. */
export function ActiveSessionCard({ session, onStop }: { session: ChargingSession; onStop: (s: ChargingSession) => void }) {
  const now = useNow(1000);
  return (
    <section className="spotlight" aria-labelledby={`active-${session.session_id}`}>
      <div>
        <p className="muted" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <Zap size={14} aria-hidden /> Charging now · session #{session.session_id}
        </p>
        <h2 id={`active-${session.session_id}`}>
          {session.make_model} at {session.station_name}
        </h2>
      </div>
      <div className="spotlight__timer" aria-label="Time charging">
        {elapsedSince(session.start_time, now)}
      </div>
      <div className="spotlight__meta">
        <span>
          <span className="muted">Charger</span>
          <strong>
            #{session.charger_id} {session.hardware_model}
          </strong>
        </span>
        <span>
          <span className="muted">Started</span>
          <strong>{formatTime(session.start_time)}</strong>
        </span>
        <span>
          <span className="muted">Vehicle</span>
          <strong>{session.license_plate}</strong>
        </span>
      </div>
      <div className="spotlight__actions">
        <Button onClick={() => onStop(session)}>Stop and pay</Button>
      </div>
    </section>
  );
}
