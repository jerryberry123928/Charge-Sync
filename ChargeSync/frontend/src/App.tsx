import React, { useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  Brain,
  CalendarCheck,
  Car,
  CreditCard,
  FileText,
  LayoutDashboard,
  LogOut,
  MapPin,
  PlugZap,
  Settings,
  ShieldCheck,
  Users,
  Zap,
} from 'lucide-react';
import { apiRequest, getToken, setToken } from './api';

type NavKey =
  | 'dashboard'
  | 'users'
  | 'vehicles'
  | 'stations'
  | 'chargers'
  | 'reservations'
  | 'sessions'
  | 'payments'
  | 'telemetry'
  | 'ai'
  | 'reports'
  | 'settings';

interface AuthUser {
  user_id: number;
  fname?: string;
  lname?: string;
  name?: string;
  email: string;
  role: 'EV_USER' | 'OPERATOR';
}

const NAV_ITEMS: { key: NavKey; label: string; icon: React.ReactNode }[] = [
  { key: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard size={17} /> },
  { key: 'users', label: 'Users', icon: <Users size={17} /> },
  { key: 'vehicles', label: 'Vehicles', icon: <Car size={17} /> },
  { key: 'stations', label: 'Stations', icon: <MapPin size={17} /> },
  { key: 'chargers', label: 'Chargers', icon: <PlugZap size={17} /> },
  { key: 'reservations', label: 'Reservations', icon: <CalendarCheck size={17} /> },
  { key: 'sessions', label: 'Charging Sessions', icon: <Zap size={17} /> },
  { key: 'payments', label: 'Payments', icon: <CreditCard size={17} /> },
  { key: 'telemetry', label: 'Telemetry (JSONB)', icon: <Activity size={17} /> },
  { key: 'ai', label: 'AI Predictions', icon: <Brain size={17} /> },
  { key: 'reports', label: 'Reports & Views', icon: <FileText size={17} /> },
  { key: 'settings', label: 'Settings & RBAC', icon: <Settings size={17} /> },
];

function statusBadge(status: string) {
  const s = (status || '').toLowerCase();
  if (['available', 'completed', 'confirmed', 'healthy'].includes(s)) return 'badge badge-green';
  if (['occupied', 'active', 'pending'].includes(s)) return 'badge badge-blue';
  if (['maintenance', 'warning', 'reserved'].includes(s)) return 'badge badge-amber';
  if (['faulty', 'failed', 'cancelled', 'critical'].includes(s)) return 'badge badge-red';
  return 'badge badge-slate';
}

function toLocalInputValue(d: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeNav, setActiveNav] = useState<NavKey>('dashboard');
  const [banner, setBanner] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(
    null
  );

  // Auth form state
  const [loginEmail, setLoginEmail] = useState('jerome.antony@chargesync.in');
  const [loginPassword, setLoginPassword] = useState('Admin@123');
  const [authError, setAuthError] = useState('');

  // Data states
  const [summary, setSummary] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [stations, setStations] = useState<any[]>([]);
  const [chargers, setChargers] = useState<any[]>([]);
  const [reservations, setReservations] = useState<any[]>([]);
  const [sessions, setSessions] = useState<any[]>([]);
  const [payments, setPayments] = useState<any[]>([]);
  const [telemetry, setTelemetry] = useState<any[]>([]);
  const [aiForecast, setAiForecast] = useState<any>(null);
  const [aiMaintenance, setAiMaintenance] = useState<any>(null);
  const [reportViews, setReportViews] = useState<any>(null);

  // Forms state
  const [userForm, setUserForm] = useState({ fname: '', lname: '', email: '', phone: '' });
  const [vehicleForm, setVehicleForm] = useState({
    license_plate: '',
    make_model: '',
    battery_cap_kwh: '45',
    connector_type: 'CCS2',
    user_id: '1',
  });
  const [stationForm, setStationForm] = useState({
    station_name: '',
    location: '',
    forecast_load_kw: '30',
  });
  const [chargerForm, setChargerForm] = useState({
    hardware_model: '',
    max_power_kw: '60',
    status: 'Available',
    station_id: '1',
  });
  const now = new Date();
  const in2h = new Date(now.getTime() + 2 * 3600 * 1000);
  const in3h = new Date(now.getTime() + 3 * 3600 * 1000);
  const [resForm, setResForm] = useState({
    user_id: '4',
    charger_id: '1',
    start_time: toLocalInputValue(in2h),
    end_time: toLocalInputValue(in3h),
  });
  const [availResult, setAvailResult] = useState<{ available: boolean; reason: string } | null>(
    null
  );
  const [sessionForm, setSessionForm] = useState({ vehicle_id: '1', charger_id: '1' });
  const [closeForm, setCloseForm] = useState({
    session_id: '',
    units_consumed_kwh: '24.5',
    payment_method: 'UPI',
  });
  const [paymentForm, setPaymentForm] = useState({
    session_id: '',
    amount: '450',
    payment_method: 'UPI',
    payment_status: 'Completed',
  });
  const [telemetryForm, setTelemetryForm] = useState({
    charger_id: '1',
    session_id: '',
    voltage: '401.5',
    current: '85.2',
    temp_c: '42.0',
    fault_codes: '',
  });
  const [telemetryFilter, setTelemetryFilter] = useState({
    fault_code: '',
    min_temp: '',
    anomalies_only: false,
  });

  const showBanner = (type: 'success' | 'error' | 'info', text: string) => {
    setBanner({ type, text });
  };

  useEffect(() => {
    if (getToken()) {
      apiRequest<AuthUser>('/api/auth/me')
        .then((u) => setUser(u))
        .catch(() => setToken(null));
    }
  }, []);

  const loadAll = async () => {
    try {
      const [sum, u, v, s, c, r, sess, pay, tel, rep] = await Promise.all([
        apiRequest('/api/dashboard/summary'),
        apiRequest('/api/users'),
        apiRequest('/api/vehicles'),
        apiRequest('/api/stations'),
        apiRequest('/api/chargers'),
        apiRequest('/api/reservations'),
        apiRequest('/api/sessions'),
        apiRequest('/api/payments'),
        apiRequest('/api/telemetry'),
        apiRequest('/api/reports/views'),
      ]);
      setSummary(sum);
      setUsers(u);
      setVehicles(v);
      setStations(s);
      setChargers(c);
      setReservations(r);
      setSessions(sess);
      setPayments(pay);
      setTelemetry(tel);
      setReportViews(rep);
    } catch (err: any) {
      showBanner('error', err.message);
    }
  };

  useEffect(() => {
    if (user) loadAll();
  }, [user]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    try {
      const res = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      setToken(res.access_token);
      setUser(res.user);
    } catch (err: any) {
      setAuthError(err.message);
    }
  };

  const handleLogout = () => {
    setToken(null);
    setUser(null);
    setBanner(null);
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          fname: userForm.fname,
          lname: userForm.lname,
          email: userForm.email,
          phone_numbers: userForm.phone ? [userForm.phone] : [],
        }),
      });
      setUserForm({ fname: '', lname: '', email: '', phone: '' });
      showBanner('success', 'User registered successfully.');
      loadAll();
    } catch (err: any) {
      showBanner('error', err.message);
    }
  };

  const handleCreateVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/vehicles', {
        method: 'POST',
        body: JSON.stringify({
          license_plate: vehicleForm.license_plate,
          make_model: vehicleForm.make_model,
          battery_cap_kwh: Number(vehicleForm.battery_cap_kwh),
          connector_type: vehicleForm.connector_type,
          user_id: Number(vehicleForm.user_id),
        }),
      });
      setVehicleForm({ ...vehicleForm, license_plate: '', make_model: '' });
      showBanner('success', 'Vehicle registered successfully.');
      loadAll();
    } catch (err: any) {
      showBanner('error', err.message);
    }
  };

  const handleCreateStation = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/stations', {
        method: 'POST',
        body: JSON.stringify({
          station_name: stationForm.station_name,
          location: stationForm.location,
          forecast_load_kw: Number(stationForm.forecast_load_kw),
        }),
      });
      setStationForm({ station_name: '', location: '', forecast_load_kw: '30' });
      showBanner('success', 'Station added successfully.');
      loadAll();
    } catch (err: any) {
      showBanner('error', err.message);
    }
  };

  const handleCreateCharger = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/chargers', {
        method: 'POST',
        body: JSON.stringify({
          hardware_model: chargerForm.hardware_model,
          max_power_kw: Number(chargerForm.max_power_kw),
          status: chargerForm.status,
          station_id: Number(chargerForm.station_id),
        }),
      });
      setChargerForm({ ...chargerForm, hardware_model: '' });
      showBanner('success', 'Charger added successfully.');
      loadAll();
    } catch (err: any) {
      showBanner('error', err.message);
    }
  };

  const handleCheckAvailability = async () => {
    setAvailResult(null);
    if (new Date(resForm.end_time) <= new Date(resForm.start_time)) {
      showBanner('error', 'Validation Error: End Time must be strictly later than Start Time.');
      return;
    }
    try {
      const qs = new URLSearchParams({
        charger_id: resForm.charger_id,
        start_time: new Date(resForm.start_time).toISOString(),
        end_time: new Date(resForm.end_time).toISOString(),
      });
      const res = await apiRequest(`/api/reservations/check?${qs.toString()}`);
      setAvailResult(res);
      showBanner(res.available ? 'success' : 'error', res.reason);
    } catch (err: any) {
      showBanner('error', err.message);
    }
  };

  const handleCreateReservation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (new Date(resForm.end_time) <= new Date(resForm.start_time)) {
      showBanner('error', 'Validation Error: End Time must be strictly later than Start Time.');
      return;
    }
    try {
      const created = await apiRequest('/api/reservations', {
        method: 'POST',
        body: JSON.stringify({
          user_id: Number(resForm.user_id),
          charger_id: Number(resForm.charger_id),
          start_time: new Date(resForm.start_time).toISOString(),
          end_time: new Date(resForm.end_time).toISOString(),
        }),
      });
      showBanner(
        'success',
        `Reservation #${created.reservation_id} confirmed for Charger #${created.charger_id}.`
      );
      setAvailResult(null);
      loadAll();
    } catch (err: any) {
      showBanner('error', err.message);
    }
  };

  const handleStartSession = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const s = await apiRequest('/api/sessions/start', {
        method: 'POST',
        body: JSON.stringify({
          vehicle_id: Number(sessionForm.vehicle_id),
          charger_id: Number(sessionForm.charger_id),
        }),
      });
      showBanner('success', `Charging Session #${s.session_id} started atomically.`);
      loadAll();
    } catch (err: any) {
      showBanner('error', err.message);
    }
  };

  const handleCloseSession = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest(`/api/sessions/${closeForm.session_id}/close`, {
        method: 'POST',
        body: JSON.stringify({
          end_time: new Date().toISOString(),
          units_consumed_kwh: Number(closeForm.units_consumed_kwh),
          payment_method: closeForm.payment_method,
          payment_status: 'Completed',
        }),
      });
      showBanner(
        'success',
        `Session #${res.session_id} closed & Payment #${res.payment_id} (₹${res.billed_amount}) generated atomically.`
      );
      setCloseForm({ ...closeForm, session_id: '' });
      loadAll();
    } catch (err: any) {
      showBanner('error', err.message);
    }
  };

  const handleCreatePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (Number(paymentForm.amount) < 0) {
      showBanner('error', 'Validation Error: Payment amount cannot be negative.');
      return;
    }
    try {
      await apiRequest('/api/payments', {
        method: 'POST',
        body: JSON.stringify({
          session_id: Number(paymentForm.session_id),
          amount: Number(paymentForm.amount),
          payment_method: paymentForm.payment_method,
          payment_status: paymentForm.payment_status,
        }),
      });
      showBanner('success', 'Simulated payment recorded successfully.');
      loadAll();
    } catch (err: any) {
      showBanner('error', err.message);
    }
  };

  const handleIngestTelemetry = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const faults = telemetryForm.fault_codes
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await apiRequest('/api/telemetry', {
        method: 'POST',
        body: JSON.stringify({
          charger_id: Number(telemetryForm.charger_id),
          session_id: telemetryForm.session_id ? Number(telemetryForm.session_id) : null,
          sensor_payload_jsonb: {
            voltage: Number(telemetryForm.voltage),
            current: Number(telemetryForm.current),
            temp_c: Number(telemetryForm.temp_c),
            fault_codes: faults,
          },
        }),
      });
      showBanner('success', 'JSONB telemetry packet ingested into CHARGER_TELEMETRY.');
      loadAll();
    } catch (err: any) {
      showBanner('error', err.message);
    }
  };

  const handleFilterTelemetry = async () => {
    try {
      const qs = new URLSearchParams();
      if (telemetryFilter.fault_code) qs.set('fault_code', telemetryFilter.fault_code);
      if (telemetryFilter.min_temp) qs.set('min_temp', telemetryFilter.min_temp);
      if (telemetryFilter.anomalies_only) qs.set('anomalies_only', 'true');
      const data = await apiRequest(`/api/telemetry?${qs.toString()}`);
      setTelemetry(data);
      showBanner('info', `JSONB query returned ${data.length} telemetry records.`);
    } catch (err: any) {
      showBanner('error', err.message);
    }
  };

  const handleRunForecast = async () => {
    try {
      const res = await apiRequest('/api/ai/forecast?persist=true', { method: 'POST' });
      setAiForecast(res);
      showBanner('success', 'AI Demand Forecasting completed & STATION.Forecast_Load_kW updated.');
      loadAll();
    } catch (err: any) {
      showBanner('error', err.message);
    }
  };

  const handleRunMaintenance = async () => {
    try {
      const res = await apiRequest('/api/ai/predictive-maintenance?persist=true', {
        method: 'POST',
      });
      setAiMaintenance(res);
      showBanner(
        'success',
        'AI Isolation Forest Predictive Maintenance completed & CHARGER.Failure_Prob_Score updated.'
      );
      loadAll();
    } catch (err: any) {
      showBanner('error', err.message);
    }
  };

  if (!user) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <div className="auth-brand">
            <div className="auth-brand-icon">
              <Zap size={22} />
            </div>
            <div>
              <h2>ChargeSync</h2>
              <span style={{ fontSize: '0.78rem', color: '#64748b' }}>
                Hybrid PostgreSQL + AI EV Charging Platform
              </span>
            </div>
          </div>
          <p className="auth-subtitle">
            RVCE CSE (AI &amp; ML) — DBMS Project (CD252IA)
          </p>

          {authError && <div className="alert alert-error">{authError}</div>}

          <form onSubmit={handleLogin}>
            <div className="field">
              <label>Email Address</label>
              <input
                type="email"
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Password</label>
              <input
                type="password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>
              Sign In to ChargeSync
            </button>
          </form>

          <div className="demo-box">
            <strong>Demo Accounts (RBAC):</strong>
            <div>Operator: jerome.antony@chargesync.in / Admin@123</div>
            <div>EV User: ananya.rao@evdriver.in / User@123</div>
            <div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setLoginEmail('jerome.antony@chargesync.in');
                  setLoginPassword('Admin@123');
                }}
              >
                Use Operator
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setLoginEmail('ananya.rao@evdriver.in');
                  setLoginPassword('User@123');
                }}
              >
                Use EV User
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-logo">
          <div className="auth-brand-icon" style={{ width: 34, height: 34 }}>
            <Zap size={18} />
          </div>
          <div>
            <h2>ChargeSync</h2>
            <span>PostgreSQL + JSONB + AI</span>
          </div>
        </div>

        {NAV_ITEMS.map((item) => (
          <button
            key={item.key}
            className={`nav-item ${activeNav === item.key ? 'active' : ''}`}
            onClick={() => {
              setActiveNav(item.key);
              setBanner(null);
            }}
          >
            {item.icon}
            {item.label}
          </button>
        ))}

        <div className="sidebar-footer">
          <div className="user-pill">
            <div style={{ fontWeight: 600, color: '#fff' }}>
              {user.name || `${user.fname} ${user.lname}`}
            </div>
            <div style={{ color: '#94a3b8', fontSize: '0.73rem' }}>{user.email}</div>
            <span className={`role-tag ${user.role.toLowerCase()}`}>{user.role}</span>
          </div>
          <button className="nav-item" onClick={handleLogout}>
            <LogOut size={16} /> Sign Out
          </button>
        </div>
      </aside>

      <main className="main-content">
        <div className="page-header">
          <div>
            <h1>{NAV_ITEMS.find((n) => n.key === activeNav)?.label}</h1>
            <p>ChargeSync Hybrid EV Charging Network Management System</p>
          </div>
          <button className="btn btn-secondary" onClick={loadAll}>
            Refresh Live Data
          </button>
        </div>

        {banner && (
          <div className={`alert alert-${banner.type}`}>
            <span>{banner.text}</span>
          </div>
        )}

        {/* 1. DASHBOARD */}
        {activeNav === 'dashboard' && summary && (
          <>
            <div className="kpi-grid">
              <div className="kpi-card">
                <div className="kpi-label">Registered Users</div>
                <div className="kpi-value">{summary.kpis.total_users}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">EV Vehicles</div>
                <div className="kpi-value">{summary.kpis.total_vehicles}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Stations / Chargers</div>
                <div className="kpi-value">
                  {summary.kpis.total_stations} / {summary.kpis.total_chargers}
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Active / Completed</div>
                <div className="kpi-value">
                  {summary.kpis.active_sessions} / {summary.kpis.completed_sessions}
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Total Revenue (INR)</div>
                <div className="kpi-value">₹{summary.kpis.total_revenue.toLocaleString()}</div>
                <div className="kpi-sub">Simulated academic billing</div>
              </div>
            </div>

            <div className="grid-2">
              <div className="card">
                <h3>
                  Predicted Station Demand (kW) <BarChart3 size={18} />
                </h3>
                {summary.station_utilization.map((st: any) => (
                  <div className="bar-row" key={st.station_id}>
                    <div className="bar-label">{st.station_name}</div>
                    <div className="bar-track">
                      <div
                        className="bar-fill"
                        style={{ width: `${Math.min(100, (Number(st.forecast_load_kw) / 100) * 100)}%` }}
                      />
                    </div>
                    <div className="bar-val">{Number(st.forecast_load_kw).toFixed(1)} kW</div>
                  </div>
                ))}
              </div>

              <div className="card">
                <h3>
                  Charger Failure Risk Indicators <ShieldCheck size={18} />
                </h3>
                {summary.charger_health.slice(0, 6).map((ch: any) => {
                  const pct = Math.round(Number(ch.failure_prob_score) * 100);
                  return (
                    <div className="bar-row" key={ch.charger_id}>
                      <div className="bar-label">
                        #{ch.charger_id} {ch.hardware_model}
                      </div>
                      <div className="bar-track">
                        <div
                          className={`bar-fill ${pct >= 50 ? 'danger' : ''}`}
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                      <div className="bar-val">{pct}% risk</div>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}

        {/* 2. USERS */}
        {activeNav === 'users' && (
          <>
            <div className="card">
              <h3>User Registration Form (Operator Only)</h3>
              <form onSubmit={handleCreateUser}>
                <div className="form-grid">
                  <div className="field">
                    <label>First Name</label>
                    <input
                      value={userForm.fname}
                      onChange={(e) => setUserForm({ ...userForm, fname: e.target.value })}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Last Name</label>
                    <input
                      value={userForm.lname}
                      onChange={(e) => setUserForm({ ...userForm, lname: e.target.value })}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Email</label>
                    <input
                      type="email"
                      value={userForm.email}
                      onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Phone Number</label>
                    <input
                      placeholder="+91-9876543210"
                      value={userForm.phone}
                      onChange={(e) => setUserForm({ ...userForm, phone: e.target.value })}
                    />
                  </div>
                </div>
                <button type="submit" className="btn btn-primary">
                  Register User
                </button>
              </form>
            </div>

            <div className="card">
              <h3>Registered Users &amp; Multi-Phone Numbers (USER + USER_PHONE)</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>User_ID</th>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Role</th>
                      <th>Phone Numbers</th>
                      <th>Vehicles</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u.user_id}>
                        <td>#{u.user_id}</td>
                        <td>
                          {u.fname} {u.lname}
                        </td>
                        <td>{u.email}</td>
                        <td>
                          <span className="badge badge-blue">{u.role}</span>
                        </td>
                        <td>{(u.phones || []).join(', ') || '—'}</td>
                        <td>{u.vehicle_count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* 3. VEHICLES */}
        {activeNav === 'vehicles' && (
          <>
            <div className="card">
              <h3>Vehicle Registration Form</h3>
              <form onSubmit={handleCreateVehicle}>
                <div className="form-grid">
                  <div className="field">
                    <label>License Plate</label>
                    <input
                      placeholder="KA-01-EV-9999"
                      value={vehicleForm.license_plate}
                      onChange={(e) =>
                        setVehicleForm({ ...vehicleForm, license_plate: e.target.value })
                      }
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Make / Model</label>
                    <input
                      placeholder="Tata Curvv EV"
                      value={vehicleForm.make_model}
                      onChange={(e) => setVehicleForm({ ...vehicleForm, make_model: e.target.value })}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Battery Capacity (kWh)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={vehicleForm.battery_cap_kwh}
                      onChange={(e) =>
                        setVehicleForm({ ...vehicleForm, battery_cap_kwh: e.target.value })
                      }
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Connector Type</label>
                    <select
                      value={vehicleForm.connector_type}
                      onChange={(e) =>
                        setVehicleForm({ ...vehicleForm, connector_type: e.target.value })
                      }
                    >
                      <option value="CCS2">CCS2</option>
                      <option value="CHAdeMO">CHAdeMO</option>
                      <option value="Type 2">Type 2</option>
                      <option value="GB/T">GB/T</option>
                      <option value="NACS">NACS</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Owner (User_ID)</label>
                    <select
                      value={vehicleForm.user_id}
                      onChange={(e) => setVehicleForm({ ...vehicleForm, user_id: e.target.value })}
                    >
                      {users.map((u) => (
                        <option key={u.user_id} value={u.user_id}>
                          #{u.user_id} — {u.fname} {u.lname}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <button type="submit" className="btn btn-primary">
                  Register Vehicle
                </button>
              </form>
            </div>

            <div className="card">
              <h3>Registered Vehicles</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Vehicle_ID</th>
                      <th>License Plate</th>
                      <th>Make / Model</th>
                      <th>Battery (kWh)</th>
                      <th>Connector</th>
                      <th>Owner</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vehicles.map((v) => (
                      <tr key={v.vehicle_id}>
                        <td>#{v.vehicle_id}</td>
                        <td>
                          <strong>{v.license_plate}</strong>
                        </td>
                        <td>{v.make_model}</td>
                        <td>{v.battery_cap_kwh}</td>
                        <td>
                          <span className="badge badge-slate">{v.connector_type}</span>
                        </td>
                        <td>{v.owner_name}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* 4. STATIONS */}
        {activeNav === 'stations' && (
          <>
            <div className="card">
              <h3>Add Charging Station (Operator Only)</h3>
              <form onSubmit={handleCreateStation}>
                <div className="form-grid">
                  <div className="field">
                    <label>Station Name</label>
                    <input
                      value={stationForm.station_name}
                      onChange={(e) =>
                        setStationForm({ ...stationForm, station_name: e.target.value })
                      }
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Location</label>
                    <input
                      value={stationForm.location}
                      onChange={(e) => setStationForm({ ...stationForm, location: e.target.value })}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Initial Forecast Load (kW)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={stationForm.forecast_load_kw}
                      onChange={(e) =>
                        setStationForm({ ...stationForm, forecast_load_kw: e.target.value })
                      }
                    />
                  </div>
                </div>
                <button type="submit" className="btn btn-primary">
                  Add Station
                </button>
              </form>
            </div>

            <div className="card">
              <h3>Charging Stations (station_utilization View)</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Station_ID</th>
                      <th>Station Name</th>
                      <th>Location</th>
                      <th>Total Chargers (Derived)</th>
                      <th>Available</th>
                      <th>Forecast Load (kW)</th>
                      <th>Total Energy (kWh)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stations.map((s) => (
                      <tr key={s.station_id}>
                        <td>#{s.station_id}</td>
                        <td>
                          <strong>{s.station_name}</strong>
                        </td>
                        <td>{s.location}</td>
                        <td>{s.total_chargers}</td>
                        <td>{s.available_chargers}</td>
                        <td>{Number(s.forecast_load_kw).toFixed(2)} kW</td>
                        <td>{Number(s.total_energy_kwh).toFixed(1)} kWh</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* 5. CHARGERS */}
        {activeNav === 'chargers' && (
          <>
            <div className="card">
              <h3>Add Charger to Station (Operator Only)</h3>
              <form onSubmit={handleCreateCharger}>
                <div className="form-grid">
                  <div className="field">
                    <label>Hardware Model</label>
                    <input
                      value={chargerForm.hardware_model}
                      onChange={(e) =>
                        setChargerForm({ ...chargerForm, hardware_model: e.target.value })
                      }
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Max Power (kW)</label>
                    <input
                      type="number"
                      step="1"
                      value={chargerForm.max_power_kw}
                      onChange={(e) =>
                        setChargerForm({ ...chargerForm, max_power_kw: e.target.value })
                      }
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Station</label>
                    <select
                      value={chargerForm.station_id}
                      onChange={(e) =>
                        setChargerForm({ ...chargerForm, station_id: e.target.value })
                      }
                    >
                      {stations.map((s) => (
                        <option key={s.station_id} value={s.station_id}>
                          #{s.station_id} — {s.station_name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <button type="submit" className="btn btn-primary">
                  Add Charger
                </button>
              </form>
            </div>

            <div className="card">
              <h3>Chargers &amp; Predictive Health</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Charger_ID</th>
                      <th>Hardware Model</th>
                      <th>Station</th>
                      <th>Max Power</th>
                      <th>Status</th>
                      <th>Failure Risk</th>
                      <th>Anomalies</th>
                    </tr>
                  </thead>
                  <tbody>
                    {chargers.map((c) => (
                      <tr key={c.charger_id}>
                        <td>#{c.charger_id}</td>
                        <td>{c.hardware_model}</td>
                        <td>{c.station_name}</td>
                        <td>{c.max_power_kw} kW</td>
                        <td>
                          <span className={statusBadge(c.status)}>{c.status}</span>
                        </td>
                        <td>{(Number(c.failure_prob_score) * 100).toFixed(1)}%</td>
                        <td>{c.anomaly_count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* 6. RESERVATIONS */}
        {activeNav === 'reservations' && (
          <>
            <div className="card">
              <h3>Reservation Form (DB-Level Double-Booking Protection)</h3>
              <form onSubmit={handleCreateReservation}>
                <div className="form-grid">
                  <div className="field">
                    <label>User</label>
                    <select
                      value={resForm.user_id}
                      onChange={(e) => setResForm({ ...resForm, user_id: e.target.value })}
                    >
                      {users.map((u) => (
                        <option key={u.user_id} value={u.user_id}>
                          #{u.user_id} — {u.fname} {u.lname}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Charger</label>
                    <select
                      value={resForm.charger_id}
                      onChange={(e) => setResForm({ ...resForm, charger_id: e.target.value })}
                    >
                      {chargers.map((c) => (
                        <option key={c.charger_id} value={c.charger_id}>
                          #{c.charger_id} — {c.hardware_model} ({c.station_name}) [{c.status}]
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Start Time</label>
                    <input
                      type="datetime-local"
                      value={resForm.start_time}
                      onChange={(e) => setResForm({ ...resForm, start_time: e.target.value })}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>End Time</label>
                    <input
                      type="datetime-local"
                      value={resForm.end_time}
                      onChange={(e) => setResForm({ ...resForm, end_time: e.target.value })}
                      required
                    />
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleCheckAvailability}
                  >
                    Check Availability
                  </button>
                  <button type="submit" className="btn btn-primary">
                    Confirm Reservation
                  </button>
                </div>
              </form>
              {availResult && (
                <div
                  className={`alert ${availResult.available ? 'alert-success' : 'alert-error'}`}
                  style={{ marginTop: 14, marginBottom: 0 }}
                >
                  {availResult.reason}
                </div>
              )}
            </div>

            <div className="card">
              <h3>All Reservations</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>ID</th>
                      <th>User</th>
                      <th>Charger</th>
                      <th>Station</th>
                      <th>Start Time</th>
                      <th>End Time</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reservations.map((r) => (
                      <tr key={r.reservation_id}>
                        <td>#{r.reservation_id}</td>
                        <td>{r.user_name}</td>
                        <td>
                          #{r.charger_id} {r.hardware_model}
                        </td>
                        <td>{r.station_name}</td>
                        <td>{new Date(r.start_time).toLocaleString()}</td>
                        <td>{new Date(r.end_time).toLocaleString()}</td>
                        <td>
                          <span className={statusBadge(r.status)}>{r.status}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* 7. CHARGING SESSIONS */}
        {activeNav === 'sessions' && (
          <>
            <div className="grid-2">
              <div className="card">
                <h3>Start Charging Session (sp_start_charging_session)</h3>
                <form onSubmit={handleStartSession}>
                  <div className="field">
                    <label>Vehicle</label>
                    <select
                      value={sessionForm.vehicle_id}
                      onChange={(e) =>
                        setSessionForm({ ...sessionForm, vehicle_id: e.target.value })
                      }
                    >
                      {vehicles.map((v) => (
                        <option key={v.vehicle_id} value={v.vehicle_id}>
                          #{v.vehicle_id} — {v.license_plate} ({v.make_model})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Charger</label>
                    <select
                      value={sessionForm.charger_id}
                      onChange={(e) =>
                        setSessionForm({ ...sessionForm, charger_id: e.target.value })
                      }
                    >
                      {chargers.map((c) => (
                        <option key={c.charger_id} value={c.charger_id}>
                          #{c.charger_id} — {c.hardware_model} [{c.status}]
                        </option>
                      ))}
                    </select>
                  </div>
                  <button type="submit" className="btn btn-primary">
                    Start Session
                  </button>
                </form>
              </div>

              <div className="card">
                <h3>Close Session &amp; Bill (sp_close_session_and_bill)</h3>
                <form onSubmit={handleCloseSession}>
                  <div className="field">
                    <label>Active Session ID</label>
                    <input
                      type="number"
                      placeholder="Session ID"
                      value={closeForm.session_id}
                      onChange={(e) => setCloseForm({ ...closeForm, session_id: e.target.value })}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Units Consumed (kWh)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={closeForm.units_consumed_kwh}
                      onChange={(e) =>
                        setCloseForm({ ...closeForm, units_consumed_kwh: e.target.value })
                      }
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Payment Method</label>
                    <select
                      value={closeForm.payment_method}
                      onChange={(e) =>
                        setCloseForm({ ...closeForm, payment_method: e.target.value })
                      }
                    >
                      <option value="UPI">UPI</option>
                      <option value="Credit Card">Credit Card</option>
                      <option value="Debit Card">Debit Card</option>
                      <option value="Wallet">Wallet</option>
                      <option value="RFID">RFID</option>
                    </select>
                  </div>
                  <button type="submit" className="btn btn-primary">
                    Close &amp; Generate Payment
                  </button>
                </form>
              </div>
            </div>

            <div className="card">
              <h3>Charging Sessions</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Session_ID</th>
                      <th>Vehicle</th>
                      <th>Station / Charger</th>
                      <th>Start</th>
                      <th>Duration</th>
                      <th>Energy (kWh)</th>
                      <th>Payment</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sessions.slice(0, 20).map((s) => (
                      <tr key={s.session_id}>
                        <td>#{s.session_id}</td>
                        <td>{s.license_plate}</td>
                        <td>
                          {s.station_name} (#{s.charger_id})
                        </td>
                        <td>{new Date(s.start_time).toLocaleString()}</td>
                        <td>{s.duration_minutes ? `${s.duration_minutes} min` : 'Active'}</td>
                        <td>{Number(s.units_consumed_kwh).toFixed(2)}</td>
                        <td>
                          {s.paid_amount ? `₹${s.paid_amount}` : <span className="badge badge-blue">In Progress</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* 8. PAYMENTS */}
        {activeNav === 'payments' && (
          <>
            <div className="card">
              <h3>Simulated Payment Form</h3>
              <form onSubmit={handleCreatePayment}>
                <div className="form-grid">
                  <div className="field">
                    <label>Session ID</label>
                    <input
                      type="number"
                      value={paymentForm.session_id}
                      onChange={(e) =>
                        setPaymentForm({ ...paymentForm, session_id: e.target.value })
                      }
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Amount (INR)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={paymentForm.amount}
                      onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Payment Method</label>
                    <select
                      value={paymentForm.payment_method}
                      onChange={(e) =>
                        setPaymentForm({ ...paymentForm, payment_method: e.target.value })
                      }
                    >
                      <option value="UPI">UPI</option>
                      <option value="Credit Card">Credit Card</option>
                      <option value="Debit Card">Debit Card</option>
                      <option value="Wallet">Wallet</option>
                      <option value="RFID">RFID</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Payment Status</label>
                    <select
                      value={paymentForm.payment_status}
                      onChange={(e) =>
                        setPaymentForm({ ...paymentForm, payment_status: e.target.value })
                      }
                    >
                      <option value="Completed">Completed</option>
                      <option value="Pending">Pending</option>
                      <option value="Failed">Failed</option>
                      <option value="Refunded">Refunded</option>
                    </select>
                  </div>
                </div>
                <button type="submit" className="btn btn-primary">
                  Record Simulated Payment
                </button>
              </form>
            </div>

            <div className="card">
              <h3>Payment Transactions (1:1 with CHARGING_SESSION)</h3>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Payment_ID</th>
                      <th>Session_ID</th>
                      <th>Vehicle</th>
                      <th>Station</th>
                      <th>Amount</th>
                      <th>Method</th>
                      <th>Status</th>
                      <th>Timestamp</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payments.map((p) => (
                      <tr key={p.payment_id}>
                        <td>#{p.payment_id}</td>
                        <td>#{p.session_id}</td>
                        <td>{p.license_plate}</td>
                        <td>{p.station_name}</td>
                        <td>
                          <strong>₹{Number(p.amount).toFixed(2)}</strong>
                        </td>
                        <td>{p.payment_method}</td>
                        <td>
                          <span className={statusBadge(p.payment_status)}>{p.payment_status}</span>
                        </td>
                        <td>{new Date(p.tx_timestamp).toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* 9. TELEMETRY */}
        {activeNav === 'telemetry' && (
          <>
            <div className="card">
              <h3>Ingest Semi-Structured JSONB Telemetry</h3>
              <form onSubmit={handleIngestTelemetry}>
                <div className="form-grid">
                  <div className="field">
                    <label>Charger ID</label>
                    <select
                      value={telemetryForm.charger_id}
                      onChange={(e) =>
                        setTelemetryForm({ ...telemetryForm, charger_id: e.target.value })
                      }
                    >
                      {chargers.map((c) => (
                        <option key={c.charger_id} value={c.charger_id}>
                          #{c.charger_id} — {c.hardware_model}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Voltage (V)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={telemetryForm.voltage}
                      onChange={(e) =>
                        setTelemetryForm({ ...telemetryForm, voltage: e.target.value })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>Current (A)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={telemetryForm.current}
                      onChange={(e) =>
                        setTelemetryForm({ ...telemetryForm, current: e.target.value })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>Temperature (°C)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={telemetryForm.temp_c}
                      onChange={(e) =>
                        setTelemetryForm({ ...telemetryForm, temp_c: e.target.value })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>Fault Codes (comma-separated)</label>
                    <input
                      placeholder="ERR_OVERHEAT, VOLT_SAG"
                      value={telemetryForm.fault_codes}
                      onChange={(e) =>
                        setTelemetryForm({ ...telemetryForm, fault_codes: e.target.value })
                      }
                    />
                  </div>
                </div>
                <button type="submit" className="btn btn-primary">
                  Ingest JSONB Packet
                </button>
              </form>
            </div>

            <div className="card">
              <h3>Query JSONB Telemetry (GIN @&gt;, -&gt;&gt;, -&gt; + Relational Join)</h3>
              <div className="form-grid" style={{ marginBottom: 12 }}>
                <div className="field">
                  <label>Fault Code (@&gt; containment)</label>
                  <input
                    placeholder="ERR_OVERHEAT"
                    value={telemetryFilter.fault_code}
                    onChange={(e) =>
                      setTelemetryFilter({ ...telemetryFilter, fault_code: e.target.value })
                    }
                  />
                </div>
                <div className="field">
                  <label>Min Temp °C (-&gt;&gt; extract)</label>
                  <input
                    type="number"
                    placeholder="70"
                    value={telemetryFilter.min_temp}
                    onChange={(e) =>
                      setTelemetryFilter({ ...telemetryFilter, min_temp: e.target.value })
                    }
                  />
                </div>
                <div className="field" style={{ justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={handleFilterTelemetry}
                  >
                    Run Hybrid JSONB Query
                  </button>
                </div>
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Charger</th>
                      <th>Recorded At</th>
                      <th>Voltage / Temp</th>
                      <th>Anomaly</th>
                      <th>Sensor_Payload_JSONB</th>
                    </tr>
                  </thead>
                  <tbody>
                    {telemetry.map((t, idx) => (
                      <tr key={`${t.charger_id}-${t.recorded_at}-${idx}`}>
                        <td>
                          #{t.charger_id} {t.hardware_model}
                        </td>
                        <td>{new Date(t.recorded_at).toLocaleString()}</td>
                        <td>
                          {t.voltage}V / {t.temp_c}°C
                        </td>
                        <td>
                          <span className={t.is_anomaly_flag ? 'badge badge-red' : 'badge badge-green'}>
                            {t.is_anomaly_flag ? 'Anomaly' : 'Normal'}
                          </span>
                        </td>
                        <td>
                          <code className="json-snippet">
                            {JSON.stringify(t.sensor_payload_jsonb)}
                          </code>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}

        {/* 10. AI PREDICTIONS */}
        {activeNav === 'ai' && (
          <div className="grid-2">
            <div className="card">
              <h3>
                Station Demand Forecasting (Ridge)
                <button className="btn btn-primary btn-sm" onClick={handleRunForecast}>
                  Run Forecast &amp; Update DB
                </button>
              </h3>
              <p style={{ fontSize: '0.82rem', color: '#64748b', marginBottom: 14 }}>
                Trains on historical CHARGING_SESSION data with cyclic hour/day features and writes
                predictions back to STATION.Forecast_Load_kW.
              </p>
              {aiForecast ? (
                aiForecast.stations.map((s: any) => (
                  <div className="bar-row" key={s.station_id}>
                    <div className="bar-label">{s.station_name}</div>
                    <div className="bar-track">
                      <div
                        className="bar-fill"
                        style={{ width: `${Math.min(100, (s.forecast_load_kw / 100) * 100)}%` }}
                      />
                    </div>
                    <div className="bar-val">{s.forecast_load_kw} kW</div>
                  </div>
                ))
              ) : (
                <div className="alert alert-info">
                  Click "Run Forecast &amp; Update DB" to execute live Ridge demand forecasting.
                </div>
              )}
            </div>

            <div className="card">
              <h3>
                Predictive Maintenance (Isolation Forest)
                <button className="btn btn-primary btn-sm" onClick={handleRunMaintenance}>
                  Run Anomaly Scan
                </button>
              </h3>
              <p style={{ fontSize: '0.82rem', color: '#64748b', marginBottom: 14 }}>
                Analyzes JSONB telemetry (voltage, current, temp_c, fault_codes) and updates
                CHARGER.Failure_Prob_Score (heuristic academic risk index).
              </p>
              {aiMaintenance ? (
                <>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Charger</th>
                          <th>Risk Score</th>
                          <th>Health</th>
                          <th>Anomalies</th>
                        </tr>
                      </thead>
                      <tbody>
                        {aiMaintenance.chargers.map((c: any) => (
                          <tr key={c.charger_id}>
                            <td>
                              #{c.charger_id} {c.hardware_model}
                            </td>
                            <td>{(c.failure_prob_score * 100).toFixed(1)}%</td>
                            <td>
                              <span className={statusBadge(c.health_status)}>{c.health_status}</span>
                            </td>
                            <td>
                              {c.anomalies_detected}/{c.telemetry_points}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <div className="alert alert-info">
                  Click "Run Anomaly Scan" to execute Isolation Forest on JSONB telemetry.
                </div>
              )}
            </div>
          </div>
        )}

        {/* 11. REPORTS */}
        {activeNav === 'reports' && reportViews && (
          <div className="card">
            <h3>SQL View: daily_revenue</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Revenue Date</th>
                    <th>Transactions</th>
                    <th>Total Units (kWh)</th>
                    <th>Total Revenue (INR)</th>
                  </tr>
                </thead>
                <tbody>
                  {reportViews.daily_revenue.map((r: any) => (
                    <tr key={r.revenue_date}>
                      <td>{r.revenue_date}</td>
                      <td>{r.transaction_count}</td>
                      <td>{Number(r.total_units_kwh).toFixed(2)}</td>
                      <td>
                        <strong>₹{Number(r.total_revenue).toFixed(2)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* 12. SETTINGS */}
        {activeNav === 'settings' && (
          <div className="card">
            <h3>Security &amp; Role-Based Access Control (RBAC)</h3>
            <p style={{ marginBottom: 12 }}>
              Signed in as <strong>{user.email}</strong> with role{' '}
              <span className="badge badge-blue">{user.role}</span>.
            </p>
            <ul style={{ paddingLeft: 20, fontSize: '0.88rem', lineHeight: 1.8 }}>
              <li>
                <strong>Authentication:</strong> JWT Bearer tokens signed with HS256; passwords
                hashed with <code>bcrypt</code> in supporting table <code>AUTH_ACCOUNT</code>.
              </li>
              <li>
                <strong>OPERATOR Role:</strong> Full CRUD on Users, Stations, Chargers, plus all EV
                User capabilities.
              </li>
              <li>
                <strong>EV_USER Role:</strong> Can view network status, register vehicles, create
                reservations, start/close sessions, ingest telemetry, and view reports; blocked
                (HTTP 403) from creating/deleting Users, Stations, or Chargers.
              </li>
              <li>
                <strong>SQL Injection Protection:</strong> 100% parameterized queries via{' '}
                <code>psycopg</code>.
              </li>
            </ul>
          </div>
        )}
      </main>
    </div>
  );
}
