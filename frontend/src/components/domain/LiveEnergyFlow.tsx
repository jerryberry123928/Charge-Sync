import { lazy, Suspense } from 'react';
import { AlertTriangle, Cpu, Zap } from 'lucide-react';
import { useResource } from '../../hooks/useResource';
import { useLiveEvents } from '../../hooks/useLiveEvents';
import { api } from '../../lib/endpoints';
import { AnimatedNumber } from '../motion/MotionPrimitives';

const EVChargingScene = lazy(() => import('../three/EVChargingScene'));

export function LiveEnergyFlow() {
  const { data, loading, reload } = useResource(() => api.liveFlow(), []);

  useLiveEvents((ev) => {
    if (ev.event === 'telemetry_tick' || ev.event === 'session_started' || ev.event === 'session_closed') {
      reload();
    }
  });

  if (loading) {
    return (
      <div className="panel" style={{ padding: 18 }}>
        <p className="muted mono" style={{ fontSize: '0.82rem' }}>Synchronizing live energy conduits…</p>
      </div>
    );
  }

  const sessions = data?.sessions ?? [];
  const active = sessions[0] ?? null;

  const progress = active ? active.progress_pct : 0;
  const radius = 50;
  const circ = 2 * Math.PI * radius;
  const dashOffset = circ * (1 - progress / 100);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Immersive 3D EV Charging Scene + Live Telemetry Side-by-Side */}
      <div className="cs-grid-asym">
        <Suspense
          fallback={
            <div className="cs-3d-frame" style={{ height: 340, display: 'grid', placeItems: 'center' }}>
              <span className="mono muted" style={{ fontSize: '0.8rem' }}>Loading 3D Charging Cockpit…</span>
            </div>
          }
        >
          <EVChargingScene
            mode={active ? 'charging' : 'idle'}
            powerKw={active?.live_power_kw ?? 0}
            anomaly={Boolean(active?.telemetry_anomaly)}
            height={340}
            hotspots={{
              batteryTitle: active ? active.make_model : 'EV Battery System',
              batteryValue: active ? `${active.estimated_energy_kwh.toFixed(2)} / ${active.battery_cap_kwh} kWh` : 'Standby',
              batterySub: active ? `${active.license_plate} · ${active.connector_type}` : 'Connect a vehicle to meter energy',
              portTitle: active ? `Charger #${active.charger_id}` : 'CCS2 / Type 2 Conduit',
              portValue: active ? `${active.live_power_kw.toFixed(1)} kW` : '0.0 kW',
              portSub: active
                ? active.voltage
                  ? `${active.voltage} V · ${active.current_amp ?? 0} A`
                  : `Rated ${active.max_power_kw} kW`
                : 'Ready for dispatch',
              thermalTitle: 'Thermal & Safety Guard',
              thermalValue: active?.temp_c ? `${active.temp_c} °C` : 'Nominal',
              thermalSub: active?.telemetry_anomaly
                ? 'ANOMALY FLAGGED — inspect hardware'
                : 'Auto-flags >= 75 °C or fault codes',
            }}
          />
        </Suspense>

        {/* Precision Digital Cockpit Readout */}
        <div className="panel" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14, justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
            <div>
              <span className={`cs-badge ${active ? 'cs-badge--lime' : 'cs-badge--cyan'}`}>
                {active
                  ? active.power_source === 'simulated_meter'
                    ? 'ACTIVE · SIMULATED METER'
                    : 'ACTIVE · HARDWARE METER'
                  : 'COCKPIT STANDBY'}
              </span>
              <h2 style={{ fontSize: '1.15rem', marginTop: 8 }}>
                {active ? `Session #${active.session_id} · ${active.make_model}` : 'No Active Session'}
              </h2>
              <p className="muted" style={{ fontSize: '0.8rem', marginTop: 2 }}>
                {active ? `${active.station_name} · #${active.charger_id} ${active.hardware_model}` : 'Start a session below to engage live metering.'}
              </p>
            </div>
            {active?.telemetry_anomaly && (
              <span className="cs-badge cs-badge--red">
                <AlertTriangle size={11} /> ALERT
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
            <svg width={118} height={118} viewBox="0 0 118 118" style={{ flexShrink: 0 }}>
              <circle cx={59} cy={59} r={radius} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={9} />
              <circle
                cx={59}
                cy={59}
                r={radius}
                fill="none"
                stroke={active?.telemetry_anomaly ? 'var(--red)' : active ? 'var(--lime)' : 'var(--cyan)'}
                strokeWidth={9}
                strokeLinecap="round"
                strokeDasharray={circ}
                strokeDashoffset={dashOffset}
                transform="rotate(-90 59 59)"
                style={{ transition: 'stroke-dashoffset 0.5s ease' }}
              />
              <text x={59} y={56} textAnchor="middle" fill="#f3f6fb" fontSize="19" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                {Math.round(progress)}%
              </text>
              <text x={59} y={72} textAnchor="middle" fill="#7f8da3" fontSize="9" fontFamily="JetBrains Mono, monospace">
                {active ? 'METERED' : 'IDLE'}
              </text>
            </svg>

            <div className="cs-kpi-grid" style={{ flex: 1, gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
              <div className="cs-kpi-card" style={{ padding: 10 }}>
                <span className="cs-kpi-card__label"><Zap size={10} /> Power</span>
                <span className="cs-kpi-card__val" style={{ fontSize: '1.1rem', color: 'var(--cyan)' }}>
                  <AnimatedNumber value={active?.live_power_kw ?? 0} decimals={1} suffix=" kW" />
                </span>
              </div>
              <div className="cs-kpi-card" style={{ padding: 10 }}>
                <span className="cs-kpi-card__label">Energy</span>
                <span className="cs-kpi-card__val" style={{ fontSize: '1.1rem', color: 'var(--lime)' }}>
                  <AnimatedNumber value={active?.estimated_energy_kwh ?? 0} decimals={2} suffix=" kWh" />
                </span>
              </div>
              <div className="cs-kpi-card" style={{ padding: 10 }}>
                <span className="cs-kpi-card__label">Auto Bill</span>
                <span className="cs-kpi-card__val" style={{ fontSize: '1.1rem' }}>
                  <AnimatedNumber value={active?.estimated_cost_inr ?? 0} decimals={2} prefix="₹" />
                </span>
              </div>
              <div className="cs-kpi-card" style={{ padding: 10 }}>
                <span className="cs-kpi-card__label"><Cpu size={10} /> Temp</span>
                <span className="cs-kpi-card__val" style={{ fontSize: '1.1rem' }}>
                  {active?.temp_c ? `${active.temp_c}°C` : '—'}
                </span>
              </div>
            </div>
          </div>

          {/* Animated Station -> Charger -> Vehicle Conduit Strip */}
          <svg viewBox="0 0 600 54" style={{ width: '100%', height: 54, background: 'var(--bg-0)', borderRadius: 10, border: '1px solid var(--hairline)' }}>
            <rect x={8} y={9} width={156} height={36} rx={7} fill="#111722" stroke="#00d4ff" strokeWidth="1.2" />
            <text x={86} y={31} textAnchor="middle" fill="#f3f6fb" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
              {active ? active.station_name.slice(0, 16) : 'STATION HUB'}
            </text>
            <line x1={164} y1={27} x2={222} y2={27} stroke={active ? '#00d4ff' : '#334155'} strokeWidth={active ? 2.5 : 1.5} className={active ? 'cs-flow-line' : ''} />
            <rect x={222} y={9} width={156} height={36} rx={7} fill="#111722" stroke={active ? '#a3e635' : '#334155'} strokeWidth="1.2" />
            <text x={300} y={31} textAnchor="middle" fill="#f3f6fb" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
              {active ? `CHARGER #${active.charger_id}` : 'CHARGER UNIT'}
            </text>
            <line x1={378} y1={27} x2={436} y2={27} stroke={active ? '#a3e635' : '#334155'} strokeWidth={active ? 2.5 : 1.5} className={active ? 'cs-flow-line' : ''} />
            <rect x={436} y={9} width={156} height={36} rx={7} fill="#111722" stroke={active ? '#a3e635' : '#334155'} strokeWidth="1.2" />
            <text x={514} y={31} textAnchor="middle" fill="#f3f6fb" fontSize="10.5" fontFamily="JetBrains Mono, monospace">
              {active ? active.license_plate : 'VEHICLE'}
            </text>
          </svg>
        </div>
      </div>
    </div>
  );
}
