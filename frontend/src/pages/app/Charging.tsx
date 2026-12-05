import { useMemo, useState } from 'react';
import { Plus, ReceiptText, Zap } from 'lucide-react';
import { Button, EmptyState, ErrorState, LoadingBlock, PageHeader, Panel, Stat, StatusBadge, Tabs } from '../../components/ui';
import { ActiveSessionCard } from '../../components/domain/ActiveSessionCard';
import { LiveEnergyFlow } from '../../components/domain/LiveEnergyFlow';
import { SessionTable } from '../../components/domain/SessionTable';
import { StartSessionModal } from '../../components/modals/StartSessionModal';
import { StopSessionModal } from '../../components/modals/StopSessionModal';
import { PaymentModal } from '../../components/modals/PaymentModal';
import { useCurrentUser } from '../../context/AuthContext';
import { useResource } from '../../hooks/useResource';
import { api } from '../../lib/endpoints';
import { formatDateTime, formatINR, formatKwh, formatNumber } from '../../lib/format';
import { scopePayments, scopeSessions, scopeVehicles } from '../../lib/scope';
import type { ChargingSession } from '../../lib/types';

type View = 'sessions' | 'payments';

export function Charging() {
  const me = useCurrentUser();
  const res = useResource(() => Promise.all([api.sessions.list(), api.payments.list(), api.chargers.list(), api.vehicles.list()]), []);
  const [view, setView] = useState<View>('sessions');
  const [startOpen, setStartOpen] = useState(false);
  const [stopping, setStopping] = useState<ChargingSession | null>(null);
  const [payOpen, setPayOpen] = useState(false);

  const d = useMemo(() => {
    if (!res.data) return null;
    const [sessions, payments, chargers, vehicles] = res.data;
    const mySessions = scopeSessions(me, sessions, vehicles);
    const myPayments = scopePayments(me, payments, mySessions);
    return {
      chargers,
      vehicles,
      myVehicles: scopeVehicles(me, vehicles),
      active: mySessions.filter((s) => !s.end_time),
      history: mySessions.filter((s) => s.end_time),
      payments: myPayments,
      paid: myPayments.filter((p) => p.payment_status === 'Completed').reduce((s, p) => s + Number(p.amount), 0),
      energy: mySessions.reduce((s, x) => s + Number(x.units_consumed_kwh || 0), 0),
      allSessions: sessions,
    };
  }, [res.data, me]);

  return (
    <>
      <PageHeader
        title="Charging"
        lead={me.isOperator ? 'Live sessions across the network, session history and payments.' : 'Start and stop charging, and see your receipts.'}
        actions={
          <>
            {me.isOperator && (
              <Button variant="secondary" icon={<ReceiptText size={15} />} onClick={() => setPayOpen(true)} disabled={!d}>
                Record payment
              </Button>
            )}
            <Button icon={<Zap size={15} />} onClick={() => setStartOpen(true)} disabled={!d}>
              Start charging
            </Button>
          </>
        }
      />
      {res.error && <ErrorState message={res.error} onRetry={res.reload} />}
      {!d && res.loading && <LoadingBlock rows={6} />}
      {d && (
        <>
          <div style={{ marginBottom: 18 }}>
            <LiveEnergyFlow />
          </div>
          {d.active.length > 0 ? (
            <div className="grid grid--2" style={{ marginBottom: 20 }}>
              {d.active.map((s) => (
                <ActiveSessionCard key={s.session_id} session={s} onStop={setStopping} />
              ))}
            </div>
          ) : (
            <Panel className="mt" >
              <EmptyState
                icon={<Zap size={22} />}
                title={me.isOperator ? 'No one is charging right now' : 'You’re not charging right now'}
                body="Plug in at a free charger, then start a session here. The charger is reserved for you until you stop."
                action={
                  <Button icon={<Plus size={15} />} onClick={() => setStartOpen(true)}>
                    Start charging
                  </Button>
                }
              />
            </Panel>
          )}

          <div className="kpis mt">
            <Stat value={formatNumber(d.history.length)} label="Completed sessions" />
            <Stat value={formatKwh(d.energy)} label="Energy delivered" />
            <Stat value={formatNumber(d.payments.length)} label="Payments" />
            <Stat value={formatINR(d.paid, true)} label={me.isOperator ? 'Collected' : 'Paid'} />
          </div>

          <Tabs
            label="History view"
            value={view}
            onChange={setView}
            tabs={[
              { key: 'sessions', label: 'Sessions', count: d.history.length },
              { key: 'payments', label: 'Payments', count: d.payments.length },
            ]}
          />
          <Panel flush>
            {view === 'sessions' ? (
              d.history.length ? (
                <SessionTable rows={d.history} />
              ) : (
                <EmptyState title="No finished sessions yet" />
              )
            ) : d.payments.length ? (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Paid on</th>
                      <th>Session</th>
                      <th>Station</th>
                      <th className="right">Energy</th>
                      <th>Method</th>
                      <th>Status</th>
                      <th className="right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.payments.map((p) => (
                      <tr key={p.payment_id}>
                        <td>
                          <span className="cell-main">{formatDateTime(p.tx_timestamp)}</span>
                          <span className="cell-sub">Payment #{p.payment_id}</span>
                        </td>
                        <td>
                          #{p.session_id}
                          <span className="cell-sub">{p.license_plate}</span>
                        </td>
                        <td>{p.station_name}</td>
                        <td className="right">{formatKwh(p.units_consumed_kwh)}</td>
                        <td>{p.payment_method}</td>
                        <td>
                          <StatusBadge status={p.payment_status} />
                        </td>
                        <td className="right cell-main">{formatINR(p.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState title="No payments yet" body="A payment is created automatically when a session is stopped." />
            )}
          </Panel>
        </>
      )}

      <StartSessionModal open={startOpen} onClose={() => setStartOpen(false)} onStarted={res.reload} chargers={d?.chargers ?? []} vehicles={d?.myVehicles ?? []} />
      <StopSessionModal
        session={stopping}
        onClose={() => setStopping(null)}
        onStopped={res.reload}
        batteryCapKwh={d?.vehicles.find((v) => v.vehicle_id === stopping?.vehicle_id)?.battery_cap_kwh}
      />
      {me.isOperator && <PaymentModal open={payOpen} onClose={() => setPayOpen(false)} onSaved={res.reload} sessions={(d?.allSessions ?? []).filter((s) => s.end_time)} />}
    </>
  );
}
