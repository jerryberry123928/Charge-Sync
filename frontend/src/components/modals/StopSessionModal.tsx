import { useEffect, useState, type FormEvent } from 'react';
import { Button, FormError, Modal, SelectField } from '../ui';
import { api } from '../../lib/endpoints';
import { formatINR } from '../../lib/format';
import { PAYMENT_METHODS, type ChargingSession, type PaymentMethod } from '../../lib/types';
import { useToast } from '../../context/ToastContext';

interface Props {
  session: ChargingSession | null;
  onClose: () => void;
  onStopped: () => void;
  batteryCapKwh?: number;
}

/**
 * Automatic metered session settlement modal:
 * Energy consumed (kWh) and applied station tariff (₹/kWh) are computed
 * authoritatively by the PostgreSQL backend—the driver never manually enters kWh.
 */
export function StopSessionModal({ session, onClose, onStopped }: Props) {
  const toast = useToast();
  const [method, setMethod] = useState<PaymentMethod>('UPI');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (session) {
      setMethod('UPI');
      setError(null);
    }
  }, [session]);

  const meteredKwh = Number(session?.units_consumed_kwh ?? 0);
  const tariff = Number((session as unknown as { price_per_kwh?: number; applied_tariff_inr?: number })?.price_per_kwh ?? (session as unknown as { applied_tariff_inr?: number })?.applied_tariff_inr ?? 18);
  const estAmount = Math.round(meteredKwh * tariff * 100) / 100;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!session) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.sessions.close(session.session_id, {
        payment_method: method,
        payment_status: 'Completed',
      });
      toast.success(
        `Session #${res.session_id} settled automatically: ${Number(res.units_kwh ?? meteredKwh).toFixed(3)} kWh @ ₹${Number(res.applied_tariff ?? tariff).toFixed(2)}/kWh = ${formatINR(res.billed_amount)} (Payment #${res.payment_id}).`
      );
      onStopped();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={Boolean(session)}
      onClose={onClose}
      title="Stop charging and settle metered bill"
      description={session ? `${session.make_model} at ${session.station_name}, charger #${session.charger_id}.` : undefined}
      footer={
        <Button type="submit" form="stop-form" loading={busy}>
          Stop and pay {formatINR(estAmount)}
        </Button>
      }
    >
      <form id="stop-form" className="form-grid" onSubmit={submit}>
        <div className="cs-kpi-card">
          <span className="cs-kpi-card__label">Metered Energy</span>
          <span className="cs-kpi-card__val" style={{ fontSize: '1.3rem', color: 'var(--lime)' }}>
            {meteredKwh.toFixed(3)} kWh
          </span>
          <span className="cs-kpi-card__sub">Server-integrated via telemetry</span>
        </div>

        <div className="cs-kpi-card">
          <span className="cs-kpi-card__label">Station Tariff</span>
          <span className="cs-kpi-card__val" style={{ fontSize: '1.3rem', color: 'var(--cyan)' }}>
            ₹{tariff.toFixed(2)}/kWh
          </span>
          <span className="cs-kpi-card__sub">Authoritative hub rate</span>
        </div>

        <SelectField label="Payment Method" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)} className="span-2">
          {PAYMENT_METHODS.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </SelectField>

        <div className="bill span-2" aria-live="polite">
          <span>Final amount due (auto-calculated)</span>
          <strong className="mono">{formatINR(estAmount)}</strong>
        </div>

        <div className="span-2">
          <FormError message={error} />
        </div>
      </form>
    </Modal>
  );
}
