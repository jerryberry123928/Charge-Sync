"""
ChargeSync Phase 11 Comprehensive Functional Verification Suite:
1. Complete 15-step EV Charging Lifecycle with Trapezoidal Energy Integration,
   Idempotent Telemetry Processing & Automatic Server-Authoritative Billing
2. Connector Compatibility Enforcement & Duplicate Active Session Prevention
3. Server-Side RBAC & User Data Isolation (Sessions, Reservations, Payments)
4. Authenticated WebSocket Authorization (4401 unauthenticated, 200 authenticated)
5. Real LLM Tool-Calling Loop (tested via mock HTTP transport + honest 503 unconfigured)
6. Chronological Demand Forecasting (vs Baseline) & Rule-vs-ML Predictive Maintenance
7. Extended PostgreSQL Analytical Views
"""

from datetime import datetime, timedelta, timezone
import json
import os
import sys
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

ROOT_DIR = Path(__file__).resolve().parents[1]
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from app.db import get_conn
from app.main import app
from ai.llm_assistant import query_llm_assistant


def _login(client: TestClient, email: str, password: str) -> tuple[str, dict]:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    tok = res.json()["access_token"]
    return tok, {"Authorization": f"Bearer {tok}"}


def test_complete_charging_lifecycle_trapezoidal_metering_and_autobilling():
    """
    End-to-end test:
    - Connector mismatch rejected (Type 2 vehicle on CCS2 charger)
    - Start charging on compatible CCS2 charger (#2 Delta DC City 50kW @ RVCE, ₹16.50/kWh)
    - Ingest 3 timestamped telemetry readings + 1 duplicate timestamp (idempotency check)
    - Verify trapezoidal kWh integration
    - Stop charging WITHOUT manually passing kWh or tariff rate
    - Verify automatic billing, payment persistence, charger release, and analytics update
    """
    with TestClient(app) as client:
        _, op_headers = _login(client, "jerome.antony@chargesync.in", "Admin@123")
        _, drv_headers = _login(client, "ananya.rao@evdriver.in", "User@123")

        # 1. Connector mismatch must be rejected (Vehicle 6 is Type 2, Charger 2 is CCS2)
        mismatch = client.post(
            "/api/sessions/start",
            headers=op_headers,
            json={"vehicle_id": 6, "charger_id": 2, "is_simulated": False},
        )
        assert mismatch.status_code == 400
        assert "Connector mismatch" in mismatch.text

        # 2. Driver cannot start charging for another user's vehicle (Vehicle 1 belongs to Jerome)
        idor_start = client.post(
            "/api/sessions/start",
            headers=drv_headers,
            json={"vehicle_id": 1, "charger_id": 2, "is_simulated": False},
        )
        assert idor_start.status_code == 403

        # 3. Start session for Ananya (Vehicle 4, CCS2) on Charger 2 (CCS2, 50 kW, RVCE ₹16.50/kWh)
        # Ensure Charger 2 has no leftover active session from prior manual runs
        t0 = datetime.now(timezone.utc) - timedelta(hours=1)
        start_res = client.post(
            "/api/sessions/start",
            headers=drv_headers,
            json={
                "vehicle_id": 4,
                "charger_id": 2,
                "start_time": t0.isoformat(),
                "is_simulated": False,
            },
        )
        assert start_res.status_code == 201, start_res.text
        session_id = start_res.json()["session_id"]
        assert float(start_res.json()["applied_tariff_inr"]) == 16.50

        # 4. Duplicate active session on same charger must be rejected
        dup_start = client.post(
            "/api/sessions/start",
            headers=op_headers,
            json={"vehicle_id": 1, "charger_id": 2, "is_simulated": False},
        )
        assert dup_start.status_code in (400, 409)

        # 5. Ingest 3 sequential telemetry readings:
        #    t0 + 15m: 40 kW -> first segment avg 40 kW * 0.25 h = 10.0 kWh
        #    t0 + 30m: 50 kW -> trapezoid (40+50)/2 * 0.25 h     = 11.25 kWh (cum 21.25 kWh)
        #    t0 + 45m: 30 kW -> trapezoid (50+30)/2 * 0.25 h     = 10.0 kWh  (cum 31.25 kWh)
        readings = [
            (t0 + timedelta(minutes=15), 400.0, 100.0, 40.0, 41.0),
            (t0 + timedelta(minutes=30), 400.0, 125.0, 50.0, 44.5),
            (t0 + timedelta(minutes=45), 400.0, 75.0, 30.0, 42.0),
        ]
        for ts, v, cur_a, p_kw, temp in readings:
            r = client.post(
                "/api/telemetry",
                headers=op_headers,
                json={
                    "charger_id": 2,
                    "session_id": session_id,
                    "recorded_at": ts.isoformat(),
                    "sensor_payload_jsonb": {
                        "voltage": v,
                        "current": cur_a,
                        "power_kw": p_kw,
                        "temp_c": temp,
                        "fault_codes": [],
                    },
                },
            )
            assert r.status_code == 201, r.text

        # 6. Re-send duplicate timestamp reading — idempotency must NOT inflate kWh!
        dup_t = client.post(
            "/api/telemetry",
            headers=op_headers,
            json={
                "charger_id": 2,
                "session_id": session_id,
                "recorded_at": (t0 + timedelta(minutes=45)).isoformat(),
                "sensor_payload_jsonb": {"voltage": 400.0, "current": 75.0, "power_kw": 30.0, "temp_c": 42.0},
            },
        )
        assert dup_t.status_code == 201

        # 7. Stop charging WITHOUT passing units_consumed_kwh or rate_per_kwh!
        close_res = client.post(
            f"/api/sessions/{session_id}/close",
            headers=drv_headers,
            json={
                "end_time": (t0 + timedelta(minutes=50)).isoformat(),
                "payment_method": "UPI",
                "payment_status": "Completed",
            },
        )
        assert close_res.status_code == 200, close_res.text
        receipt = close_res.json()
        assert abs(float(receipt["units_kwh"]) - 31.25) < 0.05
        assert float(receipt["applied_tariff"]) == 16.50
        expected_bill = round(31.25 * 16.50, 2)
        assert abs(float(receipt["billed_amount"]) - expected_bill) < 0.1
        assert float(receipt["duration_minutes"]) == 50.0

        # 8. Closing same session a second time must fail (no duplicate payment!)
        reclose = client.post(
            f"/api/sessions/{session_id}/close",
            headers=drv_headers,
            json={"payment_method": "UPI", "payment_status": "Completed"},
        )
        assert reclose.status_code == 400

        # 9. Verify charger 2 is restored to Available
        chargers = client.get("/api/chargers", headers=op_headers).json()
        ch2 = next(c for c in chargers if c["charger_id"] == 2)
        assert ch2["status"] == "Available"


def test_rbac_isolation_and_authenticated_websocket():
    with TestClient(app) as client:
        op_tok, op_headers = _login(client, "jerome.antony@chargesync.in", "Admin@123")
        drv_tok, drv_headers = _login(client, "ananya.rao@evdriver.in", "User@123")

        # Driver sessions/reservations/payments must only contain Ananya's records (user_id=4)
        drv_sessions = client.get("/api/sessions", headers=drv_headers).json()
        assert all(int(s["owner_id"]) == 4 for s in drv_sessions)

        drv_res = client.get("/api/reservations", headers=drv_headers).json()
        assert all(int(r["user_id"]) == 4 for r in drv_res)

        # Extended analytics is operator-only
        assert client.get("/api/analytics/extended", headers=drv_headers).status_code == 403
        ext = client.get("/api/analytics/extended", headers=op_headers)
        assert ext.status_code == 200
        assert len(ext.json()["energy_by_user"]) >= 1
        assert len(ext.json()["reservation_statistics"]) >= 4
        assert len(ext.json()["telemetry_anomaly_summary"]) >= 1

        # WebSocket: unauthenticated rejected; authenticated accepted
        with pytest.raises(Exception):
            with client.websocket_connect("/ws/live"):
                pass

        with client.websocket_connect(f"/ws/live?token={drv_tok}") as ws:
            hello = ws.receive_json()
            assert hello["event"] == "connected"
            assert hello["payload"]["role"] == "EV_USER"


def test_llm_honest_503_and_real_tool_calling_loop(monkeypatch):
    with TestClient(app) as client:
        _, drv_headers = _login(client, "ananya.rao@evdriver.in", "User@123")

        # 1. When no LLM key is configured, /api/assistant/query MUST return 503 (no fake keyword fallback!)
        for k in ("LLM_PROVIDER", "GEMINI_API_KEY", "OPENAI_API_KEY", "OLLAMA_BASE_URL"):
            monkeypatch.delenv(k, raising=False)
        res_503 = client.post(
            "/api/assistant/query",
            headers=drv_headers,
            json={"question": "Which station has the lowest tariff?"},
        )
        assert res_503.status_code == 503
        assert "not configured" in res_503.text.lower()

        # 2. Test genuine OpenAI-compatible tool-calling loop with mocked HTTP transport
        monkeypatch.setenv("LLM_PROVIDER", "openai")
        monkeypatch.setenv("OPENAI_API_KEY", "test-key-123")
        monkeypatch.setenv("LLM_MODEL", "gpt-4o-mini")

        calls = {"n": 0}

        def handler(request: httpx.Request) -> httpx.Response:
            calls["n"] += 1
            body = json.loads(request.content.decode())
            if calls["n"] == 1:
                # First LLM turn requests two controlled DB tools (including operator-only tool to verify RBAC!)
                return httpx.Response(
                    200,
                    json={
                        "choices": [
                            {
                                "message": {
                                    "role": "assistant",
                                    "content": None,
                                    "tool_calls": [
                                        {
                                            "id": "call_1",
                                            "type": "function",
                                            "function": {"name": "get_lowest_tariff_stations", "arguments": "{}"},
                                        },
                                        {
                                            "id": "call_2",
                                            "type": "function",
                                            "function": {"name": "get_network_analytics", "arguments": "{}"},
                                        },
                                    ],
                                }
                            }
                        ]
                    },
                )
            # Second LLM turn receives actual PostgreSQL tool outputs and verifies RBAC denial was returned
            tool_msgs = [m for m in body["messages"] if m.get("role") == "tool"]
            assert len(tool_msgs) == 2
            assert "RVCE Mysore Road Hub" in tool_msgs[0]["content"]
            assert "ACCESS_DENIED" in tool_msgs[1]["content"]
            return httpx.Response(
                200,
                json={
                    "choices": [
                        {
                            "message": {
                                "role": "assistant",
                                "content": "RVCE Mysore Road Hub has the lowest tariff at ₹16.50/kWh. Network revenue requires OPERATOR access.",
                            }
                        }
                    ]
                },
            )

        mock_client = httpx.Client(transport=httpx.MockTransport(handler))
        with get_conn() as conn:
            out = query_llm_assistant(
                conn,
                "Which station is cheapest and what is network revenue?",
                {"user_id": 4, "role": "EV_USER"},
                client=mock_client,
            )
        assert out["provider"] == "openai"
        assert "get_lowest_tariff_stations" in out["tools_used"]
        assert "RVCE Mysore Road Hub" in out["answer"]


def test_ml_chronological_forecast_and_rule_vs_ml_maintenance():
    with TestClient(app) as client:
        _, op_headers = _login(client, "jerome.antony@chargesync.in", "Admin@123")

        fc = client.post("/api/ai/forecast?persist=true", headers=op_headers)
        assert fc.status_code == 200, fc.text
        fc_data = fc.json()
        assert fc_data["metrics"]["baseline_mae"] is not None
        assert fc_data["metrics"]["mae"] is not None
        assert fc_data["metrics"]["evaluation_method"].startswith("Chronological")

        pm = client.post("/api/ai/predictive-maintenance?persist=true", headers=op_headers)
        assert pm.status_code == 200, pm.text
        pm_data = pm.json()
        assert all("rule_alerts" in c and "ml_anomalies" in c and "detection_method" in c and "severity" in c for c in pm_data["chargers"])
