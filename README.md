# ChargeSync: Hybrid Database System for EV Charging Networks with AI-Based Predictive Maintenance

**RV College of Engineering®, Bengaluru – 59**
Department of Computer Science and Engineering (Artificial Intelligence and Machine Learning)
**Course:** Database Management Systems (CD252IA)

### Team Members
| USN | Name |
| --- | --- |
| `1RV24CI043` | J JEROME ANTONY |
| `1RV24CI045` | JAI VISHAL JADDU |
| `1RV24CI050` | KASIREDDY VENKATA BHAVANISH REDDY |

---

## What's new in this version: frontend redesign

The React frontend was rebuilt from scratch to follow the "EV Charging — Modern Website UI" reference design: a mist-to-periwinkle light theme, heavy Archivo headlines, black pill buttons and one charge-blue accent. It is now a proper multi-page app rather than a single 1,700-line component.

- **Public landing page** (`/`). The hero has an original SVG car-and-kiosk illustration, and the kiosk display shows live network availability. Below it: Digital display / Fast charging callouts, a sessions-completed figure, About, Features, a station finder and a Support FAQ. All figures come from the database.
- **Sign in / create account** (`/login`, `/register`), with one-click demo accounts.
- **Role-aware app** (`/app/*`):
  - *Drivers* get Overview (live session, next booking, garage), Stations (find, book, charge now), Bookings, Charging (start, stop and pay, receipts) and Garage (vehicles, phone numbers).
  - *Operators* also get network KPIs and charts, station/charger management with inline status changes, user management, Telemetry (JSONB filters, test readings) and Insights (AI forecast, health check, SQL-view reports).
- Fully responsive (desktop → 390 px phones), keyboard accessible, and respects `prefers-reduced-motion`.
- Every feature is wired to the existing FastAPI endpoints. There is no mock data. See **[`documentation/API_MAPPING.md`](documentation/API_MAPPING.md)**.

**Backend changes:** one *additive* read-only endpoint, `GET /api/public/overview`, so the landing page can show live figures before sign-in. It returns no personal data. Nothing else in the backend, database or AI modules was changed, and the original test still passes unchanged.

---

## Architecture Overview

ChargeSync keeps **3NF relational transactional data** (9 core tables matching `ER_SCHEMA.pdf`) apart from **high-frequency, variable-schema charger telemetry** (`CHARGER_TELEMETRY.Sensor_Payload_JSONB` with GIN indexing). Both live in a single **PostgreSQL 16** database, served by a **FastAPI** backend and a **React + TypeScript** frontend, with **Scikit-learn** AI modules:

- **Database (`database/`):** 9 core tables (`"USER"`, `USER_PHONE`, `VEHICLE`, `STATION`, `CHARGER`, `RESERVATION`, `CHARGING_SESSION`, `PAYMENT`, `CHARGER_TELEMETRY`) + supporting `AUTH_ACCOUNT` table for JWT/bcrypt RBAC; GiST exclusion constraint + 3 triggers; 2 atomic stored procedures (`sp_start_charging_session`, `sp_close_session_and_bill`); 3 views (`station_utilization`, `daily_revenue`, `charger_health_summary`); 10 indexes including GIN on `Sensor_Payload_JSONB`.
- **Backend (`backend/app/`):** FastAPI, psycopg 3, JWT (PyJWT) + bcrypt, role-based access (`EV_USER`, `OPERATOR`).
- **AI Modules (`ai/`):**
  - `ai/demand_forecasting/forecaster.py`: Ridge Regression time-series forecaster (cyclic hour/day features) updating `STATION.Forecast_Load_kW`.
  - `ai/predictive_maintenance/anomaly_detector.py`: Isolation Forest + physical threshold guard analysing JSONB telemetry and updating `CHARGER.Failure_Prob_Score` & `CHARGER_TELEMETRY.Is_Anomaly_Flag`.
- **Frontend (`frontend/`):** React 18, TypeScript (strict), Vite 5, React Router 6, lucide-react icons, Archivo (self-hosted via `@fontsource`). No UI framework; charts are hand-built SVG.
- **Diagrams (`diagrams/`)** and **academic documentation (`documentation/`)**: unchanged.

### Frontend structure

```
frontend/src/
├── main.tsx, App.tsx          # entry + routes
├── lib/
│   ├── api.ts                 # HTTP client: base URL, JWT header, error messages, 401 handling
│   ├── endpoints.ts           # one typed function per backend endpoint (the only place URLs live)
│   ├── types.ts               # response types mirroring the PostgreSQL columns
│   ├── scope.ts               # "my records" filtering for drivers
│   └── format.ts              # ₹, kWh, kW, dates, durations
├── context/                   # AuthContext (session, roles), ToastContext (notifications)
├── hooks/useResource.ts       # data fetching with loading / error / reload
├── components/
│   ├── ui/                    # Button, Field, Modal, Panel, Badge, Tabs, Stat, states…
│   ├── layout/                # PublicNav, AppShell, MobileMenu, route guards
│   ├── brand/                 # Logo, HeroArt (the car + live kiosk illustration)
│   ├── charts/                # BarChart, LineChart, StatusBar (accessible SVG)
│   ├── modals/                # Book, Start, Stop & pay, Vehicle, Station, Charger, User, Payment
│   └── domain/                # ActiveSessionCard, ReservationTable, SessionTable
├── pages/                     # Landing, Auth (login/register), NotFound
│   └── app/                   # Overview, Stations, Bookings, Charging, Fleet, Telemetry, Insights
└── styles/global.css          # design tokens + all styles
```

---

## Quick Start (Local Development)

**Prerequisites:** PostgreSQL 16, Python 3.11+ (tested on 3.12 and 3.13), Node.js 18+ (tested on 20 and 22).

### 1. Create the database and load the scripts
```bash
# as a PostgreSQL superuser
psql -c "CREATE USER chargesync_user WITH PASSWORD 'chargesync_pass';"
psql -c "CREATE DATABASE chargesync OWNER chargesync_user;"
psql -d chargesync -c "CREATE EXTENSION IF NOT EXISTS btree_gist;"   # needs superuser once

psql -h 127.0.0.1 -U chargesync_user -d chargesync -v ON_ERROR_STOP=1 \
  -f database/schema.sql \
  -f database/triggers.sql \
  -f database/procedures.sql \
  -f database/views.sql \
  -f database/indexes.sql \
  -f database/seed.sql
```

### 2. Configure
```bash
cp .env.example .env                     # backend settings (DATABASE_URL, JWT_SECRET, CORS_ORIGINS)
cp frontend/.env.example frontend/.env   # VITE_API_URL, VITE_SUPPORT_EMAIL
```
Change `JWT_SECRET` before deploying anywhere public.

### 3. Run the backend (FastAPI)
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```
API docs: `http://127.0.0.1:8000/docs`.

> The demo sign-ins are created by the backend **at startup**. If you re-run `database/seed.sql` (it truncates `AUTH_ACCOUNT`), restart the backend afterwards.

### 4. Run the frontend (React + TypeScript)
```bash
cd frontend
npm install
npm run dev
```
Open `http://127.0.0.1:5173`.

Production build: `npm run build` (type-checks, then outputs to `frontend/dist/`). The app uses client-side routing, so any static host must fall back to `index.html` for unknown paths (`npm run preview` already does).

### Demo credentials
| Role | Email | Password |
|---|---|---|
| Station operator (`OPERATOR`) | `jerome.antony@chargesync.in` | `Admin@123` |
| EV driver (`EV_USER`) | `ananya.rao@evdriver.in` | `User@123` |

The sign-in page has one-click buttons for both. Other seeded accounts: `jai.vishal@…`, `bhavanish.reddy@…` (operators), `rohan.kulkarni@…`, `meera.nair@…` (drivers).

### 5. Run the tests
```bash
# API + database integration tests (needs the seeded database)
backend/.venv/bin/pytest -v tests/test_chargesync.py

# Browser end-to-end test of the UI (needs backend on :8000 freshly seeded + restarted, and frontend on :5173)
pip install playwright && python -m playwright install chromium
python tests/e2e_ui.py           # set CHROME_PATH=/path/to/chrome to use an existing browser
```
The end-to-end script runs 24 checks across both roles. They cover registration, the double-booking rejection, start and stop & pay billing through the stored procedure, telemetry auto-flagging, the AI runs, user CRUD and role redirects.

### 6. Docker Compose (optional)
```bash
cp .env.example .env
docker compose up --build
```
The frontend container reads `VITE_API_URL` (set to `http://localhost:8000` in `docker-compose.yml`).

---

## Screens

`screenshots/redesign/` holds the new UI at desktop (1440 px) and mobile (390 px) widths: landing, sign-in, operator overview, stations, telemetry, insights, fleet, and driver overview, bookings and charging. The older files in `screenshots/` document the original validation work and are kept for the academic record.

## Troubleshooting

| Symptom | Fix |
|---|---|
| "Can't reach the ChargeSync server at …" | Backend not running, or `VITE_API_URL` points elsewhere. Restart `npm run dev` after editing `frontend/.env`. |
| "Invalid email or password" for demo accounts | You re-seeded the database. Restart the backend so it recreates the demo sign-ins. |
| CORS errors in the browser console | Add your frontend origin to `CORS_ORIGINS` in `.env`. |
| `type "gist" … btree_gist` error when loading `schema.sql` | Run `CREATE EXTENSION btree_gist;` once as a superuser. |
