import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CalendarCheck, CheckCircle2, XCircle } from 'lucide-react';
import { Button, FormError, Modal, SelectField, TextField } from '../ui';
import { api } from '../../lib/endpoints';
import { formatDateTime, formatKw, roundToNextQuarter, toLocalInput } from '../../lib/format';
import type { AvailabilityResult, Charger, User } from '../../lib/types';
import { useCurrentUser } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';

interface Props {
  open: boolean;
  onClose: () => void;
  onBooked: () => void;
  chargers: Charger[];
  users?: User[];
  presetChargerId?: number;
}

export function BookChargerModal({ open, onClose, onBooked, chargers, users = [], presetChargerId }: Props) {
  const me = useCurrentUser();
  const toast = useToast();
  const bookable = useMemo(() => chargers.filter((c) => c.status !== 'Faulty' && c.status !== 'Maintenance'), [chargers]);
  const [chargerId, setChargerId] = useState('');
  const [userId, setUserId] = useState(String(me.user_id));
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [check, setCheck] = useState<AvailabilityResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'check' | 'book' | null>(null);

  useEffect(() => {
    if (!open) return;
    const s = roundToNextQuarter(new Date(Date.now() + 30 * 60000));
    setStart(toLocalInput(s));
    setEnd(toLocalInput(new Date(s.getTime() + 60 * 60000)));
    setChargerId(String(presetChargerId ?? bookable[0]?.charger_id ?? ''));
    setUserId(String(me.user_id));
    setCheck(null);
    setError(null);
  }, [open, presetChargerId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => setCheck(null), [chargerId, start, end]);

  const timeError = start && end && new Date(end) <= new Date(start) ? 'End time must be later than the start time.' : null;

  const runCheck = async () => {
    if (timeError || !chargerId) return;
    setBusy('check');
    setError(null);
    try {
      setCheck(await api.reservations.check(Number(chargerId), new Date(start).toISOString(), new Date(end).toISOString()));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (timeError) return;
    setBusy('book');
    setError(null);
    try {
      const r = await api.reservations.create({
        user_id: Number(userId),
        charger_id: Number(chargerId),
        start_time: new Date(start).toISOString(),
        end_time: new Date(end).toISOString(),
      });
      toast.success(`Booked charger #${r.charger_id} for ${formatDateTime(r.start_time)}.`);
      onBooked();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Book a charger"
      description="Your slot is held for you. Overlapping bookings on the same charger aren't allowed."
      footer={
        <>
          <Button variant="secondary" onClick={runCheck} loading={busy === 'check'} disabled={Boolean(timeError) || !chargerId}>
            Check availability
          </Button>
          <Button type="submit" form="book-form" icon={<CalendarCheck size={15} />} loading={busy === 'book'} disabled={Boolean(timeError) || !chargerId}>
            Book slot
          </Button>
        </>
      }
    >
      <form id="book-form" className="form-grid" onSubmit={submit}>
        <SelectField label="Charger" value={chargerId} onChange={(e) => setChargerId(e.target.value)} className="span-2" required>
          {bookable.map((c) => (
            <option key={c.charger_id} value={c.charger_id}>
              #{c.charger_id} · {c.station_name} · {c.hardware_model} ({formatKw(c.max_power_kw)})
            </option>
          ))}
        </SelectField>
        {me.isOperator && (
          <SelectField label="Book for" value={userId} onChange={(e) => setUserId(e.target.value)} className="span-2">
            {users.map((u) => (
              <option key={u.user_id} value={u.user_id}>
                {u.fname} {u.lname} ({u.email})
              </option>
            ))}
          </SelectField>
        )}
        <TextField label="Start" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} required />
        <TextField label="End" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} required error={timeError} />
        {check && (
          <div className={`availability span-2 ${check.available ? 'availability--ok' : 'availability--no'}`} role="status">
            {check.available ? <CheckCircle2 size={18} aria-hidden /> : <XCircle size={18} aria-hidden />}
            <span>{check.available ? 'This slot is free.' : check.reason}</span>
          </div>
        )}
        <div className="span-2">
          <FormError message={error} />
        </div>
      </form>
    </Modal>
  );
}
