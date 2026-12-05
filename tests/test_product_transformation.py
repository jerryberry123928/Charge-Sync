"""
Automated tests for ChargeSync Product Transformation (Phases 2–5):
- Geographic network map endpoint (/api/stations/map)
- Live energy flow endpoint (/api/sessions/live-flow)
- Strict connector-compatible recommendations (/api/recommendations)
- Upgraded AI demand forecasting with MAE/RMSE + DB persistence
- Upgraded AI predictive maintenance with health scores, explanations + DB persistence
- Role-aware AI Charging Assistant (controlled queries, RBAC enforcement, FACT vs PREDICTION)
- Admin Command Center analytics (/api/admin/analytics)
"""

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
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_map_recommendations_assistant_ai_and_admin():
    with TestClient(app) as client:
        op_headers = _login(client, "jerome.antony@chargesync.in", "Admin@123")
        drv_headers = _login(client, "ananya.rao@evdriver.in", "User@123")

        # 1. Geographic Network Map
        m = client.get("/api/stations/map", headers=drv_headers)
        assert m.status_code == 200
        stations = m.json()
        assert len(stations) >= 4
        assert all("latitude" in s and "longitude" in s and "price_per_kwh" in s for s in stations)
        assert all(isinstance(s["chargers"], list) and len(s["chargers"]) >= 1 for s in stations)

        # 2. Live Energy Flow
        lf = client.get("/api/sessions/live-flow", headers=op_headers)
        assert lf.status_code == 200
        assert "active_count" in lf.json() and "sessions" in lf.json()

        # 3. Intelligent Recommendations (strict connector filtering)
        rec_ccs2 = client.get("/api/recommendations?connector_type=CCS2", headers=drv_headers)
        assert rec_ccs2.status_code == 200
        recs = rec_ccs2.json()["recommendations"]
        assert len(recs) >= 1
        assert all("CCS2" in r["connector_types"] for r in recs)
        assert all(len(r["reasons"]) >= 2 for r in recs)

        # Incompatible connector (NACS) must return 0 recommendations (never recommend incompatible chargers!)
        rec_nacs = client.get("/api/recommendations?connector_type=NACS", headers=drv_headers)
        assert rec_nacs.status_code == 200
        assert rec_nacs.json()["recommendations"] == []

        # 4. Upgraded Demand Forecasting (MAE/RMSE + persistence)
        fc = client.post("/api/ai/forecast?persist=true", headers=op_headers)
        assert fc.status_code == 200
        fc_data = fc.json()
        assert fc_data["run_id"] is not None
        assert fc_data["metrics"]["mae"] is not None
        assert fc_data["metrics"]["rmse"] is not None
        assert fc_data["peak_station"] is not None
        assert len(fc_data["stations"][0]["hourly_forecast"]) == 6

        # 5. Upgraded Predictive Maintenance (health score, explanations + persistence)
        pm = client.post("/api/ai/predictive-maintenance?persist=true", headers=op_headers)
        assert pm.status_code == 200
        pm_data = pm.json()
        assert pm_data["run_id"] is not None
        assert "Anomaly Detection vs Failure Prediction" in pm_data["disclaimer"]
        assert all("health_score" in c and "explanation" in c and "recommended_action" in c for c in pm_data["chargers"])

        # 6. AI History (Operator only)
        assert client.get("/api/ai/history", headers=drv_headers).status_code == 403
        hist = client.get("/api/ai/history", headers=op_headers)
        assert hist.status_code == 200
        assert len(hist.json()["runs"]) >= 2
        assert len(hist.json()["latest_assessments"]) >= 1

        # 7. Role-Aware AI Charging Assistant
        a1 = client.post("/api/assistant/query", headers=drv_headers, json={"question": "Which nearby station has the cheapest charging?"})
        assert a1.status_code == 200 and a1.json()["data_type"] == "FACT"

        a2 = client.post("/api/assistant/query", headers=drv_headers, json={"question": "How much did I spend this month?"})
        assert a2.status_code == 200 and a2.json()["intent"] == "USER_SPEND"

        a3 = client.post("/api/assistant/query", headers=drv_headers, json={"question": "Which stations are expected to be busy tonight?"})
        assert a3.status_code == 200 and a3.json()["data_type"] == "PREDICTION"

        # Driver blocked from network-wide revenue via assistant
        a4 = client.post("/api/assistant/query", headers=drv_headers, json={"question": "What is the total network revenue?"})
        assert a4.status_code == 200 and a4.json()["intent"] == "UNAUTHORIZED_FINANCIAL"

        # Operator allowed network-wide revenue
        a5 = client.post("/api/assistant/query", headers=op_headers, json={"question": "What is the total network revenue?"})
        assert a5.status_code == 200 and a5.json()["intent"] == "NETWORK_REVENUE"

        # 8. Admin Command Center Analytics (Operator only)
        assert client.get("/api/admin/analytics", headers=drv_headers).status_code == 403
        adm = client.get("/api/admin/analytics", headers=op_headers)
        assert adm.status_code == 200
        adm_data = adm.json()
        assert adm_data["overview"]["total_stations"] >= 4
        assert len(adm_data["revenue_by_station"]) >= 4
        assert len(adm_data["health_distribution"]) >= 1
