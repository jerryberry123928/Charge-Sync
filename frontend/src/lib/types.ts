// Shapes returned by the ChargeSync FastAPI backend (backend/app/main.py).
// Field names mirror PostgreSQL column names, lower-cased by psycopg.

export type Role = 'EV_USER' | 'OPERATOR';

export type ChargerStatus = 'Available' | 'Occupied' | 'Reserved' | 'Faulty' | 'Maintenance';
export type ReservationStatus = 'Pending' | 'Confirmed' | 'Active' | 'Completed' | 'Cancelled';
export type PaymentMethod = 'UPI' | 'Credit Card' | 'Debit Card' | 'Wallet' | 'RFID';
export type PaymentStatus = 'Pending' | 'Completed' | 'Failed' | 'Refunded';
export type ConnectorType = 'CCS2' | 'CHAdeMO' | 'Type 2' | 'GB/T' | 'NACS';

export const CHARGER_STATUSES: ChargerStatus[] = ['Available', 'Occupied', 'Reserved', 'Faulty', 'Maintenance'];
export const PAYMENT_METHODS: PaymentMethod[] = ['UPI', 'Credit Card', 'Debit Card', 'Wallet', 'RFID'];
export const PAYMENT_STATUSES: PaymentStatus[] = ['Pending', 'Completed', 'Failed', 'Refunded'];
export const CONNECTOR_TYPES: ConnectorType[] = ['CCS2', 'CHAdeMO', 'Type 2', 'GB/T', 'NACS'];

export interface AuthUser {
  user_id: number;
  email: string;
  role: Role;
  fname?: string;
  lname?: string;
  name?: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: AuthUser;
}

export interface Station {
  station_id: number;
  station_name: string;
  location: string;
  forecast_load_kw: number;
  total_chargers: number;
  available_chargers: number;
  occupied_chargers: number;
  unavailable_chargers: number;
  total_sessions: number;
  total_energy_kwh: number;
  avg_failure_risk: number;
}

export interface Charger {
  charger_id: number;
  hardware_model: string;
  max_power_kw: number;
  status: ChargerStatus;
  failure_prob_score: number;
  station_id: number;
  station_name: string;
  telemetry_points: number;
  anomaly_count: number;
  last_telemetry_at: string | null;
}

export interface User {
  user_id: number;
  fname: string;
  lname: string;
  email: string;
  role: Role;
  phones: string[];
  vehicle_count: number;
}

export interface Vehicle {
  vehicle_id: number;
  license_plate: string;
  make_model: string;
  battery_cap_kwh: number;
  connector_type: ConnectorType;
  user_id: number;
  owner_name: string;
  owner_email: string;
}

export interface Reservation {
  reservation_id: number;
  user_id: number;
  charger_id: number;
  start_time: string;
  end_time: string;
  status: ReservationStatus;
  user_name: string;
  hardware_model: string;
  station_name: string;
}

export interface AvailabilityResult {
  available: boolean;
  reason: string;
  conflicts?: { reservation_id: number; start_time: string; end_time: string }[];
}

export interface ChargingSession {
  session_id: number;
  start_time: string;
  end_time: string | null;
  units_consumed_kwh: number;
  vehicle_id: number;
  charger_id: number;
  license_plate: string;
  make_model: string;
  hardware_model: string;
  station_name: string;
  payment_id: number | null;
  paid_amount: number | null;
  payment_status: PaymentStatus | null;
  duration_minutes: number | null;
}

export interface CloseSessionResult {
  session_id: number;
  payment_id: number;
  billed_amount: number;
  units_kwh?: number;
  applied_tariff?: number;
  duration_minutes?: number;
}

export interface Payment {
  payment_id: number;
  amount: number;
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  tx_timestamp: string;
  session_id: number;
  units_consumed_kwh: number;
  license_plate: string;
  station_name: string;
}

export interface TelemetryRecord {
  charger_id: number;
  recorded_at: string;
  session_id: number | null;
  sensor_payload_jsonb: Record<string, unknown>;
  is_anomaly_flag: boolean;
  voltage: number | null;
  current_amp: number | null;
  temp_c: number | null;
  fault_codes: string[] | null;
  hardware_model: string;
  station_name: string;
  session_units_kwh: number | null;
}

export interface DailyRevenue {
  revenue_date: string;
  transaction_count: number;
  total_revenue: number;
  total_units_kwh: number;
}

export interface DashboardSummary {
  kpis: {
    total_users: number;
    total_vehicles: number;
    total_stations: number;
    total_chargers: number;
    active_sessions: number;
    completed_sessions: number;
    total_revenue: number;
  };
  charger_availability: { status: ChargerStatus; count: number }[];
  station_utilization: Station[];
  daily_revenue: DailyRevenue[];
  charger_health: Charger[];
}

export interface ReportViews {
  station_utilization: Station[];
  daily_revenue: DailyRevenue[];
  charger_health_summary: Charger[];
}

export interface ForecastResult {
  model: string;
  generated_at: string;
  persisted: boolean;
  stations: {
    station_id: number;
    station_name: string;
    location: string;
    historical_sessions: number;
    actual_avg_kwh: number;
    forecast_load_kw: number;
    hourly_forecast: { timestamp: string; hour_label: string; predicted_kw: number }[];
  }[];
}

export interface MaintenanceResult {
  model: string;
  generated_at: string;
  persisted: boolean;
  disclaimer?: string;
  chargers: {
    charger_id: number;
    hardware_model: string;
    station_name: string;
    status: ChargerStatus;
    telemetry_points: number;
    anomalies_detected: number;
    failure_prob_score: number;
    health_status: 'Healthy' | 'Warning' | 'Critical';
    max_temp_c: number;
    min_voltage: number;
  }[];
}

export interface PublicOverview {
  stats: {
    total_stations: number;
    total_chargers: number;
    available_chargers: number;
    max_power_kw: number;
    completed_sessions: number;
    total_energy_kwh: number;
  };
  stations: {
    station_id: number;
    station_name: string;
    location: string;
    total_chargers: number;
    available_chargers: number;
    occupied_chargers: number;
    unavailable_chargers: number;
    max_power_kw: number;
  }[];
}

export interface MapStation extends Station {
  latitude: number;
  longitude: number;
  price_per_kwh: number;
  max_power_kw: number;
  utilization_pct: number;
  connector_types: ConnectorType[];
  chargers: {
    charger_id: number;
    station_id: number;
    hardware_model: string;
    max_power_kw: number;
    status: ChargerStatus;
    connector_type: ConnectorType;
    failure_prob_score: number;
  }[];
}

export interface LiveFlowSession {
  session_id: number;
  start_time: string;
  units_consumed_kwh: number;
  vehicle_id: number;
  charger_id: number;
  license_plate: string;
  make_model: string;
  battery_cap_kwh: number;
  connector_type: ConnectorType;
  hardware_model: string;
  max_power_kw: number;
  charger_status: ChargerStatus;
  failure_prob_score: number;
  station_id: number;
  station_name: string;
  price_per_kwh: number;
  last_telemetry_at: string | null;
  voltage: number | null;
  current_amp: number | null;
  temp_c: number | null;
  telemetry_anomaly: boolean | null;
  fault_codes: string[] | null;
  elapsed_minutes: number;
  live_power_kw: number;
  power_source: 'simulated_meter' | 'hardware_telemetry' | 'awaiting_telemetry';
  is_simulated?: boolean;
  estimated_energy_kwh: number;
  estimated_cost_inr: number;
  progress_pct: number;
}

export interface LiveFlowResponse {
  active_count: number;
  sessions: LiveFlowSession[];
}

export interface RecommendationItem {
  station_id: number;
  station_name: string;
  location: string;
  latitude: number;
  longitude: number;
  score: number;
  distance_km: number;
  price_per_kwh: number;
  max_power_kw: number;
  forecast_load_kw: number;
  estimated_wait_min: number;
  compatible_chargers: number;
  available_compatible_chargers: number;
  best_charger_id: number;
  connector_types: ConnectorType[];
  reasons: string[];
  score_breakdown: {
    availability: number;
    speed: number;
    distance: number;
    price: number;
    low_demand: number;
  };
}

export interface RecommendationResponse {
  algorithm: string;
  weights: Record<string, number>;
  recommendations: RecommendationItem[];
}

export interface AssistantResponse {
  question: string;
  intent: string;
  data_type: 'FACT' | 'PREDICTION' | 'MIXED';
  answer: string;
  highlights: { label: string; value: string; meta: string }[];
  sources: string[];
}

export interface AIModelRun {
  run_id: number;
  task_type: 'DEMAND_FORECAST' | 'PREDICTIVE_MAINTENANCE';
  model_name: string;
  model_version: string;
  training_rows: number;
  mae: number | null;
  rmse: number | null;
  r2_score: number | null;
  anomaly_rate: number | null;
  notes: string | null;
  executed_at: string;
}

export interface AIMaintenanceAssessment {
  assessment_id: number;
  run_id: number;
  charger_id: number;
  hardware_model: string;
  station_name: string;
  health_score: number;
  anomaly_risk_index: number;
  health_status: 'Healthy' | 'Warning' | 'Critical';
  anomalies_detected: number;
  telemetry_points: number;
  explanation: string;
  recommended_action: string;
  assessed_at: string;
}

export interface AIHistoryResponse {
  runs: AIModelRun[];
  latest_assessments: AIMaintenanceAssessment[];
}

export interface AdminAnalyticsResponse {
  overview: {
    total_stations: number;
    total_chargers: number;
    available_chargers: number;
    active_sessions: number;
    completed_sessions: number;
    total_energy_kwh: number;
    total_revenue: number;
    avg_revenue_per_session: number;
    total_anomalies: number;
    network_utilization_pct: number;
  };
  monthly_revenue: { month_label: string; transaction_count: number; total_revenue: number }[];
  revenue_by_station: {
    station_id: number;
    station_name: string;
    session_count: number;
    total_revenue: number;
    total_energy_kwh: number;
  }[];
  session_trends: { day: string; session_count: number; energy_kwh: number }[];
  reservation_breakdown: { status: string; count: number }[];
  health_distribution: { band: string; count: number }[];
}
