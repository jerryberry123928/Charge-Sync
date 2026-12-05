// One function per backend endpoint. Every screen talks to the API through here,
// which is also the source for documentation/API_MAPPING.md.
import { http } from './api';
import type {
  AdminAnalyticsResponse,
  AIHistoryResponse,
  AssistantResponse,
  AuthResponse,
  AuthUser,
  AvailabilityResult,
  Charger,
  ChargerStatus,
  ChargingSession,
  CloseSessionResult,
  ConnectorType,
  DashboardSummary,
  ForecastResult,
  LiveFlowResponse,
  MaintenanceResult,
  MapStation,
  Payment,
  PaymentMethod,
  PaymentStatus,
  PublicOverview,
  RecommendationResponse,
  ReportViews,
  Reservation,
  Station,
  TelemetryRecord,
  User,
  Vehicle,
} from './types';

const qs = (params: Record<string, string | number | boolean | undefined | null>) => {
  const s = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') s.set(k, String(v));
  });
  const str = s.toString();
  return str ? `?${str}` : '';
};

export const api = {
  health: () => http.get<{ status: string }>('/api/health'),
  publicOverview: () => http.get<PublicOverview>('/api/public/overview'),

  auth: {
    login: (email: string, password: string) => http.post<AuthResponse>('/api/auth/login', { email, password }),
    register: (body: { fname: string; lname: string; email: string; phone_no: string; password: string; role?: 'EV_USER' }) =>
      http.post<AuthResponse>('/api/auth/register', body),
    me: () => http.get<AuthUser & { name: string }>('/api/auth/me'),
  },

  dashboard: () => http.get<DashboardSummary>('/api/dashboard/summary'),

  users: {
    list: () => http.get<User[]>('/api/users'),
    create: (body: { fname: string; lname: string; email: string; phone_numbers: string[] }) =>
      http.post<User>('/api/users', body),
    update: (id: number, body: { fname: string; lname: string; email: string }) => http.put<User>(`/api/users/${id}`, body),
    remove: (id: number) => http.del(`/api/users/${id}`),
    addPhone: (id: number, phone_no: string) => http.post(`/api/users/${id}/phones`, { phone_no }),
    removePhone: (id: number, phone: string) => http.del(`/api/users/${id}/phones/${encodeURIComponent(phone)}`),
  },

  vehicles: {
    list: () => http.get<Vehicle[]>('/api/vehicles'),
    create: (body: { license_plate: string; make_model: string; battery_cap_kwh: number; connector_type: ConnectorType; user_id: number }) =>
      http.post<Vehicle>('/api/vehicles', body),
    remove: (id: number) => http.del(`/api/vehicles/${id}`),
  },

  stations: {
    list: () => http.get<Station[]>('/api/stations'),
    create: (body: { station_name: string; location: string; forecast_load_kw: number }) => http.post<Station>('/api/stations', body),
  },

  chargers: {
    list: () => http.get<Charger[]>('/api/chargers'),
    create: (body: { hardware_model: string; max_power_kw: number; status: ChargerStatus; station_id: number }) =>
      http.post<Charger>('/api/chargers', body),
    setStatus: (id: number, status: ChargerStatus, failure_prob_score?: number) =>
      http.patch<Charger>(`/api/chargers/${id}/status`, { status, failure_prob_score }),
  },

  reservations: {
    list: () => http.get<Reservation[]>('/api/reservations'),
    check: (charger_id: number, start_time: string, end_time: string) =>
      http.get<AvailabilityResult>(`/api/reservations/check${qs({ charger_id, start_time, end_time })}`),
    create: (body: { user_id: number; charger_id: number; start_time: string; end_time: string }) =>
      http.post<Reservation>('/api/reservations', body),
    cancel: (id: number) => http.patch<Reservation>(`/api/reservations/${id}/cancel`),
  },

  sessions: {
    list: () => http.get<ChargingSession[]>('/api/sessions'),
    start: (vehicle_id: number, charger_id: number, is_simulated = true) =>
      http.post<ChargingSession>('/api/sessions/start', { vehicle_id, charger_id, is_simulated }),
    close: (
      id: number,
      body: { end_time?: string; units_consumed_kwh?: number; rate_per_kwh?: number; payment_method: PaymentMethod; payment_status: PaymentStatus }
    ) => http.post<CloseSessionResult>(`/api/sessions/${id}/close`, body),
  },

  payments: {
    list: () => http.get<Payment[]>('/api/payments'),
    create: (body: { session_id: number; amount: number; payment_method: PaymentMethod; payment_status: PaymentStatus }) =>
      http.post<Payment>('/api/payments', body),
  },

  telemetry: {
    list: (filters: { charger_id?: number; fault_code?: string; min_temp?: number; anomalies_only?: boolean } = {}) =>
      http.get<TelemetryRecord[]>(`/api/telemetry${qs(filters)}`),
    ingest: (body: { charger_id: number; session_id: number | null; sensor_payload_jsonb: Record<string, unknown> }) =>
      http.post<TelemetryRecord>('/api/telemetry', body),
  },

  ai: {
    forecast: (persist = true) => http.post<ForecastResult & { metrics?: { mae: number | null; rmse: number | null; r2_score: number | null; training_rows: number; cv_folds: number }; peak_station?: { station_name: string; forecast_load_kw: number; reason: string } | null }>(`/api/ai/forecast${qs({ persist })}`),
    maintenance: (persist = true) => http.post<MaintenanceResult & { anomaly_rate?: number }>(`/api/ai/predictive-maintenance${qs({ persist })}`),
    history: () => http.get<AIHistoryResponse>('/api/ai/history'),
  },

  map: () => http.get<MapStation[]>('/api/stations/map'),
  liveFlow: () => http.get<LiveFlowResponse>('/api/sessions/live-flow'),
  recommendations: (params: { connector_type?: string; user_lat?: number; user_lng?: number; max_price?: number; min_power_kw?: number } = {}) =>
    http.get<RecommendationResponse>(`/api/recommendations${qs(params)}`),
  assistantStatus: () => http.get<{ configured: boolean; provider: string | null; model: string | null }>('/api/assistant/status'),
  assistant: (question: string, history: { role: string; content: string }[] = []) =>
    http.post<AssistantResponse>('/api/assistant/query', { question, history }),
  adminAnalytics: () => http.get<AdminAnalyticsResponse>('/api/admin/analytics'),

  reports: () => http.get<ReportViews>('/api/reports/views'),
};
