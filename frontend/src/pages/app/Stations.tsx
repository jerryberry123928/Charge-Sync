import { useMemo, useState } from 'react';
import { MapPin, Plus, Search } from 'lucide-react';
import { Button, EmptyState, ErrorState, LoadingBlock, PageHeader, Panel, RiskBadge, SelectField, StatusBadge } from '../../components/ui';
import { AvailabilityMeter } from '../../components/charts/StatusBar';
import { BookChargerModal } from '../../components/modals/BookChargerModal';
import { StartSessionModal } from '../../components/modals/StartSessionModal';
import { StationModal } from '../../components/modals/StationModal';
import { ChargerModal } from '../../components/modals/ChargerModal';
import { useCurrentUser } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useResource } from '../../hooks/useResource';
import { api } from '../../lib/endpoints';
import { formatKw, formatKwh } from '../../lib/format';
import { scopeVehicles } from '../../lib/scope';
import { CHARGER_STATUSES, type Charger, type ChargerStatus, type User } from '../../lib/types';

type Filter = 'all' | 'free' | 'fast' | 'attention';

export function Stations() {
  const me = useCurrentUser();
  const toast = useToast();
  const res = useResource(
    () =>
      Promise.all([
        api.stations.list(),
        api.chargers.list(),
        api.vehicles.list(),
        me.isOperator ? api.users.list() : Promise.resolve([] as User[]),
      ]),
    []
  );
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [book, setBook] = useState<{ open: boolean; charger?: number }>({ open: false });
  const [start, setStart] = useState<{ open: boolean; charger?: number }>({ open: false });
  const [stationOpen, setStationOpen] = useState(false);
  const [chargerFor, setChargerFor] = useState<{ open: boolean; station?: number }>({ open: false });
  const [savingStatus, setSavingStatus] = useState<number | null>(null);

  const [stations = [], chargers = [], vehicles = [], users = []] = res.data ?? [];

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const match = (c: Charger) =>
      filter === 'all'
        ? true
        : filter === 'free'
          ? c.status === 'Available'
          : filter === 'fast'
            ? c.max_power_kw >= 50
            : c.status === 'Faulty' || c.status === 'Maintenance' || c.failure_prob_score >= 0.35;
    return stations
      .filter((s) => !q || s.station_name.toLowerCase().includes(q) || s.location.toLowerCase().includes(q))
      .map((s) => ({ station: s, chargers: chargers.filter((c) => c.station_id === s.station_id && match(c)).sort((a, b) => a.charger_id - b.charger_id) }))
      .filter((g) => filter === 'all' || g.chargers.length);
  }, [stations, chargers, query, filter]);

  const changeStatus = async (c: Charger, status: ChargerStatus) => {
    setSavingStatus(c.charger_id);
    try {
      await api.chargers.setStatus(c.charger_id, status);
      toast.success(`Charger #${c.charger_id} is now ${status.toLowerCase()}.`);
      await res.reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSavingStatus(null);
    }
  };

  const myVehicles = scopeVehicles(me, vehicles);

  return (
    <>
      <PageHeader
        title="Stations"
        lead={me.isOperator ? 'Every station and charger in the network. Change a charger’s status to take it offline for maintenance.' : 'Find a free charger, book a slot or start charging straight away.'}
        actions={
          me.isOperator && (
            <>
              <Button variant="secondary" icon={<Plus size={15} />} onClick={() => setChargerFor({ open: true })} disabled={!stations.length}>
                Add charger
              </Button>
              <Button icon={<Plus size={15} />} onClick={() => setStationOpen(true)}>
                Add station
              </Button>
            </>
          )
        }
      />

      <div className="toolbar">
        <div className="search">
          <Search size={16} aria-hidden />
          <label className="sr-only" htmlFor="station-search">
            Search stations
          </label>
          <input id="station-search" className="input" type="search" placeholder="Search by station or area" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <SelectField label="Show" value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
          <option value="all">All chargers</option>
          <option value="free">Free now</option>
          <option value="fast">Fast (50 kW and above)</option>
          <option value="attention">Offline or at risk</option>
        </SelectField>
      </div>

      {res.error && <ErrorState message={res.error} onRetry={res.reload} />}
      {!res.data && res.loading && <LoadingBlock rows={8} />}
      {res.data && !groups.length && (
        <Panel>
          <EmptyState icon={<MapPin size={22} />} title="No stations match" body="Try a different area name or show all chargers." />
        </Panel>
      )}

      <div className="grid">
        {groups.map(({ station: s, chargers: list }) => (
          <section key={s.station_id} className="panel station-block" aria-labelledby={`st-${s.station_id}`}>
            <div className="station-block__head">
              <div>
                <h2 id={`st-${s.station_id}`}>{s.station_name}</h2>
                <p className="station-card__loc" style={{ marginTop: 6 }}>
                  <MapPin size={14} aria-hidden /> {s.location}
                </p>
                <div className="station-block__facts">
                  <span>
                    <strong>
                      {s.available_chargers} of {s.total_chargers}
                    </strong>{' '}
                    free
                  </span>
                  <span>
                    <strong>{s.total_sessions}</strong> sessions
                  </span>
                  <span>
                    <strong>{formatKwh(s.total_energy_kwh)}</strong> delivered
                  </span>
                  {me.isOperator && (
                    <span>
                      <strong>{formatKw(s.forecast_load_kw)}</strong> forecast load
                    </span>
                  )}
                </div>
                <div style={{ maxWidth: 320, marginTop: 12 }}>
                  <AvailabilityMeter free={s.available_chargers} total={s.total_chargers} />
                </div>
              </div>
              {me.isOperator && (
                <Button size="sm" variant="secondary" icon={<Plus size={14} />} onClick={() => setChargerFor({ open: true, station: s.station_id })}>
                  Charger
                </Button>
              )}
            </div>

            {list.length === 0 && <p className="charger-row muted">No chargers here yet.</p>}
            {list.map((c) => {
              const offline = c.status === 'Faulty' || c.status === 'Maintenance';
              return (
                <div key={c.charger_id} className="charger-row">
                  <div>
                    <span className="cell-main">
                      #{c.charger_id} {c.hardware_model}
                    </span>
                    {me.isOperator && c.anomaly_count > 0 && <span className="cell-sub">{c.anomaly_count} sensor alerts</span>}
                  </div>
                  <span className="charger-row__power">{formatKw(c.max_power_kw)}</span>
                  {me.isOperator ? (
                    <div>
                      <label className="sr-only" htmlFor={`status-${c.charger_id}`}>
                        Status of charger {c.charger_id}
                      </label>
                      <select
                        id={`status-${c.charger_id}`}
                        className="input select"
                        value={c.status}
                        disabled={savingStatus === c.charger_id}
                        onChange={(e) => changeStatus(c, e.target.value as ChargerStatus)}
                      >
                        {CHARGER_STATUSES.map((st) => (
                          <option key={st}>{st}</option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <StatusBadge status={c.status} />
                  )}
                  <div>{me.isOperator ? <RiskBadge score={c.failure_prob_score} /> : null}</div>
                  <div className="charger-row__actions">
                    <Button size="sm" variant="secondary" disabled={offline} onClick={() => setBook({ open: true, charger: c.charger_id })}>
                      Book
                    </Button>
                    <Button size="sm" disabled={c.status !== 'Available' && c.status !== 'Reserved'} onClick={() => setStart({ open: true, charger: c.charger_id })}>
                      Charge now
                    </Button>
                  </div>
                </div>
              );
            })}
          </section>
        ))}
      </div>

      <BookChargerModal open={book.open} presetChargerId={book.charger} onClose={() => setBook({ open: false })} onBooked={res.reload} chargers={chargers} users={users} />
      <StartSessionModal
        open={start.open}
        presetChargerId={start.charger}
        onClose={() => setStart({ open: false })}
        onStarted={res.reload}
        chargers={chargers}
        vehicles={myVehicles}
      />
      <StationModal open={stationOpen} onClose={() => setStationOpen(false)} onSaved={res.reload} />
      <ChargerModal open={chargerFor.open} presetStationId={chargerFor.station} onClose={() => setChargerFor({ open: false })} onSaved={res.reload} stations={stations} />
    </>
  );
}
