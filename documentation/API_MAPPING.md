# ChargeSync — Frontend ↔ Backend API Mapping

Every network call in the redesigned frontend goes through one file: `frontend/src/lib/endpoints.ts` (the `api` object).
That file wraps the HTTP client in `frontend/src/lib/api.ts`, which:

- prefixes `VITE_API_URL` (default `http://127.0.0.1:8000`)
- sends `Authorization: Bearer <JWT>` from `localStorage['chargesync_token']` (same key as the original frontend)
- turns FastAPI `detail` errors (string or validation list) into readable messages shown in forms and toasts
- signs the user out automatically on any `401` for an authenticated request (expired or invalid token)

Legend: 🔓 public · 🔑 any signed-in user · 🛠 operator only (backend returns 403 to drivers)

## Authentication

| Frontend feature | Screen / component | Method & endpoint | `api.*` call | Notes |
|---|---|---|---|---|
| Sign in form, demo account buttons | `/login` → `pages/Auth.tsx` | 🔓 `POST /api/auth/login` | `api.auth.login` | Stores the JWT and the user in `AuthContext`. |
| Create account | `/register` → `pages/Auth.tsx` | 🔓 `POST /api/auth/register` | `api.auth.register` | Always registers as `EV_USER`. Phone is validated client-side with the backend's regex. |
| Restore session on reload | `context/AuthContext.tsx` | 🔑 `GET /api/auth/me` | `api.auth.me` | An invalid token is cleared silently. |
| Sign out | Header button (`AppShell`) | — | — | Clears the token client-side (JWTs are stateless) and returns to the landing page. |

## Public landing page (`/`)

| Feature | Endpoint | `api.*` call | Notes |
|---|---|---|---|
| Kiosk display "% chargers free", "Fast charging up to N kW", "N+ charging sessions completed", About figures, "Stations near you" cards | 🔓 `GET /api/public/overview` | `api.publicOverview` | **New endpoint, additive only** (see below). Returns aggregates and station availability, with no personal data. |

## Overview (`/app`)

| Feature | Role | Endpoint(s) | `api.*` call |
|---|---|---|---|
| KPI strip (chargers free, charging now, sessions completed, revenue) | Operator | 🔑 `GET /api/dashboard/summary` → `kpis`, `charger_availability` | `api.dashboard` |
| Revenue by day bar chart | Operator | same → `daily_revenue` (view `daily_revenue`) | `api.dashboard` |
| Charger status bar | Operator | same → `charger_availability` | `api.dashboard` |
| Needs attention list | Operator | same → `charger_health` (view `charger_health_summary`) | `api.dashboard` |
| Stations table | Operator | same → `station_utilization` (view) | `api.dashboard` |
| Active-session card / next-booking card / "ready" card | Driver | 🔑 `GET /api/sessions`, `GET /api/reservations`, `GET /api/chargers`, `GET /api/stations` | `api.sessions.list`, `api.reservations.list`, … |
| Your garage | Driver | 🔑 `GET /api/vehicles` | `api.vehicles.list` |
| Driver KPIs (sessions, energy, spent, upcoming) | Driver | 🔑 `GET /api/sessions`, `GET /api/payments`, `GET /api/reservations` | computed client-side |
| Stop and pay (from active card) | Both | 🔑 `POST /api/sessions/{id}/close` | `api.sessions.close` |
| Start charging (from booking card) | Both | 🔑 `POST /api/sessions/start` | `api.sessions.start` |
| Add vehicle | Both | 🔑 `POST /api/vehicles` | `api.vehicles.create` |

## Stations (`/app/stations`)

| Feature | Role | Endpoint | `api.*` call | Backend logic exercised |
|---|---|---|---|---|
| Station blocks with availability, sessions, energy, forecast load | Both | 🔑 `GET /api/stations` | `api.stations.list` | View `station_utilization` |
| Charger rows (power, status, risk, sensor alerts) | Both | 🔑 `GET /api/chargers` | `api.chargers.list` | View `charger_health_summary` |
| Search and "Show" filter (free / fast / offline-or-at-risk) | Both | — | — | Client-side filter of the two lists above |
| Add station | 🛠 | `POST /api/stations` | `api.stations.create` | Unique `Station_Name` → 409 shown in form |
| Add charger (header or per station) | 🛠 | `POST /api/chargers` | `api.chargers.create` | CHECK constraints on power/status |
| Change charger status (inline select) | 🛠 | `PATCH /api/chargers/{id}/status` | `api.chargers.setStatus` | Faulty or Maintenance disables Book and Charge now |
| Book | Both | see Bookings | | |
| Charge now | Both | 🔑 `POST /api/sessions/start` | `api.sessions.start` | `sp_start_charging_session` (rejects Faulty/Maintenance or an already-active session) |

## Bookings (`/app/bookings`) and the Book a charger dialog

| Feature | Role | Endpoint | `api.*` call | Backend logic exercised |
|---|---|---|---|---|
| Upcoming / Past / Cancelled / All tabs | Both | 🔑 `GET /api/reservations` | `api.reservations.list` | Drivers see only their own (`user_id` match) |
| Check availability | Both | 🔑 `GET /api/reservations/check?charger_id&start_time&end_time` | `api.reservations.check` | Overlap query with `tstzrange &&` |
| Book slot | Both | 🔑 `POST /api/reservations` | `api.reservations.create` | GiST exclusion constraint + `trg_prevent_conflicting_reservation` → 409 "Double-booking conflict…" shown in the dialog |
| "Book for" (choose driver) | 🛠 | 🔑 `GET /api/users` | `api.users.list` | Drivers always book for themselves |
| Cancel booking (with confirm) | Both | 🔑 `PATCH /api/reservations/{id}/cancel` | `api.reservations.cancel` | Frees the slot |
| Start charging (shown 30 min before the slot) | Both | 🔑 `POST /api/sessions/start` | `api.sessions.start` | |

Client-side validation mirrors the backend: end time must be after start time (the button stays disabled until it is).

## Charging (`/app/charging`)

| Feature | Role | Endpoint | `api.*` call | Backend logic exercised |
|---|---|---|---|---|
| Live session cards with elapsed timer | Both | 🔑 `GET /api/sessions` (`end_time IS NULL`) | `api.sessions.list` | |
| Start charging dialog | Both | 🔑 `POST /api/sessions/start` | `api.sessions.start` | `sp_start_charging_session` + `trg_sync_charger_status_on_session` |
| Stop and pay dialog (kWh, rate, method, live amount due) | Both | 🔑 `POST /api/sessions/{id}/close` | `api.sessions.close` | `sp_close_session_and_bill`: closes the session, frees the charger, creates the PAYMENT row atomically. Default rate ₹18/kWh matches the backend default. |
| Sessions tab | Both | 🔑 `GET /api/sessions` | `api.sessions.list` | |
| Payments tab | Both | 🔑 `GET /api/payments` | `api.payments.list` | Drivers see payments for their sessions only |
| Record payment (unpaid sessions only) | 🛠 in UI | 🔑 `POST /api/payments` | `api.payments.create` | `UNIQUE(Session_ID)` → 409 if already paid |

## Fleet / Garage (`/app/fleet`)

| Feature | Role | Endpoint | `api.*` call |
|---|---|---|---|
| Vehicles table / garage | Both | 🔑 `GET /api/vehicles` | `api.vehicles.list` |
| Add vehicle (operator picks the owner) | Both | 🔑 `POST /api/vehicles` | `api.vehicles.create` |
| Remove vehicle | 🛠 | `DELETE /api/vehicles/{id}` | `api.vehicles.remove` |
| People tab | 🛠 in UI | 🔑 `GET /api/users` | `api.users.list` |
| Add user | 🛠 | `POST /api/users` | `api.users.create` |
| Edit user | 🛠 | `PUT /api/users/{id}` | `api.users.update` |
| Remove user (cannot remove yourself) | 🛠 | `DELETE /api/users/{id}` | `api.users.remove` |
| Add phone number | Own record, or 🛠 for anyone | 🔑 `POST /api/users/{id}/phones` | `api.users.addPhone` |
| Remove phone number | Own record, or 🛠 for anyone | 🔑 `DELETE /api/users/{id}/phones/{phone}` | `api.users.removePhone` |

## Telemetry (`/app/telemetry`, operator screen)

| Feature | Endpoint | `api.*` call | Backend logic exercised |
|---|---|---|---|
| Readings table with raw JSON payload | 🔑 `GET /api/telemetry` | `api.telemetry.list` | JSONB `->>` extraction, join to charger/station/session |
| Filters: charger, fault code, min temperature, flagged only | 🔑 `GET /api/telemetry?charger_id&fault_code&min_temp&anomalies_only` | `api.telemetry.list(filters)` | `fault_code` uses the GIN-indexed `@>` containment operator |
| Send a test reading | 🔑 `POST /api/telemetry` | `api.telemetry.ingest` | `trg_flag_critical_telemetry` flags ≥ 75 °C or any fault code; the toast says so |

## Insights (`/app/insights`, operator screen)

| Feature | Endpoint | `api.*` call | Backend logic exercised |
|---|---|---|---|
| Run forecast → line chart + per-station load | 🔑 `POST /api/ai/forecast?persist=true` | `api.ai.forecast` | Ridge regression; writes `STATION.Forecast_Load_kW` |
| Run health check → risk table | 🔑 `POST /api/ai/predictive-maintenance?persist=true` | `api.ai.maintenance` | Isolation Forest; writes `CHARGER.Failure_Prob_Score` and `Is_Anomaly_Flag` |
| Reports tabs: station utilisation, daily revenue, charger health | 🔑 `GET /api/reports/views` | `api.reports` | The three SQL views |

## Endpoint coverage

The backend had 33 routes before the redesign. All 33 are wired into `endpoints.ts`, and 32 of them back a screen. `GET /api/health` is exposed as `api.health()` for tooling only. The one backend addition is:

### `GET /api/public/overview` (new, public)

Added because every original endpoint requires a JWT, and the reference design's landing page shows live network figures before sign-in.
It is read-only and returns only aggregate counts and station names, addresses and availability. There are no users, emails, vehicles or payments in it.
`tests/test_chargesync.py::test_public_overview_is_open_and_has_no_personal_data` checks both properties.

```json
{
  "stats": { "total_stations": 4, "total_chargers": 10, "available_chargers": 9,
             "max_power_kw": 180.0, "completed_sessions": 25, "total_energy_kwh": 1027.1 },
  "stations": [ { "station_id": 1, "station_name": "RVCE Mysore Road Hub", "location": "…",
                  "total_chargers": 3, "available_chargers": 3, "occupied_chargers": 0,
                  "unavailable_chargers": 0, "max_power_kw": 120.0 } ]
}
```

## Role-based UI rules

| Rule | Where it's enforced |
|---|---|
| Operator-only screens (Telemetry, Insights) are hidden from the driver nav, and the routes redirect drivers to `/app` | `AppShell` (`APP_NAV.operatorOnly`), `RequireOperator` guard |
| Operator-only actions (add station/charger, change status, manage users, delete vehicles, record payments) are not rendered for drivers | Each page checks `useCurrentUser().isOperator` |
| Drivers only see their own vehicles, bookings, sessions and payments | `lib/scope.ts` (the list endpoints return network-wide data to any signed-in user) |
| The backend remains the source of truth: any 401/403 it returns is shown to the user, and a 401 also signs them out | `lib/api.ts` |
