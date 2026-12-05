// The API returns network-wide lists to every signed-in user. Drivers only see their own
// records in the UI; these helpers apply that scoping in one place.
import type { AuthUser, ChargingSession, Payment, Reservation, Vehicle } from './types';

export const isOperator = (u: AuthUser) => u.role === 'OPERATOR';

export const scopeVehicles = (u: AuthUser, list: Vehicle[] = []) => (isOperator(u) ? list : list.filter((v) => v.user_id === u.user_id));

export const scopeReservations = (u: AuthUser, list: Reservation[] = []) =>
  isOperator(u) ? list : list.filter((r) => r.user_id === u.user_id);

export function scopeSessions(u: AuthUser, list: ChargingSession[] = [], vehicles: Vehicle[] = []) {
  if (isOperator(u)) return list;
  const mine = new Set(scopeVehicles(u, vehicles).map((v) => v.vehicle_id));
  return list.filter((s) => mine.has(s.vehicle_id));
}

export function scopePayments(u: AuthUser, list: Payment[] = [], sessions: ChargingSession[] = []) {
  if (isOperator(u)) return list;
  const mine = new Set(sessions.map((s) => s.session_id));
  return list.filter((p) => mine.has(p.session_id));
}

/** Reservations that still hold a slot (matches the DB exclusion constraint's WHERE clause). */
export const isLiveReservation = (r: Reservation) => ['Pending', 'Confirmed', 'Active'].includes(r.status);
