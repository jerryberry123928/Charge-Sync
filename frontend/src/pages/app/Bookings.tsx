import { useMemo, useState } from 'react';
import { CalendarCheck, Plus } from 'lucide-react';
import { Button, ConfirmDialog, EmptyState, ErrorState, LoadingBlock, PageHeader, Panel, Tabs } from '../../components/ui';
import { ReservationTable } from '../../components/domain/ReservationTable';
import { BookChargerModal } from '../../components/modals/BookChargerModal';
import { StartSessionModal } from '../../components/modals/StartSessionModal';
import { useCurrentUser } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useResource } from '../../hooks/useResource';
import { api } from '../../lib/endpoints';
import { formatDateTime } from '../../lib/format';
import { isLiveReservation, scopeReservations, scopeVehicles } from '../../lib/scope';
import type { Reservation, User } from '../../lib/types';

type View = 'upcoming' | 'past' | 'cancelled' | 'all';

export function Bookings() {
  const me = useCurrentUser();
  const toast = useToast();
  const res = useResource(
    () =>
      Promise.all([api.reservations.list(), api.chargers.list(), api.vehicles.list(), me.isOperator ? api.users.list() : Promise.resolve([] as User[])]),
    []
  );
  const [view, setView] = useState<View>('upcoming');
  const [bookOpen, setBookOpen] = useState(false);
  const [cancelling, setCancelling] = useState<Reservation | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [startFor, setStartFor] = useState<number | undefined>();

  const [reservations = [], chargers = [], vehicles = [], users = []] = res.data ?? [];
  const mine = useMemo(() => scopeReservations(me, reservations), [me, reservations]);

  const buckets = useMemo(() => {
    const now = Date.now();
    const upcoming = mine.filter((r) => isLiveReservation(r) && new Date(r.end_time).getTime() > now).sort((a, b) => +new Date(a.start_time) - +new Date(b.start_time));
    const cancelled = mine.filter((r) => r.status === 'Cancelled');
    const past = mine.filter((r) => !upcoming.includes(r) && r.status !== 'Cancelled');
    return { upcoming, past, cancelled, all: mine };
  }, [mine]);

  const confirmCancel = async () => {
    if (!cancelling) return;
    setCancelBusy(true);
    try {
      await api.reservations.cancel(cancelling.reservation_id);
      toast.success(`Booking for ${formatDateTime(cancelling.start_time)} cancelled. The slot is free again.`);
      setCancelling(null);
      await res.reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCancelBusy(false);
    }
  };

  const rows = buckets[view];

  return (
    <>
      <PageHeader
        title="Bookings"
        lead={me.isOperator ? 'All charger bookings across the network.' : 'Your charger bookings. Start charging from here when your slot begins.'}
        actions={
          <Button icon={<Plus size={15} />} onClick={() => setBookOpen(true)} disabled={!res.data}>
            Book a charger
          </Button>
        }
      />
      <Tabs
        label="Booking filter"
        value={view}
        onChange={setView}
        tabs={[
          { key: 'upcoming', label: 'Upcoming', count: buckets.upcoming.length },
          { key: 'past', label: 'Past', count: buckets.past.length },
          { key: 'cancelled', label: 'Cancelled', count: buckets.cancelled.length },
          { key: 'all', label: 'All', count: buckets.all.length },
        ]}
      />
      {res.error && <ErrorState message={res.error} onRetry={res.reload} />}
      {!res.data && res.loading && <LoadingBlock rows={6} />}
      {res.data && (
        <Panel flush>
          {rows.length ? (
            <ReservationTable
              rows={rows}
              showUser={me.isOperator}
              onCancel={setCancelling}
              onStart={(r) => setStartFor(r.charger_id)}
            />
          ) : (
            <EmptyState
              icon={<CalendarCheck size={22} />}
              title={view === 'upcoming' ? 'No upcoming bookings' : 'Nothing here'}
              body={view === 'upcoming' ? 'Book a charger to hold a slot at a station.' : undefined}
              action={view === 'upcoming' ? <Button onClick={() => setBookOpen(true)}>Book a charger</Button> : undefined}
            />
          )}
        </Panel>
      )}

      <BookChargerModal open={bookOpen} onClose={() => setBookOpen(false)} onBooked={res.reload} chargers={chargers} users={users} />
      <StartSessionModal
        open={startFor !== undefined}
        presetChargerId={startFor}
        onClose={() => setStartFor(undefined)}
        onStarted={res.reload}
        chargers={chargers}
        vehicles={scopeVehicles(me, vehicles)}
      />
      <ConfirmDialog
        open={Boolean(cancelling)}
        title="Cancel this booking?"
        body={cancelling && `${cancelling.station_name}, charger #${cancelling.charger_id}, on ${formatDateTime(cancelling.start_time)}. The slot will be released for other drivers.`}
        confirmLabel="Cancel booking"
        danger
        pending={cancelBusy}
        onConfirm={confirmCancel}
        onClose={() => setCancelling(null)}
      />
    </>
  );
}
