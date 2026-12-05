import { lazy, Suspense, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BatteryCharging, CalendarCheck, Cpu, MapPin, ReceiptText, ShieldAlert, Zap } from 'lucide-react';
import { PublicNav } from '../components/layout/PublicNav';
import { AvailabilityMeter } from '../components/charts/StatusBar';
import { AnimatedNumber, StaggerContainer, StaggerItem } from '../components/motion/MotionPrimitives';
import { ButtonLink, ErrorState, LoadingBlock } from '../components/ui';
import { useResource } from '../hooks/useResource';
import { api } from '../lib/endpoints';
import { formatKw } from '../lib/format';
import { useAuth } from '../context/AuthContext';

const EVChargingScene = lazy(() => import('../components/three/EVChargingScene'));

const SUPPORT_EMAIL = (import.meta.env.VITE_SUPPORT_EMAIL as string | undefined) || 'support@chargesync.in';

const CAPABILITIES = [
  {
    icon: BatteryCharging,
    tag: 'LIVE GRID',
    title: 'Real-Time Charger Telemetry',
    body: 'Every kiosk streams voltage, current, temperature, and operational status directly from PostgreSQL.',
  },
  {
    icon: CalendarCheck,
    tag: 'ZERO CONFLICTS',
    title: 'Database-Enforced Slot Locking',
    body: 'GiST exclusion constraints guarantee two EV drivers can never double-book the same charging window.',
  },
  {
    icon: ReceiptText,
    tag: 'AUTO-METERED',
    title: 'Trapezoidal Energy Metering',
    body: 'Consumed kWh is integrated automatically on the backend and settled atomically at the hub tariff.',
  },
  {
    icon: Cpu,
    tag: 'ML + GEMINI AI',
    title: 'Forecasting & Anomaly Radar',
    body: 'Random Forest demand forecasting, Isolation Forest safety guards, and tool-calling Gemini assistance.',
  },
];

const FAQ = [
  {
    q: 'Do I need an account to view live Bengaluru availability?',
    a: 'No. Station locations, real-time free charger counts, and maximum power ratings are open to everyone. Sign in to book a slot, start charging, or use the AI assistant.',
  },
  {
    q: 'How is my final charging bill calculated?',
    a: 'The backend integrates power over time via trapezoidal integration and multiplies metered kWh by the station’s authoritative tariff (₹/kWh). You never manually enter kWh.',
  },
  {
    q: 'What prevents two drivers from booking the same charger?',
    a: 'PostgreSQL GiST exclusion constraints and row-level locking reject any overlapping time slot with HTTP 409 Conflict.',
  },
  {
    q: 'What happens if a charger reports overheating or a fault?',
    a: 'Critical telemetry triggers flag anomalies automatically and operators can place chargers in Maintenance, disabling bookings until resolved.',
  },
];

export function Landing() {
  const { user } = useAuth();
  const overview = useResource(() => api.publicOverview(), []);
  const stats = overview.data?.stats;

  const freePctNum = useMemo(() => {
    if (!stats || !stats.total_chargers) return 0;
    return Math.round((stats.available_chargers / stats.total_chargers) * 100);
  }, [stats]);

  const bookTo = user ? '/app/map' : '/login?next=/app/map';

  return (
    <div className="landing" id="top" style={{ minHeight: '100vh' }}>
      <PublicNav />

      {/* 3D Interactive Automotive Hero */}
      <section className="cs-landing-hero" aria-labelledby="hero-title">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <span className="cs-hero-eyebrow">
            <Zap size={13} /> BENGALURU EV INFRASTRUCTURE OS
          </span>
          <h1 id="hero-title" className="cs-hero-title">
            Precision EV Charging, Engineered in Real Time.
          </h1>
          <p className="muted" style={{ fontSize: '1.02rem', lineHeight: 1.6, maxWidth: 500 }}>
            Discover live charger availability across Bengaluru, reserve conflict-free fast-charging slots, stream metered
            energy flow, and settle bills automatically when you unplug.
          </p>

          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 4 }}>
            <ButtonLink to={user ? '/app' : '/login'} size="lg">
              {user ? 'Open Command Centre' : 'Launch Platform'} <ArrowRight size={16} />
            </ButtonLink>
            <ButtonLink to={{ hash: '#stations' }} variant="secondary" size="lg">
              Explore Live Hubs
            </ButtonLink>
          </div>

          <div className="cs-kpi-grid" style={{ gridTemplateColumns: 'repeat(3, 1fr)', marginTop: 8 }}>
            <div className="cs-kpi-card" style={{ padding: 13 }}>
              <span className="cs-kpi-card__label">Grid Ready</span>
              <span className="cs-kpi-card__val" style={{ fontSize: '1.35rem', color: 'var(--lime)' }}>
                {stats ? <AnimatedNumber value={freePctNum} suffix="%" /> : '—'}
              </span>
              <span className="cs-kpi-card__sub">
                {stats ? `${stats.available_chargers}/${stats.total_chargers} free now` : 'Connecting…'}
              </span>
            </div>
            <div className="cs-kpi-card" style={{ padding: 13 }}>
              <span className="cs-kpi-card__label">Peak DC Output</span>
              <span className="cs-kpi-card__val" style={{ fontSize: '1.35rem', color: 'var(--cyan)' }}>
                {stats ? <AnimatedNumber value={stats.max_power_kw} suffix=" kW" /> : '—'}
              </span>
              <span className="cs-kpi-card__sub">Ultra-fast CCS2</span>
            </div>
            <div className="cs-kpi-card" style={{ padding: 13 }}>
              <span className="cs-kpi-card__label">Delivered</span>
              <span className="cs-kpi-card__val" style={{ fontSize: '1.35rem' }}>
                {stats ? <AnimatedNumber value={Math.round(stats.total_energy_kwh)} suffix=" kWh" /> : '—'}
              </span>
              <span className="cs-kpi-card__sub">{stats ? `${stats.completed_sessions}+ sessions` : 'Live PostgreSQL'}</span>
            </div>
          </div>
        </div>

        {/* Lazy-loaded Interactive 3D Three.js EV Scene */}
        <Suspense
          fallback={
            <div className="cs-3d-frame" style={{ height: 430, display: 'grid', placeItems: 'center' }}>
              <span className="mono muted" style={{ fontSize: '0.82rem' }}>Initializing 3D WebGL Vehicle Engine…</span>
            </div>
          }
        >
          <EVChargingScene
            mode="idle"
            powerKw={stats?.max_power_kw ?? 180}
            height={430}
            hotspots={{
              batteryTitle: 'Network Energy Delivered',
              batteryValue: stats ? `${Math.round(stats.total_energy_kwh).toLocaleString()} kWh` : '—',
              batterySub: `${stats?.completed_sessions ?? 0} verified charging sessions`,
              portTitle: 'CCS2 / Type 2 Fast Port',
              portValue: stats ? `Up to ${formatKw(stats.max_power_kw)}` : '180 kW',
              portSub: 'Live trapezoidal power integration',
              thermalTitle: 'Network Readiness',
              thermalValue: stats ? `${stats.available_chargers}/${stats.total_chargers} Free` : '—',
              thermalSub: 'Isolation Forest + 75 °C safety guard',
            }}
          />
        </Suspense>
      </section>

      {/* Capabilities */}
      <section id="features" className="section" style={{ maxWidth: 1320, margin: '0 auto', padding: '24px 28px 48px' }}>
        <div style={{ marginBottom: 22 }}>
          <span className="cs-badge cs-badge--cyan">PLATFORM ARCHITECTURE</span>
          <h2 style={{ fontSize: '1.65rem', marginTop: 8 }}>Engineered from PostgreSQL to Cockpit.</h2>
        </div>
        <StaggerContainer className="cs-kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16 }}>
          {CAPABILITIES.map((c) => (
            <StaggerItem key={c.title} className="panel" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <c.icon size={20} style={{ color: 'var(--cyan)' }} />
                <span className="mono" style={{ fontSize: '0.68rem', color: 'var(--steel)' }}>{c.tag}</span>
              </div>
              <h3 style={{ fontSize: '1.02rem' }}>{c.title}</h3>
              <p className="muted" style={{ fontSize: '0.86rem', lineHeight: 1.55 }}>{c.body}</p>
            </StaggerItem>
          ))}
        </StaggerContainer>
      </section>

      {/* Live Stations Grid */}
      <section id="stations" className="section" style={{ maxWidth: 1320, margin: '0 auto', padding: '16px 28px 56px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: 12, marginBottom: 20 }}>
          <div>
            <span className="cs-badge cs-badge--lime">LIVE BENGALURU HUBS</span>
            <h2 style={{ fontSize: '1.65rem', marginTop: 8 }}>Real-Time Network Availability</h2>
          </div>
          <Link to={bookTo} className="btn btn--secondary btn--sm">
            Open Geographic Map <ArrowRight size={14} />
          </Link>
        </div>

        {overview.error && <ErrorState message={overview.error} onRetry={overview.reload} />}
        {overview.loading && !overview.data && <LoadingBlock rows={4} />}
        {overview.data && (
          <div className="cs-grid-2">
            {overview.data.stations.map((s) => (
              <div key={s.station_id} className="panel" style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                  <div>
                    <h3 style={{ fontSize: '1.08rem' }}>{s.station_name}</h3>
                    <p className="muted" style={{ fontSize: '0.83rem', marginTop: 4, display: 'flex', alignItems: 'center', gap: 5 }}>
                      <MapPin size={13} /> {s.location}
                    </p>
                  </div>
                  <span className={`cs-badge ${s.available_chargers > 0 ? 'cs-badge--lime' : 'cs-badge--amber'}`}>
                    {s.available_chargers}/{s.total_chargers} free
                  </span>
                </div>
                <AvailabilityMeter free={s.available_chargers} total={s.total_chargers} />
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                  <span className="mono muted" style={{ fontSize: '0.78rem' }}>
                    Max {formatKw(s.max_power_kw)} · {s.occupied_chargers} active · {s.unavailable_chargers} offline
                  </span>
                  <Link to={bookTo} className="btn btn--primary btn--sm">
                    Book Slot
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Support FAQ */}
      <section id="support" style={{ maxWidth: 1320, margin: '0 auto', padding: '8px 28px 64px' }}>
        <div className="panel" style={{ padding: 24 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
            <div>
              <span className="cs-badge cs-badge--cyan"><ShieldAlert size={12} /> SYSTEM FAQ</span>
              <h2 style={{ fontSize: '1.35rem', marginTop: 6 }}>How ChargeSync Works</h2>
            </div>
            <a href={`mailto:${SUPPORT_EMAIL}`} className="mono muted" style={{ fontSize: '0.82rem' }}>
              {SUPPORT_EMAIL}
            </a>
          </div>
          <div className="cs-grid-2">
            {FAQ.map((item) => (
              <div key={item.q} style={{ padding: 14, borderRadius: 10, background: 'var(--bg-2)', border: '1px solid var(--hairline)' }}>
                <strong style={{ fontSize: '0.9rem', color: 'var(--ink)' }}>{item.q}</strong>
                <p className="muted" style={{ fontSize: '0.84rem', marginTop: 6, lineHeight: 1.5 }}>{item.a}</p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
