import { useEffect, useState, type FormEvent } from 'react';
import { Button, FormError, Modal, SelectField, TextField } from '../ui';
import { api } from '../../lib/endpoints';
import { formatKwh } from '../../lib/format';
import { PAYMENT_METHODS, PAYMENT_STATUSES, type ChargingSession, type PaymentMethod, type PaymentStatus } from '../../lib/types';
import { useToast } from '../../context/ToastContext';

/** Manual payment for a session that has no payment yet (each session can be billed once). */
export function PaymentModal({ open, onClose, onSaved, sessions }: { open: boolean; onClose: () => void; onSaved: () => void; sessions: ChargingSession[] }) {
  const toast = useToast();
  const unpaid = sessions.filter((s) => s.payment_id === null);
  const [form, setForm] = useState({ session_id: '', amount: '', payment_method: 'UPI' as PaymentMethod, payment_status: 'Completed' as PaymentStatus });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setForm({ session_id: String(unpaid[0]?.session_id ?? ''), amount: '', payment_method: 'UPI', payment_status: 'Completed' });
      setError(null);
    }
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const amountError = form.amount !== '' && Number(form.amount) < 0 ? 'Amount can’t be negative.' : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (amountError) return;
    setBusy(true);
    setError(null);
    try {
      const p = await api.payments.create({ session_id: Number(form.session_id), amount: Number(form.amount), payment_method: form.payment_method, payment_status: form.payment_status });
      toast.success(`Payment #${p.payment_id} recorded for session #${p.session_id}.`);
      onSaved();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Record a payment"
      description="For sessions billed outside the app. Each session can only have one payment."
      footer={
        <Button type="submit" form="payment-form" loading={busy} disabled={!unpaid.length}>
          Record payment
        </Button>
      }
    >
      <form id="payment-form" className="form-grid" onSubmit={submit}>
        <SelectField label="Session" value={form.session_id} onChange={set('session_id')} className="span-2" hint={unpaid.length ? undefined : 'Every session already has a payment.'}>
          {unpaid.map((s) => (
            <option key={s.session_id} value={s.session_id}>
              #{s.session_id} · {s.license_plate} · {s.station_name} · {formatKwh(s.units_consumed_kwh)}
            </option>
          ))}
        </SelectField>
        <TextField label="Amount (₹)" type="number" min={0} step="0.01" value={form.amount} onChange={set('amount')} error={amountError} required />
        <SelectField label="Method" value={form.payment_method} onChange={set('payment_method')}>
          {PAYMENT_METHODS.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </SelectField>
        <SelectField label="Status" value={form.payment_status} onChange={set('payment_status')} className="span-2">
          {PAYMENT_STATUSES.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </SelectField>
        <div className="span-2">
          <FormError message={error} />
        </div>
      </form>
    </Modal>
  );
}
