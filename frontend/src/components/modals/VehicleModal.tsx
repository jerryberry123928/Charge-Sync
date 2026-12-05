import { useEffect, useState, type FormEvent } from 'react';
import { Button, FormError, Modal, SelectField, TextField } from '../ui';
import { api } from '../../lib/endpoints';
import { CONNECTOR_TYPES, type ConnectorType, type User } from '../../lib/types';
import { useCurrentUser } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';

interface Props {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  users?: User[];
}

export function VehicleModal({ open, onClose, onSaved, users = [] }: Props) {
  const me = useCurrentUser();
  const toast = useToast();
  const [form, setForm] = useState({ license_plate: '', make_model: '', battery_cap_kwh: '', connector_type: 'CCS2' as ConnectorType, user_id: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setForm({ license_plate: '', make_model: '', battery_cap_kwh: '', connector_type: 'CCS2', user_id: String(me.user_id) });
      setError(null);
    }
  }, [open, me.user_id]);

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const cap = Number(form.battery_cap_kwh);
  const capError = form.battery_cap_kwh && (cap <= 0 || cap > 500) ? 'Battery capacity must be between 0 and 500 kWh.' : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (capError) return;
    setBusy(true);
    setError(null);
    try {
      const v = await api.vehicles.create({
        license_plate: form.license_plate,
        make_model: form.make_model,
        battery_cap_kwh: cap,
        connector_type: form.connector_type,
        user_id: Number(form.user_id),
      });
      toast.success(`${v.make_model} (${v.license_plate}) added.`);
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
      title="Add a vehicle"
      footer={
        <Button type="submit" form="vehicle-form" loading={busy}>
          Add vehicle
        </Button>
      }
    >
      <form id="vehicle-form" className="form-grid" onSubmit={submit}>
        <TextField label="Number plate" value={form.license_plate} onChange={set('license_plate')} placeholder="KA-01-EV-1234" minLength={4} maxLength={25} required />
        <TextField label="Make and model" value={form.make_model} onChange={set('make_model')} placeholder="Tata Nexon EV" maxLength={100} required />
        <TextField label="Battery capacity (kWh)" type="number" step="0.1" min={0.1} max={500} value={form.battery_cap_kwh} onChange={set('battery_cap_kwh')} error={capError} required />
        <SelectField label="Connector" value={form.connector_type} onChange={set('connector_type')}>
          {CONNECTOR_TYPES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </SelectField>
        {me.isOperator && (
          <SelectField label="Owner" value={form.user_id} onChange={set('user_id')} className="span-2">
            {users.map((u) => (
              <option key={u.user_id} value={u.user_id}>
                {u.fname} {u.lname} ({u.email})
              </option>
            ))}
          </SelectField>
        )}
        <div className="span-2">
          <FormError message={error} />
        </div>
      </form>
    </Modal>
  );
}
