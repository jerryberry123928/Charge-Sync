import { useEffect, useState, type FormEvent } from 'react';
import { Button, FormError, Modal, TextField } from '../ui';
import { api } from '../../lib/endpoints';
import { useToast } from '../../context/ToastContext';

export function StationModal({ open, onClose, onSaved }: { open: boolean; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ station_name: '', location: '', forecast_load_kw: '0' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setForm({ station_name: '', location: '', forecast_load_kw: '0' });
      setError(null);
    }
  }, [open]);

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const s = await api.stations.create({ ...form, forecast_load_kw: Number(form.forecast_load_kw) || 0 });
      toast.success(`Station “${s.station_name}” added.`);
      onSaved();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Add a station" footer={<Button type="submit" form="station-form" loading={busy}>Add station</Button>}>
      <form id="station-form" className="form-grid" onSubmit={submit}>
        <TextField label="Station name" value={form.station_name} onChange={set('station_name')} maxLength={120} required className="span-2" />
        <TextField label="Address" value={form.location} onChange={set('location')} maxLength={200} required className="span-2" />
        <TextField
          label="Expected load (kW)"
          type="number"
          min={0}
          step="0.1"
          value={form.forecast_load_kw}
          onChange={set('forecast_load_kw')}
          hint="The demand forecast replaces this once it runs."
          className="span-2"
        />
        <div className="span-2">
          <FormError message={error} />
        </div>
      </form>
    </Modal>
  );
}
