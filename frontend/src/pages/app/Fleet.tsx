import { useMemo, useState, type FormEvent } from 'react';
import { Car, Pencil, Plus, Trash2, X } from 'lucide-react';
import { Badge, Button, ConfirmDialog, EmptyState, ErrorState, LoadingBlock, PageHeader, Panel, Tabs, TextField } from '../../components/ui';
import { VehicleModal } from '../../components/modals/VehicleModal';
import { UserModal } from '../../components/modals/UserModal';
import { useCurrentUser } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useResource } from '../../hooks/useResource';
import { api } from '../../lib/endpoints';
import { scopeVehicles } from '../../lib/scope';
import type { User, Vehicle } from '../../lib/types';

type View = 'vehicles' | 'people';

export function Fleet() {
  const me = useCurrentUser();
  const toast = useToast();
  const res = useResource(() => Promise.all([api.vehicles.list(), api.users.list()]), []);
  const [view, setView] = useState<View>('vehicles');
  const [vehicleOpen, setVehicleOpen] = useState(false);
  const [userModal, setUserModal] = useState<{ open: boolean; user: User | null }>({ open: false, user: null });
  const [confirm, setConfirm] = useState<{ kind: 'vehicle'; item: Vehicle } | { kind: 'user'; item: User } | null>(null);
  const [busy, setBusy] = useState(false);

  const [vehicles = [], users = []] = res.data ?? [];
  const myVehicles = useMemo(() => scopeVehicles(me, vehicles), [me, vehicles]);
  const self = users.find((u) => u.user_id === me.user_id);

  const doDelete = async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      if (confirm.kind === 'vehicle') {
        await api.vehicles.remove(confirm.item.vehicle_id);
        toast.success(`${confirm.item.make_model} (${confirm.item.license_plate}) removed.`);
      } else {
        await api.users.remove(confirm.item.user_id);
        toast.success(`${confirm.item.fname} ${confirm.item.lname} removed.`);
      }
      setConfirm(null);
      await res.reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        title={me.isOperator ? 'Fleet and people' : 'Your garage'}
        lead={me.isOperator ? 'Registered vehicles, drivers and operators.' : 'Your vehicles and contact details.'}
        actions={
          <>
            {me.isOperator && view === 'people' && (
              <Button icon={<Plus size={15} />} onClick={() => setUserModal({ open: true, user: null })}>
                Add user
              </Button>
            )}
            {view === 'vehicles' && (
              <Button icon={<Plus size={15} />} onClick={() => setVehicleOpen(true)}>
                Add vehicle
              </Button>
            )}
          </>
        }
      />
      {me.isOperator && (
        <Tabs
          label="Fleet view"
          value={view}
          onChange={setView}
          tabs={[
            { key: 'vehicles', label: 'Vehicles', count: vehicles.length },
            { key: 'people', label: 'People', count: users.length },
          ]}
        />
      )}
      {res.error && <ErrorState message={res.error} onRetry={res.reload} />}
      {!res.data && res.loading && <LoadingBlock rows={6} />}

      {res.data && view === 'vehicles' && (
        <div className={me.isOperator ? '' : 'grid grid--main-side'}>
          <Panel flush title={me.isOperator ? undefined : 'Vehicles'}>
            {myVehicles.length ? (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Vehicle</th>
                      <th>Connector</th>
                      <th className="right">Battery</th>
                      {me.isOperator && <th>Owner</th>}
                      {me.isOperator && (
                        <th className="right">
                          <span className="sr-only">Actions</span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {myVehicles.map((v) => (
                      <tr key={v.vehicle_id}>
                        <td>
                          <span className="cell-main">{v.make_model}</span>
                          <span className="cell-sub">{v.license_plate}</span>
                        </td>
                        <td>{v.connector_type}</td>
                        <td className="right">{v.battery_cap_kwh} kWh</td>
                        {me.isOperator && (
                          <td>
                            {v.owner_name}
                            <span className="cell-sub">{v.owner_email}</span>
                          </td>
                        )}
                        {me.isOperator && (
                          <td>
                            <div className="row-actions">
                              <Button size="sm" variant="ghost" icon={<Trash2 size={14} />} onClick={() => setConfirm({ kind: 'vehicle', item: v })} aria-label={`Remove ${v.license_plate}`} />
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                icon={<Car size={22} />}
                title="No vehicles yet"
                body="Add your EV to start charging sessions."
                action={<Button onClick={() => setVehicleOpen(true)}>Add vehicle</Button>}
              />
            )}
          </Panel>
          {!me.isOperator && self && (
            <Panel title="Contact details" subtitle={`${self.fname} ${self.lname} · ${self.email}`}>
              <PhoneEditor user={self} onChanged={res.reload} />
            </Panel>
          )}
        </div>
      )}

      {res.data && view === 'people' && me.isOperator && (
        <Panel flush>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Role</th>
                  <th>Phone numbers</th>
                  <th className="right">Vehicles</th>
                  <th className="right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.user_id}>
                    <td>
                      <span className="cell-main">
                        {u.fname} {u.lname}
                      </span>
                      <span className="cell-sub">{u.email}</span>
                    </td>
                    <td>{u.role === 'OPERATOR' ? <Badge tone="info">Operator</Badge> : <Badge tone="neutral">Driver</Badge>}</td>
                    <td style={{ minWidth: 260 }}>
                      <PhoneEditor user={u} onChanged={res.reload} compact />
                    </td>
                    <td className="right">{u.vehicle_count}</td>
                    <td>
                      <div className="row-actions">
                        <Button size="sm" variant="ghost" icon={<Pencil size={14} />} onClick={() => setUserModal({ open: true, user: u })} aria-label={`Edit ${u.fname} ${u.lname}`} />
                        <Button
                          size="sm"
                          variant="ghost"
                          icon={<Trash2 size={14} />}
                          disabled={u.user_id === me.user_id}
                          title={u.user_id === me.user_id ? 'You can’t remove your own account' : undefined}
                          onClick={() => setConfirm({ kind: 'user', item: u })}
                          aria-label={`Remove ${u.fname} ${u.lname}`}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      <VehicleModal open={vehicleOpen} onClose={() => setVehicleOpen(false)} onSaved={res.reload} users={users} />
      <UserModal open={userModal.open} user={userModal.user} onClose={() => setUserModal({ open: false, user: null })} onSaved={res.reload} />
      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.kind === 'vehicle' ? 'Remove this vehicle?' : 'Remove this user?'}
        body={
          confirm?.kind === 'vehicle'
            ? `${confirm.item.make_model} (${confirm.item.license_plate}) will be removed. Vehicles with charging history can’t be removed.`
            : confirm
              ? `${confirm.item.fname} ${confirm.item.lname}, their phone numbers, vehicles and bookings will be removed. Users with charging history can’t be removed.`
              : null
        }
        confirmLabel="Remove"
        danger
        pending={busy}
        onConfirm={doDelete}
        onClose={() => setConfirm(null)}
      />
    </>
  );
}

/** Lists a user's phone numbers with remove buttons and an add field (USER_PHONE rows). */
function PhoneEditor({ user, onChanged, compact }: { user: User; onChanged: () => void; compact?: boolean }) {
  const toast = useToast();
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const valid = /^\+?[0-9\-\s]{7,20}$/.test(phone.trim());

  const add = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    try {
      await api.users.addPhone(user.user_id, phone.trim());
      toast.success(`Added ${phone.trim()}.`);
      setPhone('');
      onChanged();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (p: string) => {
    try {
      await api.users.removePhone(user.user_id, p);
      toast.success(`Removed ${p}.`);
      onChanged();
    } catch (err) {
      toast.error((err as Error).message);
    }
  };

  return (
    <div>
      <div>
        {user.phones.length ? (
          user.phones.map((p) => (
            <span key={p} className="chip">
              {p}
              <button type="button" onClick={() => remove(p)} aria-label={`Remove ${p}`}>
                <X size={12} />
              </button>
            </span>
          ))
        ) : (
          <span className="muted">No phone numbers</span>
        )}
      </div>
      <form onSubmit={add} style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'flex-end' }}>
        <TextField
          label={compact ? `Add phone for ${user.fname}` : 'Add a phone number'}
          className={compact ? 'sr-label' : undefined}
          type="tel"
          placeholder="+91-9876543210"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          error={phone && !valid ? 'Use 7–20 digits.' : null}
        />
        <Button type="submit" size="sm" variant="secondary" loading={busy} disabled={!valid}>
          Add
        </Button>
      </form>
    </div>
  );
}
