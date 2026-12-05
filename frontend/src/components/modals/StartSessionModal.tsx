import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Zap } from 'lucide-react';
import { Button, EmptyState, FormError, Modal, SelectField } from '../ui';
import { api } from '../../lib/endpoints';
import { formatKw } from '../../lib/format';
import type { Charger, Vehicle } from '../../lib/types';
import { useToast } from '../../context/ToastContext';

interface Props {
  open: boolean;
  onClose: () => void;
  onStarted: () => void;
  chargers: Charger[];
  vehicles: Vehicle[];
  presetChargerId?: number;
}

export function StartSessionModal({ open, onClose, onStarted, chargers, vehicles, presetChargerId }: Props) {
  const toast = useToast();
  const usable = useMemo(() => chargers.filter((c) => c.status === 'Available' || c.status === 'Reserved'), [chargers]);
  const [vehicleId, setVehicleId] = useState('');
  const [chargerId, setChargerId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setVehicleId(String(vehicles[0]?.vehicle_id ?? ''));
    setChargerId(String(presetChargerId ?? usable[0]?.charger_id ?? ''));
    setError(null);
  }, [open, presetChargerId]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const s = await api.sessions.start(Number(vehicleId), Number(chargerId));
      toast.success(`Charging started on charger #${s.charger_id}. Session #${s.session_id}.`);
      onStarted();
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
      title="Start charging"
      description="The charger is marked as occupied as soon as the session starts."
      footer={
        vehicles.length ? (
          <Button type="submit" form="start-form" icon={<Zap size={15} />} loading={busy} disabled={!vehicleId || !chargerId}>
            Start charging
          </Button>
        ) : undefined
      }
    >
      {vehicles.length === 0 ? (
        <EmptyState title="Add a vehicle first" body="You need a registered vehicle to start a charging session. Add one from your garage." />
      ) : (
        <form id="start-form" className="form-grid" onSubmit={submit}>
          <SelectField label="Vehicle" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} className="span-2">
            {vehicles.map((v) => (
              <option key={v.vehicle_id} value={v.vehicle_id}>
                {v.make_model} · {v.license_plate} ({v.connector_type})
              </option>
            ))}
          </SelectField>
          <SelectField
            label="Charger"
            value={chargerId}
            onChange={(e) => setChargerId(e.target.value)}
            className="span-2"
            hint={usable.length ? undefined : 'No chargers are free right now.'}
          >
            {usable.map((c) => (
              <option key={c.charger_id} value={c.charger_id}>
                #{c.charger_id} · {c.station_name} · {c.hardware_model} ({formatKw(c.max_power_kw)}) · {c.status}
              </option>
            ))}
          </SelectField>
          <div className="span-2">
            <FormError message={error} />
          </div>
        </form>
      )}
    </Modal>
  );
}
