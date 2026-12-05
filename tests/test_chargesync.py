"""
Automated End-to-End API & Database Integration Tests for ChargeSync.
Tests PostgreSQL 9-table schema, triggers, stored procedures, views,
JSONB GIN queries, RBAC security, validation, and AI modules.
"""

from datetime import datetime, timedelta, timezone
import sys
from pathlib import Path

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1] / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import app


def _login(client: TestClient, email: str, password: str) -> dict:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_full_chargesync_workflow():
    with TestClient(app) as client:
        # 1. Health check
        h = client.get("/api/health")
        assert h.status_code == 200
        assert h.json()["database"] == "PostgreSQL"

        # 2. Authentication & RBAC
        op_headers = _login(client, "jerome.antony@chargesync.in", "Admin@123")
        user_headers = _login(client, "ananya.rao@evdriver.in", "User@123")

        # Unauthenticated request blocked
        assert client.get("/api/dashboard/summary").status_code == 401

        # EV_USER blocked from Operator-only station creation (HTTP 403)
        forbidden = client.post(
            "/api/stations",
            headers=user_headers,
            json={"station_name": "Unauthorized Hub", "location": "Nowhere", "forecast_load_kw": 10},
        )
        assert forbidden.status_code == 403

        # 3. Dashboard & Views
        dash = client.get("/api/dashboard/summary", headers=op_headers)
        assert dash.status_code == 200
        kpis = dash.json()["kpis"]
        assert kpis["total_users"] >= 6
        assert kpis["total_stations"] >= 4
        assert kpis["total_chargers"] >= 10

        # 4. Validation: Invalid Reservation (End_Time <= Start_Time)
        t_start = datetime.now(timezone.utc) + timedelta(days=5)
        t_end_invalid = t_start - timedelta(hours=1)
        bad_res = client.post(
            "/api/reservations",
            headers=user_headers,
            json={
                "user_id": 4,
                "charger_id": 1,
                "start_time": t_start.isoformat(),
                "end_time": t_end_invalid.isoformat(),
            },
        )
        assert bad_res.status_code == 422

        # 5. Valid Reservation + DB-Level Double-Booking Rejection
        t_end_valid = t_start + timedelta(hours=1)
        good_res = client.post(
            "/api/reservations",
            headers=user_headers,
            json={
                "user_id": 4,
                "charger_id": 1,
                "start_time": t_start.isoformat(),
                "end_time": t_end_valid.isoformat(),
            },
        )
        assert good_res.status_code == 201, good_res.text
        res_id = good_res.json()["reservation_id"]

        # Overlapping reservation on same charger must be rejected with 409
        overlap_res = client.post(
            "/api/reservations",
            headers=user_headers,
            json={
                "user_id": 5,
                "charger_id": 1,
                "start_time": (t_start + timedelta(minutes=30)).isoformat(),
                "end_time": (t_end_valid + timedelta(minutes=30)).isoformat(),
            },
        )
        assert overlap_res.status_code == 409, overlap_res.text

        # Clean up test reservation
        cancel = client.patch(f"/api/reservations/{res_id}/cancel", headers=user_headers)
        assert cancel.status_code == 200

        # 6. Atomic Charging Session Start & Close + 1:1 Payment
        started = client.post(
            "/api/sessions/start",
            headers=user_headers,
            json={"vehicle_id": 4, "charger_id": 3},
        )
        assert started.status_code == 201, started.text
        sess_id = started.json()["session_id"]

        closed = client.post(
            f"/api/sessions/{sess_id}/close",
            headers=user_headers,
            json={
                "end_time": (datetime.now(timezone.utc) + timedelta(minutes=45)).isoformat(),
                "units_consumed_kwh": 15.5,
                "payment_method": "UPI",
                "payment_status": "Completed",
            },
        )
        assert closed.status_code == 200, closed.text
        assert closed.json()["payment_id"] > 0

        # Negative payment amount rejected
        bad_pay = client.post(
            "/api/payments",
            headers=user_headers,
            json={
                "session_id": sess_id,
                "amount": -50.0,
                "payment_method": "UPI",
                "payment_status": "Completed",
            },
        )
        assert bad_pay.status_code == 422

        # 7. Hybrid JSONB Telemetry Ingestion & GIN @> Query
        ingested = client.post(
            "/api/telemetry",
            headers=op_headers,
            json={
                "charger_id": 4,
                "session_id": sess_id,
                "sensor_payload_jsonb": {
                    "voltage": 345.0,
                    "current": 140.0,
                    "temp_c": 81.5,
                    "fault_codes": ["ERR_OVERHEAT"],
                },
            },
        )
        assert ingested.status_code == 201, ingested.text
        # Trigger trg_flag_critical_telemetry should auto-flag as anomaly
        assert ingested.json()["is_anomaly_flag"] is True

        queried = client.get(
            "/api/telemetry?fault_code=ERR_OVERHEAT&min_temp=75", headers=op_headers
        )
        assert queried.status_code == 200
        assert len(queried.json()) >= 1

        # 8. AI Modules (Demand Forecasting & Predictive Maintenance)
        fc = client.post("/api/ai/forecast?persist=true", headers=op_headers)
        assert fc.status_code == 200, fc.text
        assert len(fc.json()["stations"]) >= 4

        pm = client.post("/api/ai/predictive-maintenance?persist=true", headers=op_headers)
        assert pm.status_code == 200, pm.text
        assert len(pm.json()["chargers"]) >= 1


def test_public_overview_is_open_and_has_no_personal_data():
    with TestClient(app) as client:
        res = client.get("/api/public/overview")
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["stats"]["total_stations"] >= 4
        assert body["stats"]["max_power_kw"] > 0
        assert len(body["stations"]) >= 4
        station = body["stations"][0]
        assert {"station_name", "location", "available_chargers", "max_power_kw"} <= set(station)
        flat = str(body).lower()
        assert "@" not in flat and "email" not in flat
