import { useEffect, useState, type FormEvent } from 'react';
import { Button, FormError, Modal, SelectField, TextField } from '../ui';
import { api } from '../../lib/endpoints';
import { CHARGER_STATUSES, type ChargerStatus, type Station } from '../../lib/types';
import { useToast } from '../../context/ToastContext';

interface Props {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  stations: Station[];
  presetStationId?: number;
}

export function ChargerModal({ open, onClose, onSaved, stations, presetStationId }: Props) {
  const toast = useToast();
  const [form, setForm] = useState({ hardware_model: '', max_power_kw: '60', status: 'Available' as ChargerStatus, station_id: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setForm({ hardware_model: '', max_power_kw: '60', status: 'Available', station_id: String(presetStationId ?? stations[0]?.station_id ?? '') });
      setError(null);
    }
  }, [open, presetStationId]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const power = Number(form.max_power_kw);
  const powerError = form.max_power_kw && (power <= 0 || power > 1000) ? 'Power must be between 0 and 1000 kW.' : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (powerError) return;
    setBusy(true);
    setError(null);
    try {
      const c = await api.chargers.create({ hardware_model: form.hardware_model, max_power_kw: power, status: form.status, station_id: Number(form.station_id) });
      toast.success(`Charger #${c.charger_id} (${c.hardware_model}) added.`);
      onSaved();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Add a charger" footer={<Button type="submit" form="charger-form" loading={busy}>Add charger</Button>}>
      <form id="charger-form" className="form-grid" onSubmit={submit}>
        <SelectField label="Station" value={form.station_id} onChange={set('station_id')} className="span-2">
          {stations.map((s) => (
            <option key={s.station_id} value={s.station_id}>
              {s.station_name}
            </option>
          ))}
        </SelectField>
        <TextField label="Hardware model" value={form.hardware_model} onChange={set('hardware_model')} maxLength={100} required className="span-2" placeholder="ABB Terra 124 DC" />
        <TextField label="Max power (kW)" type="number" min={1} max={1000} step="0.1" value={form.max_power_kw} onChange={set('max_power_kw')} error={powerError} required />
        <SelectField label="Initial status" value={form.status} onChange={set('status')}>
          {CHARGER_STATUSES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </SelectField>
        <div className="span-2">
          <FormError message={error} />
        </div>
      </form>
    </Modal>
  );
}
