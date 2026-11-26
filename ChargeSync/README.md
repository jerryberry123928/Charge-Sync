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

## Architecture Overview

ChargeSync separates **3NF relational transactional data** (9 core tables matching `ER_SCHEMA.pdf`) from **high-frequency, variable-schema charger telemetry** (`CHARGER_TELEMETRY.Sensor_Payload_JSONB` with GIN indexing) inside a single **PostgreSQL 16** database, paired with a **FastAPI** backend, **React + TypeScript** dashboard, and **Scikit-learn** AI modules:

- **Database (`database/`):** 9 core tables (`"USER"`, `USER_PHONE`, `VEHICLE`, `STATION`, `CHARGER`, `RESERVATION`, `CHARGING_SESSION`, `PAYMENT`, `CHARGER_TELEMETRY`) + supporting `AUTH_ACCOUNT` table for JWT/bcrypt RBAC; GiST exclusion constraint + 3 triggers; 2 atomic stored procedures (`sp_start_charging_session`, `sp_close_session_and_bill`); 3 views (`station_utilization`, `daily_revenue`, `charger_health_summary`); 10 indexes including GIN on `Sensor_Payload_JSONB`.
- **AI Modules (`ai/`):**
  - `ai/demand_forecasting/forecaster.py`: Ridge Regression time-series forecaster (cyclic hour/day features) updating `STATION.Forecast_Load_kW`.
  - `ai/predictive_maintenance/anomaly_detector.py`: Isolation Forest + physical threshold guard analyzing JSONB telemetry and updating `CHARGER.Failure_Prob_Score` & `CHARGER_TELEMETRY.Is_Anomaly_Flag`.
- **Editable Diagrams (`diagrams/`):** Native `.drawio` + `.svg`, `.pdf`, `.png` exports for ER Diagram, Relational Schema, DFD Level 0, DFD Level 1, and DFD Level 2.
- **Academic Documentation (`documentation/`):** Print-ready A4 PDFs for Component 5 (DFD), Component 6 (Normalization), Component 7 (Midterm Project Report), Component 8 (Forms, Security & Validation), SRS, Database Documentation, and Discrepancy Report.

---

## Quick Start (Local Development)

### 1. Start PostgreSQL & Load Database Scripts
```bash
# Ensure PostgreSQL 16 is running and database 'chargesync' exists
psql -h 127.0.0.1 -U chargesync_user -d chargesync -v ON_ERROR_STOP=1 \
  -f database/schema.sql \
  -f database/triggers.sql \
  -f database/procedures.sql \
  -f database/views.sql \
  -f database/indexes.sql \
  -f database/seed.sql
```

### 2. Run Backend (FastAPI)
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

### 3. Run Frontend (React + TypeScript)
```bash
cd frontend
npm install
npm run dev
```
Open `http://127.0.0.1:5173`.

### Demo Credentials (RBAC)
- **Station Operator (`OPERATOR`):** `jerome.antony@chargesync.in` / `Admin@123`
- **EV Driver (`EV_USER`):** `ananya.rao@evdriver.in` / `User@123`

### 4. Run Automated Tests
```bash
backend/.venv/bin/pytest -v tests/test_chargesync.py
```

### 5. Docker Compose (Optional)
```bash
cp .env.example .env
docker compose up --build
```
