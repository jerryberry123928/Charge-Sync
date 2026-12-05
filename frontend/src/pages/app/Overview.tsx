import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { EChartsOption } from 'echarts';
import { Activity, AlertTriangle, CalendarCheck, Car, MapPin, RefreshCw, Zap } from 'lucide-react';
import { Button, ButtonLink, EmptyState, ErrorState, LoadingBlock, PageHeader, Panel, RiskBadge, StatusBadge } from '../../components/ui';
import { EChart } from '../../components/charts/EChart';
import { AvailabilityMeter, StatusBar } from '../../components/charts/StatusBar';
import { ActiveSessionCard } from '../../components/domain/ActiveSessionCard';
import { SessionTable } from '../../components/domain/SessionTable';
import { StartSessionModal } from '../../components/modals/StartSessionModal';
import { StopSessionModal } from '../../components/modals/StopSessionModal';
import { VehicleModal } from '../../components/modals/VehicleModal';
import { AnimatedNumber, StaggerContainer, StaggerItem } from '../../components/motion/MotionPrimitives';
import { useCurrentUser } from '../../context/AuthContext';
import { useLiveEvents, type LiveEventMessage } from '../../hooks/useLiveEvents';
import { useResource } from '../../hooks/useResource';
import { api } from '../../lib/endpoints';
import { firstName, formatDate, formatDateTime, formatINR, formatKw, formatKwh, formatTime } from '../../lib/format';
import { isLiveReservation, scopePayments, scopeReservations, scopeSessions, scopeVehicles } from '../../lib/scope';
import type { ChargingSession } from '../../lib/types';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export function Overview() {
  const me = useCurrentUser();
  return me.isOperator ? <OperatorOverview /> : <DriverOverview />;
}

/* =========================================================================
   OPERATOR INFRASTRUCTURE COMMAND CENTRE (Apache ECharts + WS Feed)
   ========================================================================= */
function OperatorOverview() {
  const me = useCurrentUser();
  const res = useResource(() => api.dashboard(), []);
  const admin = useResource(() => api.adminAnalytics(), []);
  const [liveFeed, setLiveFeed] = useState<LiveEventMessage[]>([]);

  useLiveEvents((ev) => {
    if (ev.event !== 'connected') {
      setLiveFeed((prev) => [ev, ...prev].slice(0, 6));
      if (ev.event === 'session_started' || ev.event === 'session_closed' || ev.event === 'charger_status_changed') {
        res.reload();
        admin.reload();
      }
    }
  });

  const d = res.data;
  const free = d?.charger_availability.find((c) => c.status === 'Available')?.count ?? 0;

  const revenueChartOption = useMemo<EChartsOption>(() => {
    const rows = [...(d?.daily_revenue ?? [])].reverse();
    return {
      grid: { top: 20, right: 16, bottom: 28, left: 54 },
      tooltip: { trigger: 'axis' },
      xAxis: {
        type: 'category',
        data: rows.map((r) => formatDate(r.revenue_date)),
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.12)' } },
        axisLabel: { color: '#7f8da3', fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: 'rgba(255,255,255,0.06)' } },
        axisLabel: { color: '#7f8da3', fontSize: 11, formatter: '₹{value}' },
      },
      series: [
        {
          name: 'Revenue (₹)',
          type: 'bar',
          barMaxWidth: 26,
          itemStyle: {
            borderRadius: [5, 5, 0, 0],
            color: {
              type: 'linear',
              x: 0,
              y: 0,
              x2: 0,
              y2: 1,
              colorStops: [
                { offset: 0, color: '#00d4ff' },
                { offset: 1, color: 'rgba(59, 130, 246, 0.35)' },
              ],
            },
          },
          data: rows.map((r) => Number(r.total_revenue)),
        },
      ],
    };
  }, [d?.daily_revenue]);

  const stationEnergyOption = useMemo<EChartsOption>(() => {
    const rows = d?.station_utilization ?? [];
    return {
      grid: { top: 12, right: 22, bottom: 24, left: 135 },
      tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
      xAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: 'rgba(255,255,255,0.06)' } },
        axisLabel: { color: '#7f8da3', fontSize: 10, formatter: '{value} kWh' },
      },
      yAxis: {
        type: 'category',
        data: rows.map((s) => (s.station_name.length > 18 ? `${s.station_name.slice(0, 17)}…` : s.station_name)),
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.12)' } },
        axisLabel: { color: '#c5cedb', fontSize: 11 },
      },
      series: [
        {
          name: 'Energy Delivered',
          type: 'bar',
          barMaxWidth: 16,
          itemStyle: { borderRadius: [0, 5, 5, 0], color: '#a3e635' },
          data: rows.map((s) => Number(s.total_energy_kwh)),
        },
      ],
    };
  }, [d?.station_utilization]);

  const attention = useMemo(
    () =>
      (d?.charger_health ?? [])
        .filter((c) => c.failure_prob_score >= 0.35 || c.status === 'Faulty' || c.status === 'Maintenance' || c.anomaly_count > 0)
        .slice(0, 5),
    [d]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <PageHeader
        title={`${greeting()}, ${firstName(me)}.`}
        lead={`Infrastructure command centre · synchronized at ${formatTime(new Date().toISOString())}`}
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <Link to="/app/map" className="btn btn--secondary btn--sm">
              <MapPin size={14} /> Network Map
            </Link>
            <Button
              variant="secondary"
              size="sm"
              icon={<RefreshCw size={14} />}
              onClick={() => {
                res.reload();
                admin.reload();
              }}
              loading={res.loading && Boolean(d)}
            >
              Refresh
            </Button>
          </div>
        }
      />

      {res.error && <ErrorState message={res.error} onRetry={res.reload} />}
      {!d && res.loading && <LoadingBlock rows={6} />}

      {d && (
        <>
          <StaggerContainer className="cs-kpi-grid">
            <StaggerItem className="cs-kpi-card">
              <span className="cs-kpi-card__label">Chargers Available</span>
              <span className="cs-kpi-card__val" style={{ color: 'var(--lime)' }}>
                <AnimatedNumber value={free} />/<AnimatedNumber value={d.kpis.total_chargers} />
              </span>
              <span className="cs-kpi-card__sub">{d.kpis.total_stations} Bengaluru hubs online</span>
            </StaggerItem>
            <StaggerItem className="cs-kpi-card">
              <span className="cs-kpi-card__label">Active Sessions</span>
              <span className="cs-kpi-card__val" style={{ color: 'var(--cyan)' }}>
                <AnimatedNumber value={d.kpis.active_sessions} />
              </span>
              <span className="cs-kpi-card__sub">{d.kpis.completed_sessions} completed total</span>
            </StaggerItem>
            <StaggerItem className="cs-kpi-card">
              <span className="cs-kpi-card__label">Energy Delivered</span>
              <span className="cs-kpi-card__val">
                <AnimatedNumber value={Math.round(admin.data?.overview.total_energy_kwh ?? 0)} suffix=" kWh" />
              </span>
              <span className="cs-kpi-card__sub">Verified metered consumption</span>
            </StaggerItem>
            <StaggerItem className="cs-kpi-card">
              <span className="cs-kpi-card__label">Settled Revenue</span>
              <span className="cs-kpi-card__val" style={{ color: 'var(--cyan)' }}>
                <AnimatedNumber value={Math.round(d.kpis.total_revenue)} prefix="₹" />
              </span>
              <span className="cs-kpi-card__sub">
                Avg {formatINR(admin.data?.overview.avg_revenue_per_session ?? 0)} / session
              </span>
            </StaggerItem>
          </StaggerContainer>

          <div className="cs-grid-asym">
            <Panel title="Daily Revenue Trend" subtitle="Settled PostgreSQL payments across active days">
              {d.daily_revenue.length ? (
                <EChart option={revenueChartOption} height={260} ariaLabel="Daily revenue trend chart" />
              ) : (
                <EmptyState title="No payments yet" body="Revenue appears here once drivers complete sessions." />
              )}
            </Panel>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <Panel title="Fleet Status Distribution">
                <StatusBar segments={d.charger_availability} />
              </Panel>

              <Panel
                title="Anomaly & Health Radar"
                actions={
                  <Link className="link-btn" to="/app/insights">
                    AI Insights →
                  </Link>
                }
              >
                {attention.length ? (
                  <ul className="list">
                    {attention.map((c) => (
                      <li key={c.charger_id}>
                        <span>
                          <span className="cell-main">
                            #{c.charger_id} {c.hardware_model}
                          </span>
                          <span className="cell-sub">
                            {c.station_name}
                            {c.anomaly_count ? ` · ${c.anomaly_count} alerts` : ''}
                          </span>
                        </span>
                        {c.status === 'Available' || c.status === 'Occupied' ? (
                          <RiskBadge score={c.failure_prob_score} />
                        ) : (
                          <StatusBadge status={c.status} />
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <EmptyState title="All chargers nominal" />
                )}
              </Panel>
            </div>
          </div>

          <div className="cs-grid-2">
            <Panel title="Energy Delivered by Hub" subtitle="Cumulative kWh across charging stations">
              <EChart option={stationEnergyOption} height={220} ariaLabel="Energy delivered by station" />
            </Panel>

            <Panel
              title="Real-Time Event Stream"
              subtitle="Live authenticated WebSocket events (sessions, status, telemetry)"
              actions={<span className="cs-badge cs-badge--lime"><Activity size={11} /> LIVE</span>}
            >
              {liveFeed.length ? (
                <ul className="list">
                  {liveFeed.map((ev, idx) => (
                    <li key={`${ev.timestamp}-${idx}`}>
                      <span className="mono" style={{ fontSize: '0.8rem', color: 'var(--cyan)' }}>{ev.event}</span>
                      <span className="mono muted" style={{ fontSize: '0.74rem' }}>{formatTime(ev.timestamp)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted" style={{ fontSize: '0.84rem' }}>
                  Listening on authenticated <code>/ws/live</code>. Start or stop a charging session or update charger status to see events stream here instantly.
                </p>
              )}
            </Panel>
          </div>

          <Panel
            title="Station Operations Matrix"
            flush
            actions={
              <ButtonLink to="/app/stations" variant="secondary" size="sm">
                Manage stations
              </ButtonLink>
            }
          >
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Station</th>
                    <th>Availability</th>
                    <th className="right">Sessions</th>
                    <th className="right">Energy</th>
                    <th className="right">Predicted Load</th>
                    <th className="right">Avg Risk</th>
                  </tr>
                </thead>
                <tbody>
                  {d.station_utilization.map((s) => (
                    <tr key={s.station_id}>
                      <td>
                        <span className="cell-main">{s.station_name}</span>
                        <span className="cell-sub">{s.location}</span>
                      </td>
                      <td style={{ minWidth: 160 }}>
                        <AvailabilityMeter free={s.available_chargers} total={s.total_chargers} />
                      </td>
                      <td className="right mono">{s.total_sessions}</td>
                      <td className="right mono">{formatKwh(s.total_energy_kwh)}</td>
                      <td className="right mono" style={{ color: 'var(--cyan)' }}>{formatKw(s.forecast_load_kw)}</td>
                      <td className="right mono">{Math.round(Number(s.avg_failure_risk) * 100)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}

/* =========================================================================
   EV DRIVER OVERVIEW
   ========================================================================= */
function DriverOverview() {
  const me = useCurrentUser();
  const res = useResource(
    () => Promise.all([api.sessions.list(), api.reservations.list(), api.vehicles.list(), api.payments.list(), api.chargers.list(), api.stations.list()]),
    []
  );
  const [startOpen, setStartOpen] = useState(false);
  const [startCharger, setStartCharger] = useState<number | undefined>();
  const [stopping, setStopping] = useState<ChargingSession | null>(null);
  const [vehicleOpen, setVehicleOpen] = useState(false);

  const d = useMemo(() => {
    if (!res.data) return null;
    const [sessions, reservations, vehicles, payments, chargers, stations] = res.data;
    const myVehicles = scopeVehicles(me, vehicles);
    const mySessions = scopeSessions(me, sessions, vehicles);
    const myPayments = scopePayments(me, payments, mySessions);
    const myReservations = scopeReservations(me, reservations);
    const active = mySessions.find((s) => !s.end_time) ?? null;
    const upcoming = myReservations
      .filter(isLiveReservation)
      .sort((a, b) => new Date(a.start_time).getTime() - new Date(b.start_time).getTime());
    const spent = myPayments.filter((p) => p.payment_status === 'Completed').reduce((s, p) => s + Number(p.amount), 0);
    const energy = mySessions.reduce((s, x) => s + Number(x.units_consumed_kwh || 0), 0);
    return {
      myVehicles,
      mySessions,
      active,
      nextBooking: upcoming[0] ?? null,
      upcomingCount: upcoming.length,
      spent,
      energy,
      chargers,
      stations,
    };
  }, [res.data, me]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <PageHeader title={`${greeting()}, ${firstName(me)}.`} lead="Your EV charging command cockpit at a glance." />
      {res.error && <ErrorState message={res.error} onRetry={res.reload} />}
      {!d && res.loading && <LoadingBlock rows={6} />}
      {d && (
        <>
          <div className="cs-grid-asym">
            {d.active ? (
              <ActiveSessionCard session={d.active} onStop={setStopping} />
            ) : d.nextBooking ? (
              <section className="spotlight" style={{ padding: 22 }}>
                <div>
                  <p className="muted" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <CalendarCheck size={14} aria-hidden /> Next confirmed booking
                  </p>
                  <h2 style={{ marginTop: 6 }}>{d.nextBooking.station_name}</h2>
                </div>
                <div className="spotlight__timer mono">{formatTime(d.nextBooking.start_time)}</div>
                <div className="spotlight__meta">
                  <span>
                    <span className="muted">Date</span>
                    <strong>{formatDate(d.nextBooking.start_time)}</strong>
                  </span>
                  <span>
                    <span className="muted">Until</span>
                    <strong>{formatTime(d.nextBooking.end_time)}</strong>
                  </span>
                  <span>
                    <span className="muted">Charger</span>
                    <strong>#{d.nextBooking.charger_id} {d.nextBooking.hardware_model}</strong>
                  </span>
                </div>
                <div className="spotlight__actions">
                  <Button
                    onClick={() => {
                      setStartCharger(d.nextBooking!.charger_id);
                      setStartOpen(true);
                    }}
                  >
                    Start charging
                  </Button>
                  <ButtonLink to="/app/bookings" variant="secondary">
                    All bookings
                  </ButtonLink>
                </div>
              </section>
            ) : (
              <section className="spotlight" style={{ padding: 22 }}>
                <div>
                  <p className="muted" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <Zap size={14} aria-hidden /> Ready to charge
                  </p>
                  <h2 style={{ marginTop: 6 }}>No active session</h2>
                  <p className="muted" style={{ marginTop: 8 }}>
                    Use the interactive Bengaluru map or Smart Finder to locate a compatible charger.
                  </p>
                </div>
                <div className="spotlight__actions" style={{ marginTop: 14 }}>
                  <ButtonLink to="/app/map">Open Network Map</ButtonLink>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setStartCharger(undefined);
                      setStartOpen(true);
                    }}
                  >
                    Start charging now
                  </Button>
                </div>
              </section>
            )}

            <Panel
              title="Your Garage"
              actions={
                <Button size="sm" variant="secondary" onClick={() => setVehicleOpen(true)}>
                  Add vehicle
                </Button>
              }
            >
              {d.myVehicles.length ? (
                <ul className="list">
                  {d.myVehicles.map((v) => (
                    <li key={v.vehicle_id}>
                      <span>
                        <span className="cell-main">{v.make_model}</span>
                        <span className="cell-sub mono">
                          {v.license_plate} · {v.connector_type} · {v.battery_cap_kwh} kWh
                        </span>
                      </span>
                      <Car size={16} className="muted" aria-hidden />
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState icon={<Car size={20} />} title="No vehicles yet" body="Add your EV to start charging." />
              )}
            </Panel>
          </div>

          <div className="cs-kpi-grid">
            <div className="cs-kpi-card">
              <span className="cs-kpi-card__label">Charging Sessions</span>
              <span className="cs-kpi-card__val"><AnimatedNumber value={d.mySessions.length} /></span>
            </div>
            <div className="cs-kpi-card">
              <span className="cs-kpi-card__label">Energy Charged</span>
              <span className="cs-kpi-card__val" style={{ color: 'var(--lime)' }}>
                <AnimatedNumber value={Math.round(d.energy)} suffix=" kWh" />
              </span>
            </div>
            <div className="cs-kpi-card">
              <span className="cs-kpi-card__label">Total Spent</span>
              <span className="cs-kpi-card__val" style={{ color: 'var(--cyan)' }}>
                <AnimatedNumber value={Math.round(d.spent)} prefix="₹" />
              </span>
            </div>
            <div className="cs-kpi-card">
              <span className="cs-kpi-card__label">Upcoming Bookings</span>
              <span className="cs-kpi-card__val"><AnimatedNumber value={d.upcomingCount} /></span>
            </div>
          </div>

          <div className="cs-grid-asym">
            <Panel
              title="Recent Sessions"
              flush
              actions={
                <ButtonLink to="/app/charging" variant="secondary" size="sm">
                  Cockpit →
                </ButtonLink>
              }
            >
              <SessionTable rows={d.mySessions.slice(0, 5)} compact />
            </Panel>

            <Panel title="Available Right Now">
              <ul className="list">
                {d.stations.map((s) => (
                  <li key={s.station_id}>
                    <span>
                      <span className="cell-main">{s.station_name}</span>
                      <span className="cell-sub">
                        <MapPin size={12} style={{ display: 'inline', verticalAlign: '-2px' }} /> {s.location}
                      </span>
                    </span>
                    <span className="mono" style={{ color: s.available_chargers > 0 ? 'var(--lime)' : 'var(--amber)' }}>
                      {s.available_chargers}/{s.total_chargers}
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>

          <StartSessionModal
            open={startOpen}
            onClose={() => setStartOpen(false)}
            onStarted={res.reload}
            vehicles={d.myVehicles}
            chargers={d.chargers}
            presetChargerId={startCharger}
          />
          <StopSessionModal
            session={stopping}
            onClose={() => setStopping(null)}
            onStopped={res.reload}
            batteryCapKwh={d.myVehicles.find((v) => v.vehicle_id === stopping?.vehicle_id)?.battery_cap_kwh}
          />
          <VehicleModal open={vehicleOpen} onClose={() => setVehicleOpen(false)} onSaved={res.reload} />
        </>
      )}
    </div>
  );
}
